import { test, expect } from "@playwright/test";

async function openDesign(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/#/new");
  await page.locator("#project-name").fill("Renderer acceptance");
  await page.locator("#project-form button[type=submit]").click();
  await expect(page.locator(".viewport-host canvas")).toHaveCount(1);
}

test("WebGL2 renderer survives settings rerenders and reports bounded real drawing metrics", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  try {
    await openDesign(page);
    const canvas = page.locator(".viewport-host canvas");
    await expect(canvas).toHaveAttribute("data-antialias", /^(true|false)$/);
    await expect.poll(() => canvas.getAttribute("data-render-width")).not.toBeNull();
    await page.evaluate(() => {
      (window as Window & { __nexoraCanvas?: HTMLCanvasElement }).__nexoraCanvas = document.querySelector(".viewport-host canvas") as HTMLCanvasElement;
    });

    await page.getByRole("button", { name: "الإعدادات" }).click();
    await expect(page.locator(".performance-section")).toBeVisible();
    await expect(page.locator("[data-render-stat='draw-calls']")).toHaveText(/\d+/);
    await page.getByRole("button", { name: "English" }).click();
    await page.getByRole("button", { name: "Night" }).click();
    await expect(page.locator(".viewport-host canvas")).toHaveCount(1);
    const sameCanvas = await page.evaluate(() => (window as Window & { __nexoraCanvas?: HTMLCanvasElement }).__nexoraCanvas === document.querySelector(".viewport-host canvas"));
    expect(sameCanvas).toBe(true);
    const metrics = await canvas.evaluate((element) => ({
      width: Number((element as HTMLCanvasElement).dataset.renderWidth),
      height: Number((element as HTMLCanvasElement).dataset.renderHeight),
      ratio: Number((element as HTMLCanvasElement).dataset.pixelRatio),
      antialias: (element as HTMLCanvasElement).dataset.antialias,
      draws: Number((element as HTMLCanvasElement).dataset.drawCalls),
    }));
    expect(metrics.width).toBeGreaterThan(0);
    expect(metrics.width).toBeLessThanOrEqual(720);
    expect(metrics.height).toBeLessThanOrEqual(1280);
    expect(metrics.ratio).toBeLessThanOrEqual(1.5);
    expect(metrics.draws).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Close settings" }).click();
  } finally {
    await context.close();
  }
});

test("clear status is shown when WebGL2 is unavailable", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await context.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]): RenderingContext | null {
      if (type === "webgl2") return null;
      return original.call(this, type as "2d", ...args as [CanvasRenderingContext2DSettings]) as RenderingContext | null;
    };
  });
  const page = await context.newPage();
  try {
    await page.goto("/#/new");
    await page.locator("#project-name").fill("No WebGL2");
    await page.locator("#project-form button[type=submit]").click();
    await expect(page.locator(".viewport-status")).toContainText("WebGL 2");
    await expect(page.locator(".viewport-host canvas")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("FXAA postprocessing is activated when the WebGL context has no MSAA", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await context.addInitScript(() => {
    const prototype = WebGL2RenderingContext.prototype;
    const original = prototype.getContextAttributes;
    prototype.getContextAttributes = function (): WebGLContextAttributes | null {
      const attributes = original.call(this);
      return attributes ? { ...attributes, antialias: false } : null;
    };
  });
  const page = await context.newPage();
  try {
    await openDesign(page);
    const canvas = page.locator(".viewport-host canvas");
    await expect(canvas).toHaveAttribute("data-antialias", "false");
    await expect(canvas).toHaveAttribute("data-fxaa-enabled", "true");
    await expect.poll(() => canvas.getAttribute("data-draw-calls")).not.toBeNull();
    expect(Number(await canvas.getAttribute("data-draw-calls"))).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});

test("WebGL context loss and restoration announce status and resume drawing", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  try {
    await openDesign(page);
    const canvas = page.locator(".viewport-host canvas");
    const status = page.locator(".viewport-status");
    const nativeExtensionAvailable = await canvas.evaluate((element) => {
      const context = (element as HTMLCanvasElement).getContext("webgl2");
      const extension = context?.getExtension("WEBGL_lose_context");
      if (!extension) {
        element.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
        return false;
      }
      (window as Window & { __nexoraLossExtension?: WEBGL_lose_context }).__nexoraLossExtension = extension;
      extension.loseContext();
      return true;
    });
    await expect(status).toContainText(/WebGL context lost|فُقد اتصال عرض WebGL/);
    if (nativeExtensionAvailable) {
      await page.evaluate(() => (window as Window & { __nexoraLossExtension?: WEBGL_lose_context }).__nexoraLossExtension?.restoreContext());
    } else {
      await canvas.evaluate((element) => element.dispatchEvent(new Event("webglcontextrestored")));
    }
    await expect(status).toContainText(/viewer has recovered|تمت استعادة العارض/);
    await expect(canvas).toHaveAttribute("data-render-width", /\d+/);
  } finally {
    await context.close();
  }
});

test("CPU throttling at 4× still renders an interaction on demand", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    await openDesign(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const canvas = page.locator(".viewport-host canvas");
    const bounds = await canvas.boundingBox();
    expect(bounds).not.toBeNull();
    const x = bounds!.x + bounds!.width / 2;
    const y = bounds!.y + bounds!.height / 2;
    const started = Date.now();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 42, y + 20, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => canvas.getAttribute("data-render-ms")).not.toBeNull();
    const elapsedMs = Date.now() - started;
    const result = await canvas.evaluate((element, elapsed) => ({
      renderMs: Number((element as HTMLCanvasElement).dataset.renderMs),
      fps: document.querySelector<HTMLElement>("[data-render-stat='fps']")?.textContent ?? "0",
      drawCalls: Number((element as HTMLCanvasElement).dataset.drawCalls),
      elapsedMs: elapsed,
    }), elapsedMs);
    expect(Number.isFinite(result.renderMs)).toBe(true);
    expect(result.renderMs).toBeGreaterThanOrEqual(0);
    expect(result.drawCalls).toBeGreaterThan(0);
    console.log(`CPU_THROTTLING_4X ${JSON.stringify(result)}`);
  } finally {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => undefined);
    await context.close();
  }
});

test("rendering buffer stays within 1280×720 landscape caps on a high-DPI tablet context", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  try {
    await openDesign(page);
    const canvas = page.locator(".viewport-host canvas");
    await expect.poll(() => canvas.getAttribute("data-render-width")).not.toBeNull();
    const size = await canvas.evaluate((element) => ({
      width: Number((element as HTMLCanvasElement).dataset.renderWidth),
      height: Number((element as HTMLCanvasElement).dataset.renderHeight),
      ratio: Number((element as HTMLCanvasElement).dataset.pixelRatio),
    }));
    expect(size.width).toBeLessThanOrEqual(1280);
    expect(size.height).toBeLessThanOrEqual(720);
    expect(size.ratio).toBeLessThanOrEqual(1.5);
  } finally {
    await context.close();
  }
});

test("touch selection keeps the owning Web identity when node ids are shared", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  try {
    await openDesign(page);
    await page.locator('[data-action="toggle-more-tools"]').click();
    await page.locator('[data-action="open-command-console"]').click();
    await expect(page.locator(".command-console-panel")).toBeVisible();
    const run = async (command: unknown) => {
      await page.locator("#command-json").fill(JSON.stringify(command));
      await page.locator('#command-console-form button[type="submit"]').click();
      await expect(page.locator(".command-console-feedback")).toContainText(/Command completed|تم تنفيذ الأمر/);
    };
    await run({ command: "web_create", id: "offscreen-web", name: "Offscreen Web" });
    await run({ command: "web_edit", web_id: "offscreen-web", operations: [{ op: "add_nodes", nodes: [{ id: "shared-node", pos: [100, 0, 0], radius: 0.5, tag: "offscreen" }] }] });
    await run({ command: "web_create", id: "visible-web", name: "Visible Web" });
    await run({ command: "web_edit", web_id: "visible-web", operations: [{ op: "add_nodes", nodes: [{ id: "shared-node", pos: [0, 0, 0], radius: 0.5, tag: "visible" }] }] });
    await page.locator('[data-action="close-command-console"]').click();

    const canvas = page.locator(".viewport-host canvas");
    const bounds = await canvas.boundingBox();
    expect(bounds).not.toBeNull();
    await page.touchscreen.tap(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
    await expect(canvas).toHaveAttribute("data-selected-web-id", "visible-web");
    await expect(canvas).toHaveAttribute("data-selected-web-node-id", "shared-node");
  } finally {
    await context.close();
  }
});
