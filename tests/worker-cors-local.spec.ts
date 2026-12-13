import { expect, test } from "@playwright/test";

const productionWorkerOrigin = "https://nexora-ai-bridge.jdkssjjxsi.workers.dev";
const localWorkerOrigin = "http://127.0.0.1:8787";
const sessionStorageKey = "nexora-ai-bridge-session-v1";

test("real Chromium creates and revokes one session through CORS against wrangler dev", async ({ page }) => {
  let session: { id: string; secret: string; manageToken: string } | null = null;
  let revoked = false;
  const apiRequests: Array<{ method: string; pathname: string }> = [];

  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === localWorkerOrigin && url.pathname.startsWith("/api/sessions")) {
      apiRequests.push({ method: request.method(), pathname: url.pathname });
    }
  });

  await page.addInitScript(({ productionOrigin, localOrigin }) => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const inputUrl = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);
      const target = new URL(inputUrl, window.location.href);
      if (target.origin === productionOrigin) {
        const localTarget = new URL(target.pathname + target.search, localOrigin);
        return nativeFetch(localTarget.toString(), init);
      }
      return nativeFetch(input, init);
    };

    const NativeWebSocket = window.WebSocket;
    class LocalBridgeWebSocket extends NativeWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        const target = new URL(String(url));
        if (target.origin === productionOrigin) {
          target.protocol = "ws:";
          target.hostname = "127.0.0.1";
          target.port = "8787";
        }
        if (protocols === undefined) super(target.toString());
        else super(target.toString(), protocols);
      }
    }
    Object.defineProperty(window, "WebSocket", { value: LocalBridgeWebSocket, configurable: true, writable: true });
    window.localStorage.setItem("nexora-locale", "ar");
  }, { productionOrigin: productionWorkerOrigin, localOrigin: localWorkerOrigin });

  try {
    await page.goto("/#/new", { waitUntil: "domcontentloaded" });
    await page.locator("#project-name").fill("Local Worker CORS check");
    await page.locator('#project-form button[type="submit"]').click();
    await expect(page.locator(".screen-design")).toBeVisible();
    await expect(page.locator(".viewport-host canvas")).toBeAttached();
    await page.locator('[data-action="open-settings"]').click();
    await expect(page.locator(".ai-bridge-section")).toBeVisible();
    await page.locator('[data-action="toggle-ai-bridge"]').click();
    const createButton = page.locator('[data-action="create-ai-bridge-session"]');
    await expect(createButton).toBeEnabled();
    await createButton.click();

    await expect.poll(() => page.evaluate((key) => Boolean(sessionStorage.getItem(key)), sessionStorageKey)).toBe(true);
    const stored = await page.evaluate((key) => {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      const value = JSON.parse(raw) as Record<string, unknown>;
      return {
        id: typeof value.id === "string" ? value.id : "",
        secret: typeof value.secret === "string" ? value.secret : "",
        manageToken: typeof value.manageToken === "string" ? value.manageToken : "",
      };
    }, sessionStorageKey);
    expect(Boolean(stored && /^[0-9a-f-]{36}$/i.test(stored.id) && /^[A-Za-z0-9_-]{22}$/.test(stored.secret) && /^[A-Za-z0-9_-]{22}$/.test(stored.manageToken))).toBe(true);
    if (stored) session = stored;
    await expect(page.locator("#ai-bridge-connection-status")).toContainText("متصل");

    const visibleText = await page.locator("body").innerText();
    expect(Boolean(session && !visibleText.includes(session.secret) && !visibleText.includes(session.manageToken))).toBe(true);
    expect(await page.evaluate((key) => localStorage.getItem(key), sessionStorageKey)).toBeNull();
    expect(await page.locator(".ai-bridge-warning").textContent()).toBe("عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام");

    await expect.poll(() => apiRequests.filter((request) => request.method === "POST" && request.pathname === "/api/sessions").length).toBe(1);

    await page.locator('[data-action="revoke-ai-bridge-session"]').click();
    await expect(page.locator("#ai-bridge-notice")).toContainText("تم إلغاء الجلسة");
    await expect.poll(() => apiRequests.filter((request) => request.method === "DELETE" && request.pathname.startsWith("/api/sessions/")).length).toBe(1);
    await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), sessionStorageKey)).toBeNull();
    revoked = true;
  } finally {
    if (session && !revoked) {
      try {
        await fetch(`${localWorkerOrigin}/api/sessions/${session.id}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${session.manageToken}`, origin: "http://127.0.0.1:5173" },
        });
      } catch {
        // Best-effort cleanup if the local worker stopped during a failed browser test.
      }
    }
  }
});
