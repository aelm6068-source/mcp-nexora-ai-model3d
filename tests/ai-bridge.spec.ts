import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

const workerOrigin = "https://nexora-ai-bridge.jdkssjjxsi.workers.dev";
const appOrigin = "http://127.0.0.1:5173";
const sessionId = "9efc1e43-82fb-4c5f-8fd2-9b21e4d4ab01";
const makeToken = () => randomBytes(16).toString("base64url");

test("MCP session stays hidden, rotates on expiry, copies both connection modes, and revokes", async ({ page, context }) => {
  const secrets = [makeToken(), makeToken(), makeToken()];
  const manageToken = makeToken();
  let currentSecret = secrets[0]!;
  let expiresAt = 0;
  let createCount = 0;
  let renewCount = 0;
  let revokeCount = 0;
  const observedReferrers: string[] = [];
  const observedPaths: string[] = [];

  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: appOrigin });
  await context.addInitScript(() => {
    localStorage.setItem("nexora-locale", "ar");
    class FakeWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = FakeWebSocket.CONNECTING;
      onopen: ((event: unknown) => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onclose: ((event: unknown) => void) | null = null;
      constructor(readonly url: string) {
        window.setTimeout(() => {
          this.readyState = FakeWebSocket.OPEN;
          this.onopen?.({});
        }, 0);
      }
      send(data: string): void {
        const message = JSON.parse(data) as { type?: string };
        if (message.type === "auth") window.setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: "auth_ok" }) }), 0);
      }
      close(): void {
        this.readyState = FakeWebSocket.CLOSED;
        window.setTimeout(() => this.onclose?.({}), 0);
      }
    }
    Object.defineProperty(globalThis, "WebSocket", { value: FakeWebSocket, configurable: true, writable: true });
  });

  await page.route(`${workerOrigin}/api/sessions**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const referer = request.headers().referer;
    if (referer) observedReferrers.push(referer);
    observedPaths.push(url.pathname);
    const headers = {
      "access-control-allow-origin": appOrigin,
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      "access-control-max-age": "600",
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (url.pathname === "/api/sessions" && request.method() === "POST") {
      createCount += 1;
      currentSecret = secrets[0]!;
      expiresAt = Date.now() + 4_500;
      const input = request.postDataJSON() as { projectId?: string; projectToken?: string };
      await route.fulfill({ status: 201, headers, body: JSON.stringify({ id: sessionId, secret: currentSecret, manageToken, projectId: input.projectId, projectToken: input.projectToken, expiresAt, ttlHours: 1 }) });
      return;
    }
    if (url.pathname === `/api/sessions/${sessionId}` && request.method() === "GET") {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ id: sessionId, expiresAt, ttlHours: 1, revoked: false, browserConnected: true, aiActive: false, activity: [] }) });
      return;
    }
    if (url.pathname === `/api/sessions/${sessionId}/renew` && request.method() === "POST") {
      renewCount += 1;
      currentSecret = secrets[Math.min(renewCount, secrets.length - 1)]!;
      expiresAt = Date.now() + 3_600_000;
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ id: sessionId, secret: currentSecret, expiresAt, ttlHours: 1 }) });
      return;
    }
    if (url.pathname === `/api/sessions/${sessionId}` && request.method() === "DELETE") {
      revokeCount += 1;
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ ok: true, revoked: true }) });
      return;
    }
    await route.fulfill({ status: 404, headers, body: JSON.stringify({ error: "NOT_FOUND" }) });
  });

  await page.route(`${workerOrigin}/api/projects/**`, async (route) => {
    const projectId = new URL(route.request().url()).pathname.split("/").at(-1) ?? "project-test";
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, revision: 0, scene: { level: "weak", objects: [] }, hash: "empty-scene", savedAt: Date.now() }) });
      return;
    }
    await route.fulfill({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true }) });
  });

  await page.goto("/#/new");
  await page.locator("#project-name").fill("Bridge UI check");
  await page.locator('#project-form button[type="submit"]').click();
  await expect(page.locator(".screen-design")).toBeVisible();
  await expect(page.locator(".viewport-host canvas")).toBeAttached();
  await page.locator('[data-action="open-settings"]').click();
  await expect(page.locator(".ai-bridge-section")).toBeVisible();
  await page.locator('[data-action="toggle-ai-bridge"]').click();
  const createButton = page.locator('[data-action="create-ai-bridge-session"]');
  await expect(createButton).toBeEnabled();
  await createButton.click();

  await expect.poll(() => createCount).toBe(1);
  await expect(page.locator("#ai-bridge-connection-status")).toContainText("متصل");
  await expect(page.locator(".ai-bridge-warning")).toHaveText("عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام");
  await expect(page.locator(".ai-bridge-secret-value")).toHaveCount(0);
  await expect(page.locator('[data-action="create-ai-bridge-session"]')).toHaveCount(0);
  const sessionStorageState = await page.evaluate(() => ({
    sessionPresent: sessionStorage.getItem("nexora-ai-bridge-session-v1") !== null,
    localStorageEntry: localStorage.getItem("nexora-ai-bridge-session-v1"),
    referrerPolicy: document.querySelector('meta[name="referrer"]')?.getAttribute("content"),
  }));
  expect(sessionStorageState).toEqual({ sessionPresent: true, localStorageEntry: null, referrerPolicy: "no-referrer" });
  const initialText = await page.locator("body").innerText();
  expect(initialText).not.toContain(secrets[0]);

  await page.locator('[data-action="toggle-ai-bridge-link"]').click();
  await expect(page.locator(".ai-bridge-secret-value").first()).toContainText(secrets[0]!);
  await page.locator('[data-action="copy-ai-bridge-url"]').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${workerOrigin}/mcp/${secrets[0]}`);
  await page.locator('[data-action="toggle-ai-bridge-link"]').click();
  await expect(page.locator(".ai-bridge-secret-value")).toHaveCount(0);

  await expect.poll(() => renewCount, { timeout: 12_000, intervals: [250] }).toBe(1);
  await expect(page.locator("#ai-bridge-notice")).toContainText("تبديل السر تلقائيًا");
  await page.locator('[data-action="toggle-ai-bridge-link"]').click();
  await expect(page.locator(".ai-bridge-secret-value").first()).toContainText(secrets[1]!);
  const rotatedText = await page.locator("body").innerText();
  expect(rotatedText).not.toContain(secrets[0]);

  await page.locator('[data-action="toggle-ai-bridge-bearer"]').click();
  await expect(page.locator(".ai-bridge-secret-value").nth(1)).toContainText(`/mcp/${sessionId}`);
  await page.locator('[data-action="copy-ai-bridge-header"]').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`Authorization: Bearer ${secrets[1]}`);

  await page.locator('[data-action="renew-ai-bridge-session"]').click();
  await expect.poll(() => renewCount).toBe(2);
  await expect(page.locator(".ai-bridge-secret-value").first()).toContainText(secrets[2]!);
  await page.locator('[data-action="revoke-ai-bridge-session"]').click();
  await expect.poll(() => revokeCount).toBe(1);
  await expect(page.locator("#ai-bridge-notice")).toContainText("تم إلغاء الجلسة");
  await expect(page.locator(".ai-bridge-secret-value")).toHaveCount(0);
  const revokedText = await page.locator("body").innerText();
  expect(secrets.every((secret) => !revokedText.includes(secret))).toBe(true);
  expect(observedReferrers).toEqual([]);
  expect(observedPaths.every((path) => secrets.every((secret) => !path.includes(secret)))).toBe(true);
});
