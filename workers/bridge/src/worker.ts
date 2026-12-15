import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import * as z from "zod";
import { BRIDGE_LIMITS } from "../../../src/ai-bridge-protocol";
import { batchCommandSchema, executeCommandsInputSchema, mcpAnalyzeReferenceSchema, mcpCaptureViewsSchema, mcpCompareToReferenceSchema, mcpFillWebSchema, mcpImportGlbSchema, mcpSetReferenceFrameSchema } from "../../../src/engine/schemas";
import toolManifest from "./tool-manifest.json";
import { MODEL_FROM_IMAGE_PLAYBOOK } from "./playbooks";
import { sha256Hex, type BridgeError } from "./session";

interface DurableStub { fetch(request: Request): Promise<Response> }
interface NamespaceLike { idFromName(name: string): unknown; get(id: unknown): DurableStub }
interface Env { SESSIONS: NamespaceLike; PROJECTS?: NamespaceLike; ALLOWED_ORIGINS?: string }
interface ToolMessage { [key: string]: unknown; content: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }>; isError?: boolean }

const encoder = new TextEncoder();
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET_RE = /^[A-Za-z0-9_-]{22}$/;
const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const SESSION_PATH_RE = /^\/api\/sessions\/([0-9a-f-]{36})(?:\/(renew))?$/i;
const PROJECT_PATH_RE = /^\/api\/projects\/([A-Za-z0-9_-]{1,80})(?:\/(commands|undo|redo))?$/;
const MCP_PATH_RE = /^\/mcp\/([^/]+)$/;
const WS_PATH_RE = /^\/ws\/([0-9a-f-]{36})$/i;
const PROJECT_WS_PATH_RE = /^\/ws\/projects\/([A-Za-z0-9_-]{1,80})$/;
const ROUTER_NAME = "session-secret-router";

function json(data: unknown, status = 200, origin: string | null = null, allowAnyOrigin = false): Response {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "x-frame-options": "DENY" });
  if (origin && allowAnyOrigin) { headers.set("access-control-allow-origin", origin); headers.set("vary", "Origin"); headers.set("access-control-allow-headers", "authorization, content-type, mcp-session-id, mcp-protocol-version"); headers.set("access-control-allow-methods", "GET, POST, DELETE, OPTIONS"); headers.set("access-control-max-age", "600"); }
  return new Response(JSON.stringify(data), { status, headers });
}

function parseBearer(request: Request): string | null {
  const value = request.headers.get("Authorization");
  if (!value) return null;
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

function allowedAppOrigin(origin: string | null, env: Env): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") return false;
    const allow = (env.ALLOWED_ORIGINS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
    return allow.includes(origin) || parsed.hostname === "mcp-nexora-ai-model3d.pages.dev" || parsed.hostname.endsWith(".mcp-nexora-ai-model3d.pages.dev");
  } catch { return false; }
}

function corsPreflight(origin: string | null, env: Env, mcp = false): Response {
  if (!mcp && !allowedAppOrigin(origin, env)) return json({ error: "ORIGIN_REJECTED" }, 403);
  const headers = new Headers({ "cache-control": "no-store", "referrer-policy": "no-referrer", "access-control-allow-methods": "GET, POST, DELETE, OPTIONS", "access-control-allow-headers": "authorization, content-type, mcp-session-id, mcp-protocol-version", "access-control-max-age": "600" });
  if (origin) { headers.set("access-control-allow-origin", origin); headers.set("vary", "Origin"); }
  return new Response(null, { status: 204, headers });
}

function sessionCors(response: Response, origin: string | null, env: Env): Response {
  const headers = new Headers(response.headers);
  const vary = (headers.get("vary") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (!vary.some((value) => value.toLowerCase() === "origin")) vary.push("Origin");
  headers.set("vary", vary.join(", "));
  if (allowedAppOrigin(origin, env)) headers.set("access-control-allow-origin", origin!);
  else headers.delete("access-control-allow-origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function sessionStub(env: Env, id: string): DurableStub {
  if (!ID_RE.test(id)) throw new Error("invalid session id");
  return env.SESSIONS.get(env.SESSIONS.idFromName(id));
}

function projectStub(env: Env, id: string): DurableStub {
  if (!PROJECT_ID_RE.test(id)) throw new Error("invalid project id");
  if (!env.PROJECTS) throw new Error("project storage is unavailable");
  return env.PROJECTS.get(env.PROJECTS.idFromName(id));
}

function routerStub(env: Env): DurableStub { return env.SESSIONS.get(env.SESSIONS.idFromName(ROUTER_NAME)); }

function internalRequest(path: string, body?: unknown, headers?: HeadersInit): Request {
  return new Request(`https://session.internal${path}`, { method: body === undefined ? "GET" : "POST", headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...Object.fromEntries(new Headers(headers).entries()) }, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function readLimited(response: Response): Promise<Response> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > BRIDGE_LIMITS.maxBodyBytes) return json({ error: "RESPONSE_TOO_LARGE", message: "MCP response exceeds 1 MB." }, 413);
  return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
}

function safeMessage(error: unknown, secret: string): string {
  const bridge = error as Partial<BridgeError>;
  let message = typeof bridge.message === "string" ? bridge.message : "The MCP operation failed.";
  if (secret) message = message.split(secret).join("[redacted]");
  return message.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, 600);
}

function toolError(error: unknown, secret: string): ToolMessage {
  return { content: [{ type: "text", text: safeMessage(error, secret) }], isError: true };
}

function toolText(value: unknown, secret: string): ToolMessage {
  const text = JSON.stringify(value, (_key, item: unknown) => typeof item === "string" ? item.replace(secret, "[redacted]").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ") : item);
  if (encoder.encode(text).byteLength > BRIDGE_LIMITS.maxBodyBytes) return { content: [{ type: "text", text: "MCP response exceeds 1 MB." }], isError: true };
  return { content: [{ type: "text", text }] };
}

function imageContent(dataUrl: unknown, allowedMime: string): { type: "image"; data: string; mimeType: string } | null {
  if (typeof dataUrl !== "string") return null;
  const prefix = `data:${allowedMime};base64,`;
  if (!dataUrl.startsWith(prefix)) return null;
  return { type: "image", data: dataUrl.slice(prefix.length), mimeType: allowedMime };
}

async function relay(stub: DurableStub, secret: string, operation: string, input?: unknown): Promise<unknown> {
  const response = await stub.fetch(internalRequest("/internal/dispatch", { secret, operation, ...(input === undefined ? {} : { input }) }));
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const item = payload && typeof payload === "object" ? payload as { error?: string; message?: string } : {};
    throw Object.assign(new Error(typeof item.message === "string" ? item.message : "Bridge request failed."), { code: item.error ?? "BRIDGE_ERROR" });
  }
  return (payload as { result?: unknown } | null)?.result;
}

function registerMcpTools(server: McpServer, stub: DurableStub, secret: string): void {
  const description = (name: keyof typeof toolManifest): { title: string; description: string } => toolManifest[name];
  const register = (name: keyof typeof toolManifest, schema: z.ZodObject<z.ZodRawShape>, operation: string, normalize?: (value: unknown) => ToolMessage): void => {
    server.registerTool(name, { ...description(name), inputSchema: schema.shape }, async (input) => {
      try { const result = await relay(stub, secret, operation, input); return normalize ? normalize(result) : toolText(result, secret); }
      catch (error) { return toolError(error, secret); }
    });
  };
  register("get_environment", z.strictObject({}), "get_environment");
  register("execute_commands", executeCommandsInputSchema, "execute_commands");
  register("get_scene", z.strictObject({}), "get_scene");
  register("undo", z.strictObject({}), "undo");
  register("redo", z.strictObject({}), "redo");
  register("get_job", z.strictObject({ job_id: z.string().uuid() }), "get_job");
  register("capture_views", mcpCaptureViewsSchema, "capture_views", (result) => {
    const data = result && typeof result === "object" ? result as { views?: unknown[]; contactSheet?: unknown } : {};
    const content: ToolMessage["content"] = [{ type: "text", text: JSON.stringify({ format: "jpeg", views: (data.views ?? []).map((view) => {
      if (!view || typeof view !== "object") return null;
      const image = view as { view?: unknown; width?: unknown; height?: unknown; dataUrl?: unknown; camera?: unknown };
      return { view: image.view, width: image.width, height: image.height, camera: image.camera, dataUrl: undefined };
    }).filter(Boolean) }) }];
    for (const view of data.views ?? []) {
      if (!view || typeof view !== "object") continue;
      const image = imageContent((view as { dataUrl?: unknown }).dataUrl, "image/jpeg");
      if (image) content.push(image);
    }
    const sheet = imageContent((data.contactSheet as { dataUrl?: unknown } | undefined)?.dataUrl, "image/jpeg");
    if (sheet) content.push(sheet);
    const output: ToolMessage = { content };
    if (encoder.encode(JSON.stringify(output)).byteLength > BRIDGE_LIMITS.maxBodyBytes) return { content: [{ type: "text", text: "MCP image response exceeds 1 MB. Request fewer views or a smaller image." }], isError: true };
    return output;
  });
  register("compare_to_reference", mcpCompareToReferenceSchema, "compare_to_reference", (result) => {
    if (!result || typeof result !== "object") return toolText(result, secret);
    const value = result as Record<string, unknown>;
    const image = imageContent(value["differenceDataUrl"], "image/png");
    const text = { ...value, differenceDataUrl: undefined };
    return { content: [{ type: "text", text: JSON.stringify(text) }, ...(image ? [image] : [])] };
  });
  register("analyze_reference", mcpAnalyzeReferenceSchema, "analyze_reference", (result) => {
    if (!result || typeof result !== "object") return toolText(result, secret);
    const value = result as Record<string, unknown>;
    const image = imageContent(value.gridImageDataUrl, "image/jpeg");
    const text = { ...value, gridImageDataUrl: undefined };
    return { content: [{ type: "text", text: JSON.stringify(text, (_key, item: unknown) => typeof item === "string" ? item.replace(secret, "[redacted]").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ") : item) }, ...(image ? [image] : [])] };
  });
  register("set_reference_frame", mcpSetReferenceFrameSchema, "set_reference_frame");
  register("import_glb", mcpImportGlbSchema, "import_glb");
  register("fill_web", mcpFillWebSchema, "fill_web");
}

async function mcpResponse(request: Request, env: Env, id: string, pathSecret?: string): Promise<Response> {
  if (!ID_RE.test(id)) return json({ error: "NOT_FOUND" }, 404, request.headers.get("Origin"), true);
  const token = pathSecret ?? parseBearer(request);
  if (!token || !SECRET_RE.test(token)) return json({ error: "UNAUTHORIZED", message: "Provide the session secret in the MCP URL or Authorization: Bearer header." }, 401, request.headers.get("Origin"), true);
  const stub = sessionStub(env, id);
  const auth = await stub.fetch(internalRequest("/internal/authorize", { secret: token }));
  if (!auth.ok) {
    if (auth.status === 410) await routerStub(env).fetch(internalRequest("/internal/remove-secret", { secretHash: await sha256Hex(token) }));
    return await readLimited(auth);
  }
  const server = new McpServer({ name: "Nexora AI Bridge", version: "0.1.0" });
  registerMcpTools(server, stub, token);
  const schemas = {
    engineCommand: z.toJSONSchema(batchCommandSchema),
    executeCommands: z.toJSONSchema(executeCommandsInputSchema),
    captureViews: z.toJSONSchema(mcpCaptureViewsSchema),
    compareToReference: z.toJSONSchema(mcpCompareToReferenceSchema),
    analyzeReference: z.toJSONSchema(mcpAnalyzeReferenceSchema),
    setReferenceFrame: z.toJSONSchema(mcpSetReferenceFrameSchema),
    fillWeb: z.toJSONSchema(mcpFillWebSchema),
    importGlb: z.toJSONSchema(mcpImportGlbSchema),
    tools: toolManifest,
  };
  server.registerResource("engine-documentation", "nexora://engine/schema", { title: "Nexora engine Zod schemas", description: "JSON Schema generated from the active engine validation schemas.", mimeType: "application/json" }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(schemas) }] }));
  server.registerResource("model-from-image-playbook", "nexora://playbooks/model-from-image", { title: "Model from image playbook", description: "A bounded numeric-first workflow for reference analysis, Web editing, fill, and silhouette comparison.", mimeType: "text/markdown" }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: MODEL_FROM_IMAGE_PLAYBOOK }] }));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: BRIDGE_LIMITS.maxBodyBytes });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  return await readLimited(response);
}

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function projectApiRequest(request: Request, env: Env, id: string, action: string | undefined): Promise<Response> {
  const accessToken = parseBearer(request);
  if (!accessToken || !SECRET_RE.test(accessToken)) return json({ error: "UNAUTHORIZED", message: "Project access token is required." }, 401);
  const stub = projectStub(env, id);
  if (!action && request.method === "GET") return await readLimited(await stub.fetch(internalRequest("/internal/read", { accessToken })));
  if (!action && request.method === "DELETE") return await readLimited(await stub.fetch(internalRequest("/internal/delete", { accessToken })));
  if ((action === "commands" || action === "undo" || action === "redo") && request.method === "POST") {
    const text = await request.text();
    if (encoder.encode(text).byteLength > BRIDGE_LIMITS.maxBodyBytes) return json({ error: "BODY_TOO_LARGE" }, 413);
    const payload = text ? JSON.parse(text) as Record<string, unknown> : {};
    const path = action === "commands" ? "/internal/execute" : `/internal/${action}`;
    const response = await stub.fetch(internalRequest(path, { ...payload, accessToken }));
    return await readLimited(response);
  }
  return json({ error: "METHOD_NOT_ALLOWED" }, 405);
}

async function apiRequest(request: Request, env: Env, origin: string | null): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/api/sessions") {
    const sourceIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const ipHash = await sha256Hex(sourceIp);
    const limiter = routerStub(env);
    const limited = await limiter.fetch(internalRequest("/internal/create-rate", { ipHash }));
    if (!limited.ok) return await readLimited(limited);
    let input: Record<string, unknown> = {};
    const body = await request.text();
    if (encoder.encode(body).byteLength > BRIDGE_LIMITS.maxBodyBytes) return json({ error: "BODY_TOO_LARGE" }, 413, origin);
    if (body) input = JSON.parse(body) as Record<string, unknown>;
    const ttlHours = typeof input.ttlHours === "number" ? Math.max(1, Math.min(BRIDGE_LIMITS.maxSessionHours, Math.floor(input.ttlHours))) : BRIDGE_LIMITS.defaultSessionHours;
    const id = crypto.randomUUID();
    const secret = randomSecret();
    const manageToken = randomSecret();
    const projectId = typeof input.projectId === "string" && PROJECT_ID_RE.test(input.projectId) ? input.projectId : crypto.randomUUID();
    const projectToken = typeof input.projectToken === "string" && SECRET_RE.test(input.projectToken) ? input.projectToken : randomSecret();
    const scene = input.scene && typeof input.scene === "object" && !Array.isArray(input.scene) ? input.scene : { level: "weak", objects: [] };
    const projectProvision = await projectStub(env, projectId).fetch(internalRequest("/internal/init", { projectId, accessHash: await sha256Hex(projectToken), scene }));
    if (!projectProvision.ok) return await readLimited(projectProvision);
    const expiresAt = Date.now() + ttlHours * 3_600_000;
    const stub = sessionStub(env, id);
    const secretHash = await sha256Hex(secret);
    const provision = await stub.fetch(internalRequest("/internal/provision", { id, secretHash, manageHash: await sha256Hex(manageToken), expiresAt, ttlHours, projectId }));
    if (!provision.ok) return json({ error: "SESSION_CREATE_FAILED" }, 500, origin);
    const registered = await routerStub(env).fetch(internalRequest("/internal/register-secret", { secretHash, id }));
    if (!registered.ok) return json({ error: "SESSION_CREATE_FAILED" }, 500, origin);
    return json({ id, secret, manageToken, projectId, projectToken, expiresAt, ttlHours, mcpUrl: `${url.origin}/mcp/${secret}`, bearerEndpoint: `${url.origin}/mcp/${id}`, warning: "عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام" }, 201, origin);
  }
  const match = url.pathname.match(SESSION_PATH_RE);
  if (!match || !ID_RE.test(match[1]!)) return json({ error: "NOT_FOUND" }, 404, origin);
  const [, id, renewSuffix] = match;
  const manageToken = parseBearer(request);
  if (!manageToken || !SECRET_RE.test(manageToken)) return json({ error: "UNAUTHORIZED" }, 401, origin);
  const stub = sessionStub(env, id!);
  if (request.method === "GET" && !renewSuffix) return await readLimited(await stub.fetch(internalRequest("/internal/status", { manageToken })));
  if (request.method === "DELETE" && !renewSuffix) {
    const revoked = await stub.fetch(internalRequest("/internal/revoke", { manageToken }));
    if (!revoked.ok) return await readLimited(revoked);
    const result = await revoked.json() as { secretHash?: string };
    if (result.secretHash) await routerStub(env).fetch(internalRequest("/internal/remove-secret", { secretHash: result.secretHash }));
    return json({ ok: true, revoked: true }, 200, origin);
  }
  if (request.method === "POST" && renewSuffix === "renew") {
    const input = await request.json().catch(() => ({})) as Record<string, unknown>;
    const secret = randomSecret();
    const secretHash = await sha256Hex(secret);
    const registry = routerStub(env);
    const registered = await registry.fetch(internalRequest("/internal/register-secret", { secretHash, id }));
    if (!registered.ok) return json({ error: "SESSION_RENEW_FAILED" }, 500, origin);
    const renewed = await stub.fetch(internalRequest("/internal/renew", { manageToken, secretHash, ttlHours: input.ttlHours }));
    if (!renewed.ok) { await registry.fetch(internalRequest("/internal/remove-secret", { secretHash })); return await readLimited(renewed); }
    const result = await renewed.json() as { id: string; expiresAt: number; ttlHours: number; oldSecretHash: string };
    await registry.fetch(internalRequest("/internal/remove-secret", { secretHash: result.oldSecretHash }));
    return json({ id: result.id, expiresAt: result.expiresAt, ttlHours: result.ttlHours, secret, mcpUrl: `${url.origin}/mcp/${secret}`, bearerEndpoint: `${url.origin}/mcp/${id}`, warning: "عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام" }, 200, origin);
  }
  return json({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
}

async function fetchHandler(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const isSessionApi = url.pathname === "/api/sessions" || url.pathname.startsWith("/api/sessions/");
  const projectRoute = url.pathname.match(PROJECT_PATH_RE);
  const isProjectApi = projectRoute !== null;
  const isMcp = url.pathname.startsWith("/mcp/");
  if ((isSessionApi || isProjectApi) && !allowedAppOrigin(origin, env)) return sessionCors(json({ error: "ORIGIN_REJECTED" }, 403), origin, env);
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    const response = json({ error: "HTTPS_REQUIRED" }, 426, origin, isMcp);
    return isSessionApi || isProjectApi ? sessionCors(response, origin, env) : response;
  }
  if (request.method === "OPTIONS") {
    const response = corsPreflight(origin, env, isMcp);
    return isSessionApi || isProjectApi ? sessionCors(response, origin, env) : response;
  }
  const projectWs = url.pathname.match(PROJECT_WS_PATH_RE);
  if (projectWs) {
    if (!allowedAppOrigin(origin, env)) return json({ error: "ORIGIN_REJECTED" }, 403);
    return await projectStub(env, projectWs[1]!).fetch(internalRequest("/internal/socket", undefined, request.headers));
  }
  const ws = url.pathname.match(WS_PATH_RE);
  if (ws) {
    if (!ID_RE.test(ws[1]!) || !allowedAppOrigin(origin, env)) return json({ error: "ORIGIN_REJECTED" }, 403);
    return await sessionStub(env, ws[1]!).fetch(internalRequest("/internal/browser-socket", undefined, request.headers));
  }
  if (isSessionApi) {
    try {
      return sessionCors(await apiRequest(request, env, origin), origin, env);
    } catch (error) {
      const response = error instanceof SyntaxError
        ? json({ error: "INVALID_REQUEST" }, 400)
        : json({ error: "INTERNAL_ERROR" }, 500);
      return sessionCors(response, origin, env);
    }
  }
  if (projectRoute) {
    try { return sessionCors(await projectApiRequest(request, env, projectRoute[1]!, projectRoute[2]), origin, env); }
    catch (error) {
      const response = error instanceof SyntaxError ? json({ error: "INVALID_REQUEST" }, 400) : json({ error: "INTERNAL_ERROR" }, 500);
      return sessionCors(response, origin, env);
    }
  }
  const mcp = url.pathname.match(MCP_PATH_RE);
  if (mcp && (request.method === "POST" || request.method === "GET")) {
    const route = mcp[1]!;
    if (ID_RE.test(route)) return await mcpResponse(request, env, route);
    if (!SECRET_RE.test(route)) return json({ error: "NOT_FOUND" }, 404, origin, true);
    const lookup = await routerStub(env).fetch(internalRequest("/internal/lookup-secret", { secretHash: await sha256Hex(route) }));
    const mapped = await lookup.json().catch(() => null) as { id?: unknown } | null;
    if (!lookup.ok || typeof mapped?.id !== "string" || !ID_RE.test(mapped.id)) return json({ error: "UNAUTHORIZED", message: "MCP session secret is invalid or expired." }, 401, origin, true);
    return await mcpResponse(request, env, mapped.id, route);
  }
  if (request.method === "GET" && url.pathname === "/health") return json({ ok: true, service: "nexora-ai-bridge" });
  return json({ error: "NOT_FOUND" }, 404, origin, isMcp);
}

export { fetchHandler as fetch };
export default { fetch: fetchHandler };
export { Session } from "./session";
export { ProjectState } from "./project";
