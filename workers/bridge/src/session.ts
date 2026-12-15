import { BRIDGE_LIMITS, NO_BROWSER_MESSAGE, type BrowserOperation, type BrowserRequest, type BrowserResponse } from "../../../src/ai-bridge-protocol";
import { CommandEngine } from "../../../src/engine/engine";
import { CLOUD_PROJECT_LIMITS } from "./project";

interface DurableStub { fetch(request: Request): Promise<Response> }
interface NamespaceLike { idFromName(name: string): unknown; get(id: unknown): DurableStub }

interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T>(options?: { prefix?: string; limit?: number }): Promise<Map<string, T>>;
  setAlarm?(time: number | Date): Promise<void>;
}

interface SocketLike extends WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

interface StateLike {
  storage: StorageLike;
  acceptWebSocket(socket: WebSocket): void;
  getWebSockets(): SocketLike[];
}

interface EnvLike { ALLOWED_ORIGINS?: string; PROJECTS?: NamespaceLike }
interface SessionRecord {
  id: string;
  projectId: string;
  secretHash: string;
  manageHash: string;
  createdAt: number;
  expiresAt: number;
  ttlHours: number;
  revoked: boolean;
  rateWindowStart: number;
  rateCount: number;
}
interface ActivityRecord { operation: string; at: number; success: boolean }
interface SocketAttachment { authenticated: boolean }
interface PendingCall { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; jobId: string }
interface DurableJob { id: string; operation: BrowserOperation; input?: unknown; status: "queued" | "running" | "completed" | "failed"; createdAt: number; updatedAt: number; result?: unknown; error?: { code: string; message: string } }
interface CreateRate { start: number; count: number }

const encoder = new TextEncoder();
const SESSION_KEY = "session";
const ACTIVITY_KEY = "activity";
const WINDOW_MS = 60_000;
const CREATE_WINDOW_MS = 60 * 60_000;
const JOB_RETENTION_MS = 7 * 24 * 60 * 60_000;
const JOB_RETRY_STALE_MS = 30_000;

export class BridgeError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "BridgeError"; }
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return diff === 0;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" } });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (encoder.encode(text).byteLength > BRIDGE_LIMITS.maxBodyBytes) throw new BridgeError("BODY_TOO_LARGE", "Request body exceeds 1 MB.");
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BridgeError("INVALID_REQUEST", "Invalid bridge request.");
  return value as Record<string, unknown>;
}

function isAllowedOrigin(origin: string | null, allowed: string | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") return false;
    const configured = (allowed ?? "").split(",").map((value) => value.trim()).filter(Boolean);
    return configured.includes(origin) || parsed.hostname === "mcp-nexora-ai-model3d.pages.dev" || parsed.hostname.endsWith(".mcp-nexora-ai-model3d.pages.dev");
  } catch { return false; }
}

function socketAuthenticated(socket: SocketLike): boolean {
  const attachment = socket.deserializeAttachment() as SocketAttachment | null;
  return attachment?.authenticated === true;
}

export class Session {
  private readonly pending = new Map<string, PendingCall>();
  constructor(private readonly state: StateLike, private readonly env: EnvLike) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    try {
      if (path === "/internal/provision" && request.method === "POST") return await this.provision(request);
      if (path === "/internal/create-rate" && request.method === "POST") return await this.rateCreate(request);
      if (path === "/internal/register-secret" && request.method === "POST") return await this.registerSecret(request);
      if (path === "/internal/lookup-secret" && request.method === "POST") return await this.lookupSecret(request);
      if (path === "/internal/remove-secret" && request.method === "POST") return await this.removeSecret(request);
      if (path === "/internal/browser-socket" && request.method === "GET") return this.openBrowserSocket(request);
      if (path === "/internal/status" && request.method === "POST") return await this.status(request);
      if (path === "/internal/renew" && request.method === "POST") return await this.renew(request);
      if (path === "/internal/revoke" && request.method === "POST") return await this.revoke(request);
      if (path === "/internal/authorize" && request.method === "POST") return await this.authorize(request);
      if (path === "/internal/dispatch" && request.method === "POST") return await this.dispatch(request);
      return json({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      const bridgeError = error instanceof BridgeError ? error : new BridgeError("INTERNAL_ERROR", "Bridge request failed.");
      const status = bridgeError.code === "UNAUTHORIZED" ? 401 : ["RATE_LIMIT", "TOO_MANY_PENDING"].includes(bridgeError.code) ? 429 : bridgeError.code === "BROWSER_TIMEOUT" ? 504 : ["BODY_TOO_LARGE", "RESULT_TOO_LARGE"].includes(bridgeError.code) ? 413 : bridgeError.code === "EXPIRED" ? 410 : 400;
      return json({ error: bridgeError.code, message: bridgeError.message }, status);
    }
  }

  webSocketMessage(socket: SocketLike, message: string | ArrayBuffer): Promise<void> {
    return this.handleSocketMessage(socket, message);
  }

  async webSocketClose(socket: SocketLike): Promise<void> {
    for (const [id, call] of this.pending) {
      clearTimeout(call.timer);
      this.pending.delete(id);
      await this.requeueJob(call.jobId);
      call.resolve({ job_id: call.jobId, status: "queued", message: NO_BROWSER_MESSAGE });
    }
    try { socket.close(); } catch { /* socket already closed */ }
    if (!this.state.getWebSockets().some((candidate) => candidate !== socket && candidate.readyState === 1 && socketAuthenticated(candidate))) await this.requeueRunningJobs();
  }

  async webSocketError(socket: SocketLike): Promise<void> { await this.webSocketClose(socket); }

  async alarm(): Promise<void> {
    const record = await this.record();
    const now = Date.now();
    if (!record || record.revoked || now >= record.expiresAt) {
      for (const socket of this.state.getWebSockets()) { try { socket.close(1000, "MCP session expired"); } catch { /* closed */ } }
      await this.deleteAllJobs();
      return;
    }
    let nextAlarm = record.expiresAt;
    const jobs = await this.state.storage.list<DurableJob>({ prefix: "job:", limit: 100 });
    for (const [key, job] of jobs) {
      const expiresAt = job.updatedAt + JOB_RETENTION_MS;
      if (expiresAt <= now) await this.state.storage.delete(key);
      else nextAlarm = Math.min(nextAlarm, expiresAt);
    }
    await this.state.storage.setAlarm?.(nextAlarm);
  }

  private async record(): Promise<SessionRecord | null> {
    return (await this.state.storage.get<SessionRecord>(SESSION_KEY)) ?? null;
  }

  private async provision(request: Request): Promise<Response> {
    if (await this.record()) return json({ error: "ALREADY_PROVISIONED" }, 409);
    const data = await readJson(request);
    if (typeof data.id !== "string" || typeof data.projectId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(data.projectId) || typeof data.secretHash !== "string" || typeof data.manageHash !== "string" || typeof data.expiresAt !== "number" || typeof data.ttlHours !== "number") throw new BridgeError("INVALID_REQUEST", "Invalid session configuration.");
    const record: SessionRecord = { id: data.id, projectId: data.projectId, secretHash: data.secretHash, manageHash: data.manageHash, createdAt: Date.now(), expiresAt: data.expiresAt, ttlHours: data.ttlHours, revoked: false, rateWindowStart: Date.now(), rateCount: 0 };
    await this.state.storage.put(SESSION_KEY, record);
    await this.state.storage.setAlarm?.(record.expiresAt);
    return json({ ok: true });
  }

  private async rateCreate(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (typeof data.ipHash !== "string") throw new BridgeError("INVALID_REQUEST", "Invalid rate-limit key.");
    const key = `create:${data.ipHash}`;
    const now = Date.now();
    const old = await this.state.storage.get<CreateRate>(key);
    if (!old || now - old.start >= CREATE_WINDOW_MS) {
      await this.state.storage.put(key, { start: now, count: 1 });
      return json({ allowed: true });
    }
    if (old.count >= BRIDGE_LIMITS.createRequestsPerHour) return json({ allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((old.start + CREATE_WINDOW_MS - now) / 1000)) }, 429);
    await this.state.storage.put(key, { ...old, count: old.count + 1 });
    return json({ allowed: true });
  }

  private async registerSecret(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (typeof data.secretHash !== "string" || typeof data.id !== "string") throw new BridgeError("INVALID_REQUEST", "Invalid session route.");
    await this.state.storage.put(`secret:${data.secretHash}`, data.id);
    return json({ ok: true });
  }

  private async lookupSecret(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (typeof data.secretHash !== "string") throw new BridgeError("INVALID_REQUEST", "Invalid session route.");
    const id = await this.state.storage.get<string>(`secret:${data.secretHash}`);
    return json({ id: id ?? null });
  }

  private async removeSecret(request: Request): Promise<Response> {
    const data = await readJson(request);
    if (typeof data.secretHash !== "string") throw new BridgeError("INVALID_REQUEST", "Invalid session route.");
    await this.state.storage.delete(`secret:${data.secretHash}`);
    return json({ ok: true });
  }

  private openBrowserSocket(request: Request): Response {
    if (!isAllowedOrigin(request.headers.get("Origin"), this.env.ALLOWED_ORIGINS)) return json({ error: "ORIGIN_REJECTED" }, 403);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "UPGRADE_REQUIRED" }, 426);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1] as SocketLike;
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ authenticated: false } satisfies SocketAttachment);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: WebSocket });
  }

  private async authenticateManage(request: Request, body?: Record<string, unknown>): Promise<SessionRecord> {
    const record = await this.record();
    if (!record || record.revoked) throw new BridgeError("UNAUTHORIZED", "Session is not available.");
    const token = body?.manageToken ?? request.headers.get("x-manage-token");
    if (typeof token !== "string" || !constantTimeStringEqual(await sha256Hex(token), record.manageHash)) throw new BridgeError("UNAUTHORIZED", "Session authentication failed.");
    return record;
  }

  private async status(request: Request): Promise<Response> {
    const body = await readJson(request);
    const record = await this.authenticateManage(request, body);
    const sockets = this.state.getWebSockets().filter((socket) => socket.readyState === 1 && socketAuthenticated(socket));
    const activity = (await this.state.storage.get<ActivityRecord[]>(ACTIVITY_KEY)) ?? [];
    return json({ id: record.id, expiresAt: record.expiresAt, ttlHours: record.ttlHours, revoked: record.revoked, browserConnected: sockets.length > 0, aiActive: record.rateWindowStart > Date.now() - 60_000 && record.rateCount > 0, activity });
  }

  private async renew(request: Request): Promise<Response> {
    const body = await readJson(request);
    const record = await this.authenticateManage(request, body);
    if (typeof body.secretHash !== "string") throw new BridgeError("INVALID_REQUEST", "Invalid renewal request.");
    const oldSecretHash = record.secretHash;
    const ttlHours = typeof body.ttlHours === "number" ? Math.min(BRIDGE_LIMITS.maxSessionHours, Math.max(1, Math.floor(body.ttlHours))) : record.ttlHours;
    record.secretHash = body.secretHash;
    record.ttlHours = ttlHours;
    record.expiresAt = Date.now() + ttlHours * 3_600_000;
    record.rateWindowStart = Date.now();
    record.rateCount = 0;
    await this.state.storage.put(SESSION_KEY, record);
    await this.state.storage.setAlarm?.(record.expiresAt);
    return json({ id: record.id, expiresAt: record.expiresAt, ttlHours, oldSecretHash });
  }

  private async revoke(request: Request): Promise<Response> {
    const body = await readJson(request);
    const record = await this.authenticateManage(request, body);
    const secretHash = record.secretHash;
    record.revoked = true;
    record.secretHash = "";
    await this.state.storage.put(SESSION_KEY, record);
    for (const socket of this.state.getWebSockets()) { try { socket.close(1000, "Session revoked"); } catch { /* closed */ } }
    for (const [id, call] of this.pending) { clearTimeout(call.timer); call.reject(new BridgeError("UNAUTHORIZED", "Session was revoked.")); this.pending.delete(id); }
    await this.deleteAllJobs();
    return json({ ok: true, revoked: true, secretHash });
  }

  private async authorize(request: Request): Promise<Response> {
    const body = await readJson(request);
    const record = await this.record();
    if (!record || record.revoked || typeof body.secret !== "string" || !constantTimeStringEqual(await sha256Hex(body.secret), record.secretHash)) throw new BridgeError("UNAUTHORIZED", "MCP secret is invalid.");
    const now = Date.now();
    if (now >= record.expiresAt) throw new BridgeError("EXPIRED", "MCP session expired. Renew it in the open Nexora app.");
    if (now - record.rateWindowStart >= WINDOW_MS) { record.rateWindowStart = now; record.rateCount = 0; }
    if (record.rateCount >= BRIDGE_LIMITS.mcpRequestsPerMinute) throw new BridgeError("RATE_LIMIT", "MCP request rate limit reached.");
    record.rateCount += 1;
    await this.state.storage.put(SESSION_KEY, record);
    return json({ ok: true, expiresAt: record.expiresAt });
  }

  private async persistentDispatch(record: SessionRecord, operation: string, input: unknown): Promise<unknown> {
    const namespace = this.env.PROJECTS;
    if (!namespace) throw new BridgeError("PROJECT_STORAGE_UNAVAILABLE", "Cloud project storage is not configured.");
    const stub = namespace.get(namespace.idFromName(record.projectId));
    const path = operation === "execute_commands" ? "/internal/execute"
      : operation === "undo" || operation === "redo" ? `/internal/${operation}`
        : "/internal/read";
    const response = await stub.fetch(new Request(`https://project.internal${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation === "execute_commands" ? { input, baseRevision: (input as { baseRevision?: number } | undefined)?.baseRevision } : {}),
    }));
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!response.ok || !payload) throw new BridgeError(typeof payload?.error === "string" ? payload.error : "PROJECT_STORAGE_ERROR", typeof payload?.message === "string" ? payload.message : "Cloud project operation failed.");
    if (operation === "get_scene") {
      const scene = payload.scene;
      if (!scene || typeof scene !== "object") throw new BridgeError("PROJECT_STORAGE_ERROR", "Cloud scene snapshot is invalid.");
      const engine = CommandEngine.fromState(scene);
      return { projectId: record.projectId, scene, summary: engine.getSummary(), revision: payload.revision, hash: payload.hash, savedAt: payload.savedAt };
    }
    if (operation === "get_environment") {
      const engine = CommandEngine.fromState(payload.scene);
      return { ...engine.getEnvironment("mcp"), projectId: record.projectId, revision: payload.revision, hash: payload.hash, savedAt: payload.savedAt, cloudLimits: CLOUD_PROJECT_LIMITS };
    }
    return payload;
  }

  private async dispatch(request: Request): Promise<Response> {
    const body = await readJson(request);
    const record = await this.record();
    if (!record || record.revoked || typeof body.secret !== "string" || !constantTimeStringEqual(await sha256Hex(body.secret), record.secretHash)) throw new BridgeError("UNAUTHORIZED", "MCP secret is invalid.");
    if (Date.now() >= record.expiresAt) throw new BridgeError("EXPIRED", "MCP session expired. Renew it in the open Nexora app.");
    if (typeof body.operation !== "string" || !["get_environment", "execute_commands", "get_scene", "undo", "redo", "capture_views", "compare_to_reference", "analyze_reference", "set_reference_frame", "import_glb", "fill_web", "get_job"].includes(body.operation)) throw new BridgeError("INVALID_REQUEST", "Unknown browser operation.");
    if (body.operation === "get_job") {
      const jobId = (body.input as { job_id?: unknown } | undefined)?.job_id;
      if (typeof jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(jobId)) throw new BridgeError("INVALID_REQUEST", "get_job requires a valid job_id.");
      const job = await this.state.storage.get<DurableJob>(`job:${jobId}`);
      if (!job) throw new BridgeError("JOB_NOT_FOUND", "Job was not found in this MCP session.");
      return json({ result: job });
    }
    if (["get_environment", "execute_commands", "get_scene", "undo", "redo"].includes(body.operation)) {
      const started = Date.now();
      try {
        const result = await this.persistentDispatch(record, body.operation, body.input);
        await this.pushActivity({ operation: body.operation, at: started, success: true });
        return json({ result });
      } catch (error) {
        await this.pushActivity({ operation: body.operation, at: started, success: false });
        throw error;
      }
    }
    if (this.pending.size >= BRIDGE_LIMITS.maxPendingPerSession) throw new BridgeError("TOO_MANY_PENDING", "This session already has two pending commands.");
    const operation = body.operation as BrowserOperation;
    const requestId = crypto.randomUUID();
    const started = Date.now();
    const job: DurableJob = { id: requestId, operation, ...(body.input === undefined ? {} : { input: body.input }), status: "queued", createdAt: started, updatedAt: started };
    await this.state.storage.put(`job:${requestId}`, job);
    await this.state.storage.setAlarm?.(Math.min((await this.record())?.expiresAt ?? started + JOB_RETENTION_MS, started + JOB_RETENTION_MS));
    const socket = this.state.getWebSockets().find((candidate) => candidate.readyState === 1 && socketAuthenticated(candidate));
    if (!socket) {
      await this.pushActivity({ operation, at: started, success: false });
      return json({ result: { job_id: requestId, status: "queued", message: NO_BROWSER_MESSAGE } });
    }
    const payload: BrowserRequest = { type: "request", requestId, operation, ...(body.input === undefined ? {} : { input: body.input }) };
    const encoded = JSON.stringify(payload);
    if (encoder.encode(encoded).byteLength > BRIDGE_LIMITS.maxBodyBytes) throw new BridgeError("BODY_TOO_LARGE", "Request body exceeds 1 MB.");
    try {
      await this.updateJob(requestId, { status: "running" });
      const result = await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(requestId);
          void this.updateJob(requestId, { status: "running" });
          resolve({ job_id: requestId, status: "running", message: "Still processing; call get_job with this job_id. / ما زالت المهمة قيد التنفيذ؛ استخدم get_job لمتابعتها." });
        }, BRIDGE_LIMITS.timeoutMs);
        this.pending.set(requestId, { resolve, reject, timer, jobId: requestId });
        try { socket.send(encoded); }
        catch { clearTimeout(timer); this.pending.delete(requestId); void this.requeueJob(requestId); resolve({ job_id: requestId, status: "queued", message: NO_BROWSER_MESSAGE }); }
      });
      if (encoder.encode(JSON.stringify(result)).byteLength > BRIDGE_LIMITS.maxBodyBytes) throw new BridgeError("RESULT_TOO_LARGE", "MCP response exceeds 1 MB.");
      await this.pushActivity({ operation, at: started, success: true });
      return json({ result });
    } catch (error) {
      await this.pushActivity({ operation, at: started, success: false });
      throw error;
    }
  }

  private async pushActivity(item: ActivityRecord): Promise<void> {
    const activity = (await this.state.storage.get<ActivityRecord[]>(ACTIVITY_KEY)) ?? [];
    await this.state.storage.put(ACTIVITY_KEY, [item, ...activity].slice(0, BRIDGE_LIMITS.activityLimit));
  }

  private async updateJob(jobId: string, update: Partial<DurableJob>): Promise<DurableJob | null> {
    const job = await this.state.storage.get<DurableJob>(`job:${jobId}`);
    if (!job) return null;
    const next = { ...job, ...update, updatedAt: Date.now() };
    await this.state.storage.put(`job:${jobId}`, next);
    return next;
  }

  private async requeueJob(jobId: string): Promise<void> {
    const job = await this.state.storage.get<DurableJob>(`job:${jobId}`);
    if (job && (job.status === "running" || job.status === "queued")) await this.updateJob(jobId, { status: "queued" });
  }

  private async requeueRunningJobs(): Promise<void> {
    const jobs = await this.state.storage.list<DurableJob>({ prefix: "job:", limit: 100 });
    for (const job of jobs.values()) if (job.status === "running") await this.updateJob(job.id, { status: "queued" });
  }

  private async deleteAllJobs(): Promise<void> {
    const jobs = await this.state.storage.list<DurableJob>({ prefix: "job:", limit: 100 });
    for (const key of jobs.keys()) await this.state.storage.delete(key);
  }

  private async dispatchQueuedJobs(socket: SocketLike): Promise<void> {
    if (this.pending.size >= BRIDGE_LIMITS.maxPendingPerSession) return;
    const jobs = await this.state.storage.list<DurableJob>({ prefix: "job:", limit: 100 });
    for (const job of jobs.values()) {
      if (job.status === "running" && Date.now() - job.updatedAt >= JOB_RETRY_STALE_MS) await this.updateJob(job.id, { status: "queued" });
      const current = await this.state.storage.get<DurableJob>(`job:${job.id}`);
      if (!current || current.status !== "queued" || this.pending.size >= BRIDGE_LIMITS.maxPendingPerSession) continue;
      const encoded = JSON.stringify({ type: "request", requestId: current.id, operation: current.operation, ...(current.input === undefined ? {} : { input: current.input }) } satisfies BrowserRequest);
      const timer = setTimeout(() => { this.pending.delete(current.id); void this.updateJob(current.id, { status: "running" }); }, BRIDGE_LIMITS.timeoutMs);
      this.pending.set(current.id, { resolve: () => undefined, reject: () => undefined, timer, jobId: current.id });
      await this.updateJob(current.id, { status: "running" });
      try { socket.send(encoded); } catch { clearTimeout(timer); this.pending.delete(current.id); await this.requeueJob(current.id); break; }
    }
  }

  private async handleSocketMessage(socket: SocketLike, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    if (encoder.encode(raw).byteLength > BRIDGE_LIMITS.maxBodyBytes) {
      try { socket.close(1009, "Message too large"); } catch { /* closed */ }
      for (const [id, pending] of this.pending) { clearTimeout(pending.timer); pending.reject(new BridgeError("RESULT_TOO_LARGE", "Browser response exceeds 1 MB.")); this.pending.delete(id); }
      return;
    }
    let data: Record<string, unknown>;
    try { const parsed: unknown = JSON.parse(raw); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(); data = parsed as Record<string, unknown>; }
    catch { try { socket.send(JSON.stringify({ type: "error", code: "INVALID_MESSAGE" })); } catch { /* closed */ } return; }

    if (!socketAuthenticated(socket)) {
      if (data.type !== "auth" || typeof data.manageToken !== "string") { try { socket.close(1008, "Authentication required"); } catch { /* closed */ } return; }
      const record = await this.record();
      if (!record || record.revoked || !constantTimeStringEqual(await sha256Hex(data.manageToken), record.manageHash)) { try { socket.close(1008, "Authentication failed"); } catch { /* closed */ } return; }
      for (const current of this.state.getWebSockets()) if (current !== socket && socketAuthenticated(current)) { try { current.close(1000, "Replaced by a new app tab"); } catch { /* closed */ } }
      socket.serializeAttachment({ authenticated: true } satisfies SocketAttachment);
      try { socket.send(JSON.stringify({ type: "auth_ok", expiresAt: record.expiresAt })); } catch { /* closed */ }
      await this.requeueRunningJobs();
      await this.dispatchQueuedJobs(socket);
      return;
    }
    if (data.type === "heartbeat") { try { socket.send(JSON.stringify({ type: "heartbeat_ack", at: Date.now() })); } catch { /* closed */ } return; }
    if (data.type !== "response" || typeof data.requestId !== "string") return;
    const pending = this.pending.get(data.requestId);
    if (pending) { clearTimeout(pending.timer); this.pending.delete(data.requestId); }
    const response = data as unknown as BrowserResponse;
    if (response.ok) {
      await this.updateJob(data.requestId, { status: "completed", result: response.result, error: undefined });
      pending?.resolve(response.result);
    } else {
      const error = { code: response.error?.code ?? "BROWSER_ERROR", message: response.error?.message ?? "The open browser rejected the operation." };
      await this.updateJob(data.requestId, { status: "failed", error });
      pending?.reject(new BridgeError(error.code, error.message));
    }
  }
}

declare const WebSocketPair: { new(): [WebSocket, WebSocket] };
