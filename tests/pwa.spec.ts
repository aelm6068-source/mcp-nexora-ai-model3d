import { test, expect, type Browser, type BrowserContext } from "@playwright/test";

const androidContextOptions = {
  viewport: { width: 360, height: 800 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
} as const;

async function inspectManifest(context: BrowserContext): Promise<void> {
  const page = await context.newPage();
  await page.goto("/");
  const devtools = await context.newCDPSession(page);
  await devtools.send("Page.enable");
  const applicationManifest = await devtools.send("Page.getAppManifest");
  expect(applicationManifest.url).toContain("/manifest.webmanifest");
  expect(applicationManifest.errors).toEqual([]);

  const manifest = await page.evaluate(async () => {
    const response = await fetch("/manifest.webmanifest");
    const data = await response.json() as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      display_override: string[];
      orientation: string;
      theme_color: string;
      background_color: string;
      lang: string;
      dir: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };
    const iconStatuses = await Promise.all(data.icons.map(async (icon) => {
      const iconResponse = await fetch(icon.src);
      return { src: icon.src, status: iconResponse.status };
    }));
    return { responseStatus: response.status, data, iconStatuses };
  });

  expect(manifest.responseStatus).toBe(200);
  expect(manifest.data).toMatchObject({
    name: "Nexora 3D",
    short_name: "Nexora",
    start_url: "/",
    scope: "/",
    display: "fullscreen",
    display_override: ["fullscreen", "standalone", "minimal-ui"],
    orientation: "any",
    theme_color: "#f4f4f6",
    background_color: "#f4f4f6",
    lang: "ar",
    dir: "rtl",
  });
  expect(manifest.data.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: "192x192", type: "image/png", purpose: "any" }),
    expect.objectContaining({ sizes: "512x512", type: "image/png", purpose: "any" }),
    expect.objectContaining({ sizes: "512x512", type: "image/png", purpose: "maskable" }),
  ]));
  expect(manifest.iconStatuses.every((icon) => icon.status === 200)).toBe(true);
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute("href")).toBe("/apple-touch-icon.png");
  await devtools.detach();
  await page.close();
}

async function inspectOfflineShell(browser: Browser, contextOptions: Parameters<Browser["newContext"]>[0]): Promise<void> {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  try {
    await page.goto("/");
    await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === "activated");
    const registration = await page.evaluate(async () => {
      const active = await navigator.serviceWorker.ready;
      const cacheNames = await caches.keys();
      const shellCacheName = cacheNames.find((name) => name.startsWith("nexora-shell-"));
      const keys = shellCacheName ? await (await caches.open(shellCacheName)).keys() : [];
      return {
        scope: active.scope,
        state: active.active?.state,
        cacheName: shellCacheName ?? null,
        cachedUrls: keys.map((request) => new URL(request.url).pathname),
        controlled: Boolean(navigator.serviceWorker.controller),
      };
    });
    expect(registration.scope).toBe(new URL("/", page.url()).toString());
    expect(registration.state).toBe("activated");
    expect(registration.cacheName).toMatch(/^nexora-shell-\d{4}-\d{2}-\d{2}-[0-9a-f]{7}$/);
    expect(registration.cachedUrls.some((url) => url.endsWith(".js"))).toBe(true);
    expect(registration.cachedUrls.some((url) => url.endsWith(".css"))).toBe(true);
    expect(registration.cachedUrls).toContain("/manifest.webmanifest");
    expect(registration.cachedUrls).toContain("/fonts/ibm-plex-sans-arabic-400-arabic.woff2");

    if (!registration.controlled) {
      await page.reload();
    }
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".topbar")).toBeVisible();
    await expect(page.locator(".settings-trigger")).toBeVisible();
    await page.goto("/#/docs", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".command-doc-card")).toHaveCount(10);
  } finally {
    await context.close();
  }
}

test("manifest, icons, and active service worker are visible in desktop and Android-emulated Chromium", async ({ browser }) => {
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    await inspectManifest(desktop);
  } finally {
    await desktop.close();
  }

  const android = await browser.newContext(androidContextOptions);
  try {
    await inspectManifest(android);
  } finally {
    await android.close();
  }
});

test("the versioned app shell opens offline on desktop and Android-emulated Chromium", async ({ browser }) => {
  await inspectOfflineShell(browser, { viewport: { width: 1280, height: 720 } });
  await inspectOfflineShell(browser, androidContextOptions);
});

test("install controls explain iOS and unsupported-browser paths and can use the deferred prompt", async ({ browser }) => {
  const fallbackContext = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    await fallbackContext.addInitScript(() => {
      const waitingWorker = {
        postMessage(message: unknown) {
          (window as Window & { __nexoraUpdateMessage?: unknown }).__nexoraUpdateMessage = message;
        },
      };
      const registration = Object.assign(new EventTarget(), {
        waiting: waitingWorker,
        installing: null,
        update: async () => undefined,
      });
      const serviceWorker = Object.assign(new EventTarget(), {
        controller: { state: "activated" },
        register: async () => registration,
      });
      Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: serviceWorker });
    });
    const page = await fallbackContext.newPage();
    await page.goto("/");
    await expect(page.locator(".update-banner")).toBeVisible();
    await expect(page.locator(".update-banner")).toContainText("يتوفر تحديث");
    await page.getByRole("button", { name: "الإعدادات" }).click();
    await expect(page.locator(".install-section .install-instructions")).toContainText("قائمة المتصفح");
    await expect(page.locator(".fullscreen-section")).toContainText("احذفه ثم ثبّته من جديد");
    await expect(page.locator('[data-action="toggle-fullscreen"]')).toBeVisible();

    await page.evaluate(() => {
      const promptEvent = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: "accepted"; platform: "web" }>;
      };
      promptEvent.prompt = async () => {
        const target = window as Window & { __nexoraPromptCalls?: number };
        target.__nexoraPromptCalls = (target.__nexoraPromptCalls ?? 0) + 1;
      };
      promptEvent.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
      window.dispatchEvent(promptEvent);
    });
    const installButton = page.getByRole("button", { name: "تثبيت Nexora 3D" });
    await expect(installButton).toBeVisible();
    await installButton.click();
    await expect(page.locator(".install-section .install-instructions")).toContainText("قائمة المتصفح");
    await expect(installButton).toHaveCount(0);
    expect(await page.evaluate(() => (window as Window & { __nexoraPromptCalls?: number }).__nexoraPromptCalls)).toBe(1);

    await page.getByRole("button", { name: "إغلاق الإعدادات" }).click();
    await page.getByRole("button", { name: "تحديث الآن" }).click();
    expect(await page.evaluate(() => (window as Window & { __nexoraUpdateMessage?: { type: string } }).__nexoraUpdateMessage?.type)).toBe("SKIP_WAITING");
  } finally {
    await fallbackContext.close();
  }

  const iosContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });
  try {
    const page = await iosContext.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "الإعدادات" }).click();
    await expect(page.locator(".install-section .install-instructions")).toContainText("Safari");
    await expect(page.locator(".install-section .install-instructions")).toContainText("إضافة إلى الشاشة الرئيسية");
  } finally {
    await iosContext.close();
  }
});


test("fullscreen settings control enters and exits fullscreen when supported", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "الإعدادات" }).click();
    const fullscreenButton = page.locator('[data-action="toggle-fullscreen"]');
    const supported = await page.evaluate(() => document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === "function");
    expect(supported).toBe(true);
    await expect(fullscreenButton).toBeEnabled();
    await fullscreenButton.click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await expect(fullscreenButton).toHaveAttribute("aria-pressed", "true");
    await expect(fullscreenButton).toHaveText("إنهاء ملء الشاشة");
    await fullscreenButton.click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
    await expect(fullscreenButton).toHaveAttribute("aria-pressed", "false");
    await expect(fullscreenButton).toHaveText("ملء الشاشة");
  } finally {
    await context.close();
  }
});

test("fullscreen setting explains unsupported browser behavior", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.addInitScript(() => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
  });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "الإعدادات" }).click();
    await expect(page.locator('[data-action="toggle-fullscreen"]')).toBeDisabled();
    await expect(page.locator(".fullscreen-section")).toContainText("واجهة ملء الشاشة غير متاحة في هذا المتصفح.");
  } finally {
    await context.close();
  }
});
