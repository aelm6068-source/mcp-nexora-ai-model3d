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

const secrets = { mcp: "ABCDEFGHIJKLMNOPQRSTUV", manage: "zyxwvutsrqponmlkjihgfe" };
const sessionId = "123e4567-e89b-42d3-a456-426614174000";

async function call(session: Session, path: string, body: unknown): Promise<Response> {
  return session.fetch(new Request(`https://session.internal${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

async function setup(): Promise<{ session: Session; state: MemoryState; socket: FakeSocket }> {
  const state = new MemoryState();
  const session = new Session(state as never, { ALLOWED_ORIGINS: "https://mcp-nexora-ai-model3d.pages.dev" });
  await call(session, "/internal/provision", { id: sessionId, secretHash: await sha256Hex(secrets.mcp), manageHash: await sha256Hex(secrets.manage), expiresAt: Date.now() + 86_400_000, ttlHours: 24 });
  const socket = new FakeSocket(session);
  state.sockets.push(socket);
  return { session, state, socket };
}

describe("Session Durable Object bridge contract", () => {
  beforeEach(() => vi.useRealTimers());

  it("stores only hashes, requires browser pairing, and returns the bilingual offline message", async () => {
    const { session, state, socket } = await setup();
    const stored = JSON.stringify([...state.storage.values.values()]);
    expect(stored).not.toContain(secrets.mcp);
    expect(stored).not.toContain(secrets.manage);
    const denied = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "get_scene" });
    const payload = await denied.json() as { message: string };
    expect(denied.status).toBe(400);
    expect(payload.message).toBe(NO_BROWSER_MESSAGE);
    await session.webSocketMessage(socket as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    const accepted = await call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "get_scene" });
    expect(accepted.status).toBe(200);
    expect((await accepted.json() as { result: unknown }).result).toEqual({ ok: true, value: "fake" });
  });

  it("rejects more than two pending browser calls and times out after 25 seconds", async () => {
    vi.useFakeTimers();
    const { session, socket } = await setup();
    await session.webSocketMessage(socket as never, JSON.stringify({ type: "auth", manageToken: secrets.manage }));
    socket.respond = false;
    const invoke = () => call(session, "/internal/dispatch", { secret: secrets.mcp, operation: "get_scene" });
    const first = invoke();
    const second = invoke();
    await Promise.resolve();
    const third = await invoke();
    expect(third.status).toBe(429);
    const pending = Promise.all([first, second]);
    await vi.advanceTimersByTimeAsync(BRIDGE_LIMITS.timeoutMs);
    expect((await pending).every((response) => response.status === 504)).toBe(true);
  });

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
    const oversized = await call(session, "/internal/dispatch", { secret: afterExpiry, operation: "get_scene" });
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
