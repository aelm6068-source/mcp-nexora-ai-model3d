import { describe, expect, it } from "vitest";
import { fetch as workerFetch } from "../src/worker";

const allowedOrigin = "https://mcp-nexora-ai-model3d.pages.dev";
const deniedOrigin = "https://not-allowed.example";
const sessionId = "123e4567-e89b-42d3-a456-426614174000";
const manageToken = "abcdefghijklmnopqrstuv";

type Scenario = "normal" | "rate-limited" | "provision-failed" | "status-unavailable" | "router-throws";

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

class FakeStub {
  constructor(private readonly scenario: Scenario) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/internal/create-rate") {
      if (this.scenario === "router-throws") throw new Error("simulated durable object failure");
      if (this.scenario === "rate-limited") return jsonResponse({ allowed: false, retryAfterSeconds: 60 }, 429);
      return jsonResponse({ allowed: true });
    }
    if (path === "/internal/provision") {
      return this.scenario === "provision-failed" ? jsonResponse({ error: "STORAGE_UNAVAILABLE" }, 500) : jsonResponse({ ok: true });
    }
    if (path === "/internal/register-secret" || path === "/internal/remove-secret") return jsonResponse({ ok: true });
    if (path === "/internal/status") {
      if (this.scenario === "status-unavailable") return jsonResponse({ error: "STORAGE_UNAVAILABLE" }, 503);
      return jsonResponse({ id: sessionId, expiresAt: Date.now() + 60_000, ttlHours: 1, revoked: false, browserConnected: false, aiActive: false, activity: [] });
    }
    if (path === "/internal/renew") return jsonResponse({ id: sessionId, expiresAt: Date.now() + 3_600_000, ttlHours: 1, oldSecretHash: "old-hash" });
    if (path === "/internal/revoke") return jsonResponse({ secretHash: "hash" });
    if (path === "/internal/browser-socket") return jsonResponse({ error: "UPGRADE_REQUIRED" }, 400);
    return jsonResponse({ ok: true });
  }
}

class FakeNamespace {
  createRateCalls = 0;
  private readonly stub: FakeStub;

  constructor(scenario: Scenario = "normal") {
    this.stub = new FakeStub(scenario);
  }

  idFromName(name: string): string { return name; }

  get(_id: unknown): FakeStub {
    return this.stub;
  }
}

function makeRequest(path: string, method: string, origin: string, body?: string, headers?: Record<string, string>): Request {
  return new Request(`https://nexora-ai-bridge.test${path}`, {
    method,
    headers: { origin, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body,
  });
}

async function send(path: string, method: string, origin: string, scenario: Scenario = "normal", body?: string, headers?: Record<string, string>): Promise<Response> {
  const namespace = new FakeNamespace(scenario);
  const projects = new FakeNamespace(scenario);
  const response = await workerFetch(makeRequest(path, method, origin, body, headers), {
    ALLOWED_ORIGINS: allowedOrigin,
    SESSIONS: namespace,
    PROJECTS: projects,
  });
  return response;
}

function expectCors(response: Response, origin = allowedOrigin): void {
  expect(response.headers.get("access-control-allow-origin")).toBe(origin);
  expect(response.headers.get("vary")?.split(",").map((value) => value.trim().toLowerCase())).toContain("origin");
}

function expectNoCors(response: Response): void {
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
  expect(response.headers.get("vary")?.split(",").map((value) => value.trim().toLowerCase())).toContain("origin");
}

describe("session-management CORS responses", () => {
  it("answers an actual allowed POST with CORS and rejects a disallowed POST without reflecting its origin", async () => {
    const allowed = await send("/api/sessions", "POST", allowedOrigin, "normal", JSON.stringify({ ttlHours: 1 }));
    expect(allowed.status).toBe(201);
    expectCors(allowed);
    const payload = await allowed.json() as { id?: string; secret?: string; manageToken?: string };
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(payload.secret).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(payload.manageToken).toMatch(/^[A-Za-z0-9_-]{22}$/);

    const rejected = await send("/api/sessions", "POST", deniedOrigin, "normal", JSON.stringify({ ttlHours: 1 }));
    expect(rejected.status).toBe(403);
    expectNoCors(rejected);
    expect((await rejected.json() as { error?: string }).error).toBe("ORIGIN_REJECTED");
  });

  it("adds CORS to successful status, renew, and revoke responses", async () => {
    const status = await send(`/api/sessions/${sessionId}`, "GET", allowedOrigin, "normal", undefined, { authorization: `Bearer ${manageToken}` });
    expect(status.status).toBe(200);
    expectCors(status);

    const renewed = await send(`/api/sessions/${sessionId}/renew`, "POST", allowedOrigin, "normal", JSON.stringify({ ttlHours: 1 }), { authorization: `Bearer ${manageToken}` });
    expect(renewed.status).toBe(200);
    expectCors(renewed);

    const revoked = await send(`/api/sessions/${sessionId}`, "DELETE", allowedOrigin, "normal", undefined, { authorization: `Bearer ${manageToken}` });
    expect(revoked.status).toBe(200);
    expectCors(revoked);
  });

  it("keeps allowed-origin CORS on actual 4xx management responses", async () => {
    const malformed = await send("/api/sessions", "POST", allowedOrigin, "normal", "{");
    expect(malformed.status).toBe(400);
    expectCors(malformed);

    const unauthorized = await send(`/api/sessions/${sessionId}`, "GET", allowedOrigin);
    expect(unauthorized.status).toBe(401);
    expectCors(unauthorized);

    const unknown = await send("/api/sessions/not-a-session", "POST", allowedOrigin, "normal", "{}");
    expect(unknown.status).toBe(404);
    expectCors(unknown);

    const unsupported = await send(`/api/sessions/${sessionId}`, "PUT", allowedOrigin, "normal", undefined, { authorization: `Bearer ${manageToken}` });
    expect(unsupported.status).toBe(405);
    expectCors(unsupported);

    const oversized = await send("/api/sessions", "POST", allowedOrigin, "normal", JSON.stringify({ padding: "x".repeat(1_000_100) }));
    expect(oversized.status).toBe(413);
    expectCors(oversized);
  });

  it("keeps allowed-origin CORS on 429, application 500, upstream 503, and unexpected 500 responses", async () => {
    const limited = await send("/api/sessions", "POST", allowedOrigin, "rate-limited", JSON.stringify({ ttlHours: 1 }));
    expect(limited.status).toBe(429);
    expectCors(limited);

    const createFailure = await send("/api/sessions", "POST", allowedOrigin, "provision-failed", JSON.stringify({ ttlHours: 1 }));
    expect(createFailure.status).toBe(500);
    expectCors(createFailure);

    const statusFailure = await send(`/api/sessions/${sessionId}`, "GET", allowedOrigin, "status-unavailable", undefined, { authorization: `Bearer ${manageToken}` });
    expect(statusFailure.status).toBe(503);
    expectCors(statusFailure);

    const unexpectedFailure = await send("/api/sessions", "POST", allowedOrigin, "router-throws", JSON.stringify({ ttlHours: 1 }));
    expect(unexpectedFailure.status).toBe(500);
    expectCors(unexpectedFailure);
  });

  it("retains the allow-list on preflight and does not add management CORS to unrelated routes", async () => {
    const preflight = await send("/api/sessions", "OPTIONS", allowedOrigin);
    expect(preflight.status).toBe(204);
    expectCors(preflight);

    const deniedPreflight = await send("/api/sessions", "OPTIONS", deniedOrigin);
    expect(deniedPreflight.status).toBe(403);
    expectNoCors(deniedPreflight);

    const health = await send("/health", "GET", allowedOrigin);
    expect(health.status).toBe(200);
    expect(health.headers.get("access-control-allow-origin")).toBeNull();
    expect(health.headers.get("vary")?.split(",").map((value) => value.trim().toLowerCase()) ?? []).not.toContain("origin");

    const socketHandshake = await send(`/ws/${sessionId}`, "GET", allowedOrigin);
    expect(socketHandshake.status).toBe(400);
    expect(socketHandshake.headers.get("access-control-allow-origin")).toBeNull();
  });
});
