import { beforeEach, describe, expect, it, vi } from "vitest";
import { BRIDGE_LIMITS, NO_BROWSER_MESSAGE } from "../../../src/ai-bridge-protocol";
import { Session, sha256Hex } from "../src/session";

class MemoryStorage {
  readonly values = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> { return this.values.get(key) as T | undefined; }
  async put(key: string, value: unknown): Promise<void> { this.values.set(key, structuredClone(value)); }
  async delete(key: string): Promise<boolean> { return this.values.delete(key); }
  async list<T>(options?: { prefix?: string }): Promise<Map<string, T>> {
    return new Map([...this.values.entries()].filter(([key]) => !options?.prefix || key.startsWith(options.prefix)) as Array<[string, T]>);
  }
}

class FakeSocket {
  readyState = 1;
  readonly sent: string[] = [];
  private attachment: unknown = { authenticated: false };
  respond = true;
  result: unknown = { ok: true, value: "fake" };
  constructor(private readonly session: Session) {}
  serializeAttachment(value: unknown): void { this.attachment = structuredClone(value); }
  deserializeAttachment(): unknown { return structuredClone(this.attachment); }
  send(text: string): void {
    this.sent.push(text);
    const message = JSON.parse(text) as { type?: string; requestId?: string };
    if (message.type === "request" && message.requestId && this.respond) {
      queueMicrotask(() => { void this.session.webSocketMessage(this as never, JSON.stringify({ type: "response", requestId: message.requestId, ok: true, result: this.result })); });
    }
  }
  close(): void { this.readyState = 3; }
}

class MemoryState {
  readonly storage = new MemoryStorage();
  readonly sockets: FakeSocket[] = [];
  acceptWebSocket(socket: WebSocket): void { this.sockets.push(socket as unknown as FakeSocket); }
  getWebSockets(): Array<FakeSocket & WebSocket> { return this.sockets as Array<FakeSocket & WebSocket>; }
}

class FakeProjectNamespace {
  idFromName(name: string): string { return name; }
  get(_id: unknown) {
    return { fetch: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === "/internal/read") return new Response(JSON.stringify({ projectId: "project-test", scene: { level: "weak", objects: [] }, revision: 7, hash: "scene-hash", savedAt: 123 }), { headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ ok: true, revision: 8, hash: "next-hash", savedAt: 124 }), { headers: { "content-type": "application/json" } });
    } };
  }
}

const secrets = { mcp: "ABCDEFGHIJKLMNOPQRSTUV", manage: "zyxwvutsrqponmlkjihgfe" };
const sessionId = "123e4567-e89b-42d3-a456-426614174000";

async function call(session: Session, path: string, body: unknown): Promise<Response> {
  return session.fetch(new Request(`https://session.internal${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

async function setup(): Promise<{ session: Session; state: MemoryState; socket: FakeSocket }> {
  const state = new MemoryState();
  const session = new Session(state as never, { ALLOWED_ORIGINS: "https://mcp-nexora-ai-model3d.pages.dev", PROJECTS: new FakeProjectNamespace() as never });
  await call(session, "/internal/provision", { id: sessionId, projectId: "project-test", secretHash: await sha256Hex(secrets.mcp), manageHash: await sha256Hex(secrets.manage), expiresAt: Date.now() + 86_400_000, ttlHours: 24 });
  const socket = new FakeSocket(session);
  state.sockets.push(socket);
  return { session, state, socket };
}

describe("Session Durable Object bridge contract", () => {
  beforeEach(() => vi.useRealTimers());

  it("stores only hashes, serves scene reads without a browser, and returns the bilingual offline message for rendering", async () => {
    const { session, state, socket } = await setup();
    const stored = JSON.stringify([...state.storage.values.values()]);
    expect(stored).not.toContain(secrets.mcp);
    expect(stored).not.toContain(secrets.manage);
    const read = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "get_scene" });
    expect(read.status).toBe(200);
    expect((await read.json() as { result: { revision: number } }).result.revision).toBe(7);
    const queued = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "capture_views" });
    const queuedPayload = await queued.json() as { result: { job_id: string; status: string; message: string } };
    expect(queued.status).toBe(200);
    expect(queuedPayload.result.status).toBe("queued");
    expect(queuedPayload.result.message).toBe(NO_BROWSER_MESSAGE);
    const job = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "get_job", input: { job_id: queuedPayload.result.job_id } });
    expect((await job.json() as { result: { status: string } }).result.status).toBe("queued");
    await session.webSocketMessage(socket as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    const accepted = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "capture_views" });
    expect(accepted.status).toBe(200);
      expect((await accepted.json() as { result: unknown }).result).toEqual({ ok: true, value: "fake" });
  });

  it("returns and re-sends the same queued job after a renderer disconnect", async () => {
    const { session, state, socket } = await setup();
    await session.webSocketMessage(socket as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    socket.respond = false;
    const pending = call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "capture_views" });
    let request: { type?: string; requestId?: string } | undefined;
    await vi.waitFor(() => {
      request = socket.sent.map((text) => JSON.parse(text) as { type?: string; requestId?: string }).find((item) => item.type === "request");
      expect(request?.requestId).toBeTruthy();
    });

    await session.webSocketClose(socket as never);
    const disconnected = await pending;
    const queued = (await disconnected.json() as { result: { job_id: string; status: string } }).result;
    expect(queued.job_id).toBe(request!.requestId);
    expect(queued.status).toBe("queued");
    expect((await state.storage.get<{ status: string }>(`job:${queued.job_id}`))?.status).toBe("queued");

    const replacement = new FakeSocket(session);
    state.sockets.push(replacement);
    await session.webSocketMessage(replacement as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    const replayed = replacement.sent.map((text) => JSON.parse(text) as { type?: string; requestId?: string }).find((item) => item.type === "request");
    expect(replayed?.requestId).toBe(queued.job_id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await state.storage.get<{ status: string }>(`job:${queued.job_id}`))?.status).toBe("completed");
  });

  it("rejects more than two pending browser calls and times out after 25 seconds", async () => {
    vi.useFakeTimers();
    const { session, state, socket } = await setup();
    await session.webSocketMessage(socket as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    socket.respond = false;
    const invoke = () => call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "capture_views" });
    const first = invoke();
    const second = invoke();
    await Promise.resolve();
    const third = await invoke();
    expect(third.status).toBe(429);
    const pending = Promise.all([first, second]);
    await vi.advanceTimersByTimeAsync(BRIDGE_LIMITS.timeoutMs);
    const timedOut = await pending;
    expect(timedOut.every((response) => response.status === 200)).toBe(true);
    const timedOutResults = await Promise.all(timedOut.map(async (response) => await response.json() as { result: { job_id?: string } }));
    const firstResult = timedOutResults[0]!.result;
    expect(firstResult.job_id).toBeTruthy();
    const jobBeforeReconnect = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "get_job", input: { job_id: firstResult.job_id } });
    expect((await jobBeforeReconnect.json() as { result: { status: string } }).result.status).toBe("running");
    await session.webSocketClose(socket as never);
    expect((await state.storage.get<{ status: string }>(`job:${firstResult.job_id}`))?.status).toBe("queued");
    const replacement = new FakeSocket(session);
    state.sockets.push(replacement);
    await session.webSocketMessage(replacement as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    const replayed = replacement.sent.map((text) => JSON.parse(text) as { type?: string; requestId?: string }).find((item) => item.type === "request");
    expect(timedOutResults.map((result) => result.result.job_id)).toContain(replayed?.requestId);
    await vi.advanceTimersByTimeAsync(0);
    const jobAfterReconnect = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "get_job", input: { job_id: replayed?.requestId } });
    expect((await jobAfterReconnect.json() as { result: { status: string } }).result.status).toBe("completed");
  }, 15_000);

  it("enforces per-secret rate, 1 MB results, expiry, rotation, and immediate revoke", async () => {
    const { session, state, socket } = await setup();
    const current = await state.storage.get<{ rateCount: number }>("session");
    await state.storage.put("session", { ...current!, rateCount: BRIDGE_LIMITS.mcpRequestsPerMinute - 1 });
    expect((await call(session, "/internal/authorize", { secret: secrets.mcp })).status).toBe(200);
    expect((await call(session, "/internal/authorize", { secret: secrets.mcp })).status).toBe(429);
    const renewedSecret = "0123456789abcdefghijkl";
    const renewed = await call(session, "/internal/renew", { manageToken: secrets.manage, secretHash: await sha256Hex(renewedSecret), ttlHours: 168 });
    expect(renewed.status).toBe(200);
    expect((await call(session, "/internal/authorize", { secret: secrets.mcp })).status).toBe(401);
    expect((await call(session, "/internal/authorize", { secret: renewedSecret })).status).toBe(200);
    const record = await state.storage.get<Record<string, unknown>>("session");
    await state.storage.put("session", { ...record, expiresAt: Date.now() - 1 });
    expect((await call(session, "/internal/authorize", { secret: renewedSecret })).status).toBe(410);
    const afterExpiry = "abcdefghijklmnopqrstuv";
    await call(session, "/internal/renew", { manageToken: secrets.manage, secretHash: await sha256Hex(afterExpiry), ttlHours: 24 });
    await session.webSocketMessage(socket as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    socket.result = { payload: "x".repeat(1_000_001) };
    const oversized = await call(session, "/internal/dispatch", { secret: afterExpiry, operation: "capture_views" });
    expect(oversized.status).toBe(413);
    const revoked = await call(session, "/internal/revoke", { manageToken: secrets.manage });
    expect(revoked.status).toBe(200);
    expect((await call(session, "/internal/authorize", { secret: afterExpiry })).status).toBe(401);
  }, 15_000);

  it("limits session creation by a hashed client IP", async () => {
    const state = new MemoryState();
    const router = new Session(state as never, {});
    const ipHash = await sha256Hex("203.0.113.10");
    expect((await call(router, "/internal/create-rate", { ipHash })).status).toBe(200);
    expect((await call(router, "/internal/create-rate", { ipHash })).status).toBe(200);
    expect((await call(router, "/internal/create-rate", { ipHash })).status).toBe(200);
    expect((await call(router, "/internal/create-rate", { ipHash })).status).toBe(429);
    expect(JSON.stringify([...state.storage.values.keys()])).not.toContain("203.0.113.10");
  });
});
