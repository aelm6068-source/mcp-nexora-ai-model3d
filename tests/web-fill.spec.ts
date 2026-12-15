import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

const bridgeOrigin = "https://nexora-ai-bridge.jdkssjjxsi.workers.dev";
const profiles = [
  { y: 0.02, radius: 0.16 }, { y: 0.04, radius: 0.24 }, { y: 0.09, radius: 0.28 },
  { y: 0.18, radius: 0.30 }, { y: 0.30, radius: 0.34 }, { y: 0.45, radius: 0.38 },
  { y: 0.57, radius: 0.34 }, { y: 0.66, radius: 0.23 }, { y: 0.72, radius: 0.16 },
  { y: 0.90, radius: 0.15 }, { y: 0.94, radius: 0.22 }, { y: 0.97, radius: 0.22 },
] as const;

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(name: string, data: Buffer): Buffer {
  const type = Buffer.from(name, "ascii");
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([length, type, data, checksum]);
}
function interpolateRadius(y: number): number {
  for (let index = 0; index < profiles.length - 1; index += 1) {
    const a = profiles[index]!; const b = profiles[index + 1]!;
    if (y <= b.y) { const t = (y - a.y) / (b.y - a.y); return a.radius + (b.radius - a.radius) * t; }
  }
  return profiles.at(-1)!.radius;
}
function makeGeneratedVasePng(): Buffer {
  const width = 128; const height = 160; const physicalWidth = 0.8;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let row = 0; row < height; row += 1) {
    const y = 0.02 + (height - 1 - row) / (height - 1) * 0.95;
    const radius = interpolateRadius(y); const rowOffset = row * (1 + width * 4);
    raw[rowOffset] = 0;
    for (let column = 0; column < width; column += 1) {
      const x = ((column + 0.5) / width - 0.5) * physicalWidth;
      raw.set([150, 105, 75, Math.abs(x) <= radius ? 255 : 0], rowOffset + 1 + column * 4);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
async function openCommandConsole(page: Page): Promise<void> {
  await page.locator('[data-action="toggle-more-tools"]').click();
  await page.locator('[data-action="open-command-console"]').click();
  await expect(page.locator(".command-console-panel")).toBeVisible();
}
async function runConsoleCommand(page: Page, command: unknown): Promise<void> {
  await page.locator("#command-json").fill(JSON.stringify(command));
  await page.locator('#command-console-form button[type="submit"]').click();
  await expect(page.locator(".command-console-feedback")).toContainText("Command completed");
}
async function requestThroughFakeBridge(page: Page, requestId: string, operation: string, input: unknown): Promise<{ ok: boolean; result?: Record<string, unknown>; error?: unknown }> {
  await page.evaluate(({ id, op, body }) => {
    type TestSocket = { url: string; onmessage: ((event: { data: string }) => void) | null };
    const sockets = (window as Window & { __nexoraTestSockets?: TestSocket[] }).__nexoraTestSockets ?? [];
    const socket = [...sockets].reverse().find((item) => item.url.includes("/ws/") && !item.url.includes("/ws/projects/"));
    if (!socket?.onmessage) throw new Error("Fake AI bridge socket is not ready.");
    socket.onmessage({ data: JSON.stringify({ type: "request", requestId: id, operation: op, input: body }) });
  }, { id: requestId, op: operation, body: input });
  await page.waitForFunction((id) => {
    const responses = (window as Window & { __nexoraTestResponses?: Array<{ requestId: string }> }).__nexoraTestResponses ?? [];
    return responses.some((response) => response.requestId === id);
  }, requestId, { timeout: 60_000 });
  return page.evaluate((id) => {
    const responses = (window as Window & { __nexoraTestResponses?: Array<{ requestId: string; ok: boolean; result?: Record<string, unknown>; error?: unknown }> }).__nexoraTestResponses ?? [];
    return responses.find((response) => response.requestId === id)!;
  }, requestId);
}

test("generated vase Web revolves in a throttled Worker, persists source metadata, and reaches silhouette IoU ≥ 0.9", async ({ page }) => {
  test.setTimeout(120_000);
  let projectId = "";
  let storedScene: unknown = { level: "medium", objects: [], webs: [], referenceFrames: [], referenceImages: [] };
  await page.addInitScript(() => {
    localStorage.setItem("nexora-locale", "en");
    class FakeWebSocket {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
      static instances: FakeWebSocket[] = [];
      readyState = FakeWebSocket.CONNECTING;
      onopen: ((event: unknown) => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onclose: ((event: unknown) => void) | null = null;
      constructor(readonly url: string) {
        FakeWebSocket.instances.push(this);
        window.setTimeout(() => { this.readyState = FakeWebSocket.OPEN; this.onopen?.({}); }, 0);
      }
      send(raw: string): void {
        const message = JSON.parse(raw) as { type?: string; requestId?: string };
        if (message.type === "auth" && !this.url.includes("/ws/projects/")) {
          window.setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: "auth_ok" }) }), 0);
        } else if (message.type === "response") {
          const state = window as Window & { __nexoraTestResponses?: unknown[] };
          state.__nexoraTestResponses ??= []; state.__nexoraTestResponses.push(message);
        }
      }
      close(): void { this.readyState = FakeWebSocket.CLOSED; this.onclose?.({}); }
    }
    const state = window as Window & { __nexoraTestSockets?: FakeWebSocket[]; __nexoraTestResponses?: unknown[] };
    state.__nexoraTestSockets = FakeWebSocket.instances; state.__nexoraTestResponses = [];
    Object.defineProperty(globalThis, "WebSocket", { value: FakeWebSocket, configurable: true, writable: true });
  });
  await page.route(`${bridgeOrigin}/api/sessions**`, async (route) => {
    const request = route.request(); const url = new URL(request.url());
    const headers = { "access-control-allow-origin": "http://127.0.0.1:5173", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, DELETE, OPTIONS", "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
    if (request.method() === "OPTIONS") { await route.fulfill({ status: 204, headers }); return; }
    if (url.pathname === "/api/sessions" && request.method() === "POST") {
      const input = request.postDataJSON() as { projectId?: string; projectToken?: string; scene?: unknown };
      projectId = input.projectId ?? "test-project"; storedScene = input.scene ?? storedScene;
      await route.fulfill({ status: 201, headers, body: JSON.stringify({ id: "9efc1e43-82fb-4c5f-8fd2-9b21e4d4ab01", secret: "A".repeat(22), manageToken: "B".repeat(22), projectId, projectToken: input.projectToken, expiresAt: Date.now() + 3_600_000, ttlHours: 1 }) });
      return;
    }
    if (url.pathname.endsWith("/renew")) { await route.fulfill({ status: 200, headers, body: JSON.stringify({ id: "9efc1e43-82fb-4c5f-8fd2-9b21e4d4ab01", secret: "C".repeat(22), expiresAt: Date.now() + 3_600_000, ttlHours: 1 }) }); return; }
    await route.fulfill({ status: 200, headers, body: JSON.stringify({ id: "9efc1e43-82fb-4c5f-8fd2-9b21e4d4ab01", expiresAt: Date.now() + 3_600_000, ttlHours: 1, revoked: false, browserConnected: false, aiActive: false, activity: [] }) });
  });
  await page.route(`${bridgeOrigin}/api/projects/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: path.split("/").at(-1), revision: 0, scene: storedScene, hash: "generated-vase-test", savedAt: Date.now() }) });
      return;
    }
    await route.fulfill({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true }) });
  });

  const cdp = await page.context().newCDPSession(page);
  try {
    await page.goto("/#/new");
    await page.locator("#project-name").fill("Generated vase E2E");
    await page.locator("#level-medium").check();
    await page.locator('#project-form button[type="submit"]').click();
    await expect(page.locator(".screen-design")).toBeVisible();
    await expect(page.locator(".viewport-host canvas")).toHaveCount(1);

    const nodes = profiles.map((profile, index) => ({ id: `profile-${index}`, pos: [0, profile.y, 0], radius: profile.radius, tag: "vase-profile" }));
    const operations = [
      { op: "add_nodes", nodes },
      ...nodes.slice(1).map((node, index) => ({ op: "connect", a: nodes[index]!.id, b: node.id })),
      { op: "mirror", axis: "x", enabled: true, tolerance: 0.02 },
    ];
    await openCommandConsole(page);
    await runConsoleCommand(page, { command: "web_create", id: "generated-vase-web", name: "Generated vase" });
    await runConsoleCommand(page, { command: "web_edit", web_id: "generated-vase-web", operations });
    await page.locator('[data-action="close-command-console"]').click();

    await page.locator('[data-action="open-settings"]').click();
    await expect(page.locator(".ai-bridge-section")).toBeVisible();
    await page.locator('[data-action="toggle-ai-bridge"]').click();
    await page.locator('[data-action="create-ai-bridge-session"]').click();
    await expect(page.locator("#ai-bridge-connection-status")).toContainText(/\bconnected\b/i, { timeout: 15_000 });
    const environment = await requestThroughFakeBridge(page, "vase-environment", "get_environment", {});
    expect(environment.ok).toBe(true);
    expect(environment.result?.webFillLimits).toMatchObject({ maxResolution: 48, maxVoxels: 50 ** 3, maxNodes: 96, maxEdges: 192 });
    const notice = page.locator("#ai-bridge-notice");
    await notice.evaluate((element) => {
      const state = window as Window & { __nexoraFillProgress?: string[] };
      state.__nexoraFillProgress = [];
      const observer = new MutationObserver(() => { if (element.textContent?.includes("Web fill:")) state.__nexoraFillProgress!.push(element.textContent); });
      observer.observe(element, { childList: true, characterData: true, subtree: true });
    });

    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const fillStarted = Date.now();
    const fillResponse = await requestThroughFakeBridge(page, "fill-vase-e2e", "fill_web", { web_id: "generated-vase-web", mode: "revolve", resolution: 48, smooth: 0 });
    const fillElapsedMs = Date.now() - fillStarted;
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    expect(fillResponse.ok).toBe(true);
    const fillResult = fillResponse.result ?? {};
    expect(fillResult).toMatchObject({ filled: true, source_web_id: "generated-vase-web", mode: "revolve", resolution: 96, maxResolution: 48, watertight: true });
    expect(fillResult.fillDurationMs).toEqual(expect.any(Number));
    const objectId = String(fillResult.objectId ?? "");
    expect(objectId).not.toBe("");
    await expect.poll(async () => page.evaluate((id) => {
      const opening = indexedDB.open("nexora-designs");
      return new Promise((resolve) => { opening.onsuccess = () => { const db = opening.result; const get = db.transaction("projects", "readonly").objectStore("projects").get(id); get.onsuccess = () => { const saved = get.result as { scene?: { objects?: Array<Record<string, unknown>> } } | undefined; const value = saved?.scene?.objects?.find((object) => object.source_web_id === "generated-vase-web"); db.close(); resolve(value ?? null); }; }; opening.onerror = () => resolve(null); });
    }, projectId)).toMatchObject({ source_web_id: "generated-vase-web", fill_mode: "revolve", fill_resolution: 48, fill_smooth: 0 });
    const progressSeen = await page.evaluate(() => (window as Window & { __nexoraFillProgress?: string[] }).__nexoraFillProgress ?? []);
    expect(progressSeen.some((value) => /Web fill: \d+%/.test(value))).toBe(true);

    await page.locator('[data-action="close-settings"]').click();
    await page.locator('[data-action="toggle-more-tools"]').click();
    await page.locator('[data-action="open-reference-panel"]').click();
    await page.locator("#reference-file").setInputFiles({ name: "generated-vase.png", mimeType: "image/png", buffer: makeGeneratedVasePng() });
    await expect(page.locator(".reference-overlay img")).toBeVisible();
    const frame = await requestThroughFakeBridge(page, "set-vase-frame", "set_reference_frame", { view: "front", height_m: 1, anchor: "bottom", tolerance: 0.15 });
    expect(frame.ok).toBe(true);
    const analysis = await requestThroughFakeBridge(page, "analyze-vase-reference", "analyze_reference", { view: "front", horizontal_segments: 16, vertical_segments: 16, include_grid: false });
    expect(analysis.ok).toBe(true);
    await expect.poll(() => page.locator(".viewport-host canvas").getAttribute("data-rendered-triangles")).not.toBe("0");
    const comparison = await requestThroughFakeBridge(page, "compare-vase-e2e", "compare_to_reference", { object_id: objectId, angle: "front", search_best_view: false, background_tolerance: 24 });
    expect(comparison.ok).toBe(true);
    const iou = Number(comparison.result?.iou);
    expect(iou).toBeGreaterThanOrEqual(0.9);
    console.log(`WEB_FILL_CPU_4X ${JSON.stringify({ fillDurationMs: fillResult.fillDurationMs, totalElapsedMs: fillElapsedMs, resolution: fillResult.resolution, triangles: fillResult.triangles, maxTriangles: fillResult.maxTriangles, iou })}`);
  } finally {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }
});
