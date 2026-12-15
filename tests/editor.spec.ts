import { readFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

const browserOptions = {
  viewport: { width: 412, height: 915 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
} as const;

async function createWeakProject(page: Page, name: string): Promise<string> {
  await page.goto("/#/new");
  await page.locator("#project-name").fill(name);
  await page.locator("#level-weak").check();
  await page.locator('#project-form button[type="submit"]').click();
  await expect(page.locator(".screen-design")).toBeVisible();
  await expect(page.locator(".viewport-host canvas")).toHaveCount(1);
  return page.evaluate(() => decodeURIComponent(location.hash.split("/").at(-1) ?? ""));
}

async function openSecondaryAction(page: Page, action: string): Promise<void> {
  await page.locator('[data-action="toggle-more-tools"]').click();
  await page.locator(`[data-action="${action}"]`).click();
}

async function openCommandConsole(page: Page): Promise<void> {
  await openSecondaryAction(page, "open-command-console");
  await expect(page.locator(".command-console-panel")).toBeVisible();
}

async function runConsoleCommand(page: Page, input: unknown): Promise<void> {
  await page.locator("#command-json").fill(JSON.stringify(input));
  await page.locator('#command-console-form button[type="submit"]').click();
}

async function readStoredDesign(page: Page, projectId: string): Promise<{
  id: string;
  project: { name: string; level: string };
  scene: { level: string; objects: Array<{ id: string; name: string; transform: { position: number[] }; material: { roughness: number } }>; referenceImages?: Array<{ view: string; file_name: string; width: number; height: number; saved_at: string }> };
  hiddenIds: string[];
} | null> {
  return page.evaluate((id) => new Promise((resolve) => {
    const opening = indexedDB.open("nexora-designs");
    opening.onerror = () => resolve(null);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction("projects", "readonly");
      const request = transaction.objectStore("projects").get(id);
      request.onsuccess = () => {
        resolve(request.result ?? null);
        database.close();
      };
      request.onerror = () => {
        resolve(null);
        database.close();
      };
    };
  }), projectId);
}

function makeTriangleGlb(): Buffer {
  const positions = Buffer.from(new Float32Array([2, 0, 0, 4, 0, 0, 2, 2, 0]).buffer);
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0", generator: "Nexora Playwright GLB test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [2, 0, 0], max: [4, 2, 0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }],
    buffers: [{ byteLength: positions.byteLength }],
  }));
  const paddedJson = Buffer.concat([json, Buffer.alloc((4 - json.byteLength % 4) % 4, 0x20)]);
  const paddedBin = Buffer.concat([positions, Buffer.alloc((4 - positions.byteLength % 4) % 4)]);
  const total = 12 + 8 + paddedJson.byteLength + 8 + paddedBin.byteLength;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(paddedJson.byteLength, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(paddedBin.byteLength, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, paddedJson, binHeader, paddedBin]);
}

function makePixelPng(): Buffer {
  const crc32 = (bytes: Buffer): number => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (name: string, data: Buffer): Buffer => {
    const type = Buffer.from(name, "ascii");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(Buffer.concat([type, data])));
    return Buffer.concat([length, type, data, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 255]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function makeSilhouettePng(): Buffer {
  const width = 64;
  const height = 64;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (1 + width * 4);
    raw[rowOffset] = 0;
    for (let x = 0; x < width; x += 1) {
      const inside = x >= 16 && x < 48 && y >= 16 && y < 48;
      raw.set([255, 255, 255, inside ? 255 : 0], rowOffset + 1 + x * 4);
    }
  }
  const crc32 = (bytes: Buffer): number => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (name: string, data: Buffer): Buffer => {
    const type = Buffer.from(name, "ascii");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(Buffer.concat([type, data])));
    return Buffer.concat([length, type, data, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function readStoredGlbAssets(page: Page, projectId: string): Promise<Array<{ fileName: string; originalSize: number; optimizedSize: number }>> {
  return page.evaluate((id) => new Promise((resolve) => {
    const opening = indexedDB.open("nexora-designs");
    opening.onerror = () => resolve([]);
    opening.onsuccess = () => {
      const database = opening.result;
      if (!database.objectStoreNames.contains("assets")) {
        database.close();
        resolve([]);
        return;
      }
      const request = database.transaction("assets", "readonly").objectStore("assets").index("projectId").getAll(id);
      request.onsuccess = () => {
        const assets = (request.result as Array<{ fileName: string; original: Blob; optimized: Blob }>).map((asset) => ({
          fileName: asset.fileName,
          originalSize: asset.original.size,
          optimizedSize: asset.optimized.size,
        }));
        database.close();
        resolve(assets);
      };
      request.onerror = () => {
        database.close();
        resolve([]);
      };
    };
  }), projectId);
}

async function readStoredReference(page: Page, projectId: string): Promise<{ fileName: string; width: number; height: number; type: string } | null> {
  return page.evaluate((id) => new Promise((resolve) => {
    const opening = indexedDB.open("nexora-designs");
    opening.onerror = () => resolve(null);
    opening.onsuccess = () => {
      const database = opening.result;
      if (!database.objectStoreNames.contains("references")) {
        database.close();
        resolve(null);
        return;
      }
      const request = database.transaction("references", "readonly").objectStore("references").get(id);
      request.onsuccess = () => {
        const reference = request.result as { fileName: string; width: number; height: number; blob: Blob } | undefined;
        resolve(reference ? { fileName: reference.fileName, width: reference.width, height: reference.height, type: reference.blob.type } : null);
        database.close();
      };
      request.onerror = () => {
        database.close();
        resolve(null);
      };
    };
  }), projectId);
}

async function readStoredReferenceImages(page: Page, projectId: string): Promise<Array<{ view: string; fileName: string; width: number; height: number }>> {
  return page.evaluate((id) => new Promise((resolve) => {
    const opening = indexedDB.open("nexora-designs");
    opening.onerror = () => resolve([]);
    opening.onsuccess = () => {
      const database = opening.result;
      if (!database.objectStoreNames.contains("reference_images")) { database.close(); resolve([]); return; }
      const request = database.transaction("reference_images", "readonly").objectStore("reference_images").index("projectId").getAll(id);
      request.onsuccess = () => {
        resolve((request.result as Array<{ view: string; fileName: string; width: number; height: number }>).map(({ view, fileName, width, height }) => ({ view, fileName, width, height })));
        database.close();
      };
      request.onerror = () => { database.close(); resolve([]); };
    };
  }), projectId);
}

test("IndexedDB v4 front reference migrates into the role-keyed v5 store", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  const page = await context.newPage();
  const project = { id: "reference-v4-migration", name: "Legacy reference migration", level: "weak", createdAt: "2026-12-14T00:00:00.000Z", updatedAt: "2026-12-14T00:00:00.000Z" };
  const imageBase64 = makePixelPng().toString("base64");
  await context.addInitScript(({ seededProject, base64 }) => {
    localStorage.setItem("nexora-locale", "en");
    localStorage.setItem("nexora-projects", JSON.stringify([seededProject]));
    const opening = indexedDB.open("nexora-designs", 4);
    opening.onupgradeneeded = () => {
      const database = opening.result;
      database.createObjectStore("projects", { keyPath: "id" });
      database.createObjectStore("assets", { keyPath: ["projectId", "assetId"] }).createIndex("projectId", "projectId", { unique: false });
      database.createObjectStore("references", { keyPath: "projectId" });
    };
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction(["projects", "references"], "readwrite");
      transaction.objectStore("projects").put({ id: seededProject.id, schemaVersion: 1, project: seededProject, scene: { level: "weak", objects: [] }, hiddenIds: [], savedAt: seededProject.updatedAt });
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      transaction.objectStore("references").put({ projectId: seededProject.id, fileName: "legacy-front.png", width: 1, height: 1, blob: new Blob([bytes], { type: "image/png" }), savedAt: seededProject.updatedAt });
      transaction.oncomplete = () => database.close();
    };
  }, { seededProject: project, base64: imageBase64 });
  try {
    await page.goto(`/#/design/${project.id}`);
    await expect(page.locator(".screen-design")).toBeVisible();
    await expect(page.locator(".reference-overlay img")).toBeVisible();
    await expect.poll(async () => readStoredReference(page, project.id)).toEqual({ fileName: "legacy-front.png", width: 1, height: 1, type: "image/png" });
    await expect.poll(async () => readStoredReferenceImages(page, project.id)).toEqual([{ view: "front", fileName: "legacy-front.png", width: 1, height: 1 }]);
    const version = await page.evaluate(() => new Promise<number>((resolve, reject) => {
      const request = indexedDB.open("nexora-designs");
      request.onsuccess = () => { const database = request.result; const value = database.version; database.close(); resolve(value); };
      request.onerror = () => reject(request.error);
    }));
    expect(version).toBe(5);
  } finally {
    await context.close();
  }
});

test("editor selection, properties, rename, hide, delete/undo, IndexedDB restore and GLB export", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  try {
    const projectId = await createWeakProject(page, "Editor persistence");
    await openCommandConsole(page);
    await runConsoleCommand(page, {
      command: "batch",
      commands: [
        { command: "add_primitive", primitive: "cube", id: "cube-a", name: "Cube A" },
        { command: "add_primitive", primitive: "cube", id: "cube-b", name: "Cube B", transform: { position: [3, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } },
      ],
    });
    await expect(page.locator(".command-console-feedback")).toContainText("Command completed");
    await expect(page.locator(".activity-section li").first()).toContainText("batch");
    await expect(page.locator(".activity-section li").first()).toContainText("Command console");
    await page.locator('[data-action="close-command-console"]').click();

    await page.locator('[data-action="select-inspector"][data-tab="scene"]').click();
    await page.locator('.inspector-content [data-action="select-object"][data-object-id="cube-b"]').click();
    const canvas = page.locator(".viewport-host canvas");
    const canvasBounds = await canvas.boundingBox();
    expect(canvasBounds).not.toBeNull();
    await page.touchscreen.tap(canvasBounds!.x + canvasBounds!.width / 2, canvasBounds!.y + canvasBounds!.height / 2);
    await expect(canvas).toHaveAttribute("data-selected-object-id", "cube-a");

    for (const [tool, mode] of [["move", "translate"], ["rotate", "rotate"], ["scale", "scale"]] as const) {
      await page.locator(`[data-action="set-tool"][data-tool="${tool}"]`).click();
      await expect(canvas).toHaveAttribute("data-transform-mode", mode);
    }
    const positionX = page.locator('.inspector-content input[data-transform-field="position"][data-axis="0"]');
    await positionX.fill("1.5");
    await positionX.dispatchEvent("change", { bubbles: true });
    await expect(positionX).toHaveValue("1.5");
    const roughness = page.locator('.inspector-content input[data-material-field="roughness"]');
    await roughness.fill("0.4");
    await roughness.dispatchEvent("change", { bubbles: true });
    await expect(roughness).toHaveValue("0.4");

    await page.locator('[data-action="select-inspector"][data-tab="scene"]').click();
    const renameInput = page.locator('.inspector-content [data-object-name-id="cube-a"]');
    await renameInput.fill("Renamed Cube");
    await renameInput.dispatchEvent("change", { bubbles: true });
    await expect(page.locator('.inspector-content [data-object-row="cube-a"] .object-name-text')).toHaveText("Renamed Cube");
    const hideButton = page.locator('.inspector-content [data-action="toggle-object-visibility"][data-object-id="cube-a"]');
    await hideButton.click();
    await expect(page.locator('.inspector-content [data-object-row="cube-a"]')).toHaveClass(/is-hidden/);
    await expect(page.locator('.inspector-content [data-action="toggle-object-visibility"][data-object-id="cube-a"]')).toHaveAttribute("aria-pressed", "true");

    await page.locator('.inspector-content [data-action="delete-object"][data-object-id="cube-b"]').click();
    await expect(page.locator('.inspector-content [data-object-row="cube-b"]')).toHaveCount(0);
    await openCommandConsole(page);
    await page.locator('[data-action="undo-command"]').click();
    await expect(page.locator(".activity-section li").first()).toContainText("undo");
    await expect(page.locator(".activity-section li").first()).toContainText("User");
    await expect(page.locator('.inspector-content [data-object-row="cube-b"]')).toBeVisible();
    await page.locator('[data-action="close-command-console"]').click();

    await expect.poll(async () => {
      const saved = await readStoredDesign(page, projectId);
      const renamed = saved?.scene.objects.find((object) => object.id === "cube-a");
      return {
        name: saved?.project.name,
        level: saved?.scene.level,
        objectCount: saved?.scene.objects.length,
        renamed: renamed?.name,
        positionX: renamed?.transform.position[0],
        roughness: renamed?.material.roughness,
        hidden: saved?.hiddenIds.includes("cube-a"),
      };
    }).toEqual({ name: "Editor persistence", level: "weak", objectCount: 2, renamed: "Renamed Cube", positionX: 1.5, roughness: 0.4, hidden: true });

    await page.reload();
    await expect(page.locator('.inspector-content [data-object-row="cube-a"] .object-name-text')).toHaveText("Renamed Cube");
    await expect(page.locator('.inspector-content [data-object-row="cube-a"]')).toHaveClass(/is-hidden/);
    await page.locator('.inspector-content [data-action="toggle-object-visibility"][data-object-id="cube-a"]').click();
    await expect(page.locator('.inspector-content [data-object-row="cube-a"]')).not.toHaveClass(/is-hidden/);
    await page.locator('.inspector-content [data-action="select-object"][data-object-id="cube-a"]').click();
    await expect(page.locator('.inspector-content input[data-transform-field="position"][data-axis="0"]')).toHaveValue("1.5");
    await expect(page.locator('.inspector-content input[data-material-field="roughness"]')).toHaveValue("0.4");

    const downloadPromise = page.waitForEvent("download");
    await openSecondaryAction(page, "export-glb");
    await expect(page.locator(".export-panel")).toBeVisible();
    await page.locator("#export-name").fill("nexora-scene");
    await page.locator('#export-form button[type="submit"]').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("nexora-scene.glb");
    const downloadedPath = await download.path();
    expect(downloadedPath).not.toBeNull();
    const bytes = await readFile(downloadedPath!);
    expect(bytes.subarray(0, 4).toString("ascii")).toBe("glTF");
    expect(bytes.readUInt32LE(4)).toBe(2);
    const jsonLength = bytes.readUInt32LE(12);
    const glbJson = JSON.parse(bytes.toString("utf8", 20, 20 + jsonLength)) as { nodes?: Array<{ name?: string }> };
    const exportedNames = glbJson.nodes?.map((node) => node.name) ?? [];
    expect(exportedNames).toContain("Cube B");
    expect(exportedNames).toContain("Renamed Cube");
  } finally {
    await context.close();
  }
});

test("over-limit console batch is rejected atomically with the level limit explained", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  try {
    await createWeakProject(page, "Limit rejection");
    await openCommandConsole(page);
    const commands = Array.from({ length: 53 }, (_, index) => ({
      command: "add_primitive",
      primitive: "sphere",
      id: `sphere-${index}`,
      name: `Sphere ${index}`,
    }));
    await runConsoleCommand(page, { command: "batch", commands });
    const feedback = page.locator(".command-console-feedback");
    await expect(feedback).toContainText(/Scene triangle limit exceeded/);
    await expect(feedback).toContainText(/49,920 current \+ 960 requested = 50,880 triangles/);
    await expect(feedback).toContainText(/50,000 allowed for level weak/);
    await expect(page.locator(".activity-section li").first()).toHaveClass(/is-error/);
    await expect(page.locator(".activity-section li").first()).toContainText("Command console");
    await expect(page.locator('[data-object-row^="sphere-"]')).toHaveCount(0);
    await expect(page.locator(".triangle-counter strong")).toHaveText("0");
    await expect(page.locator(".command-console-panel")).toBeVisible();
  } finally {
    await context.close();
  }
});


test("generated GLB is analyzed before confirmation, saved locally, and restored after reload", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  try {
    const projectId = await createWeakProject(page, "GLB import persistence");
    const original = makeTriangleGlb();
    await openSecondaryAction(page, "import-glb");
    await page.locator("#glb-file").setInputFiles({ name: "triangle.glb", mimeType: "model/gltf-binary", buffer: original });
    await page.locator('[data-action="analyze-glb"]').click();
    await expect(page.locator(".glb-analysis")).toBeVisible();
    await expect(page.locator(".glb-ready-note")).toContainText("Preview is ready");
    await expect(page.locator(".glb-analysis-grid")).toContainText("1");
    await expect(page.locator('[data-action="confirm-glb-import"]')).toBeEnabled();
    await page.locator('[data-action="confirm-glb-import"]').click();
    await expect(page.locator(".glb-import-panel")).toHaveCount(0);
    await expect(page.locator('.scene-tree-row .object-name-text')).toHaveText("triangle");
    await expect.poll(async () => readStoredGlbAssets(page, projectId)).toEqual([
      { fileName: "triangle.glb", originalSize: original.byteLength, optimizedSize: expect.any(Number) },
    ]);

    await page.reload();
    await expect(page.locator(".screen-design")).toBeVisible();
    await expect(page.locator('.inspector-content .scene-tree-row .object-name-text')).toHaveText("triangle");
    const restoredAssets = await readStoredGlbAssets(page, projectId);
    expect(restoredAssets).toHaveLength(1);
    expect(restoredAssets[0]?.fileName).toBe("triangle.glb");
    expect(restoredAssets[0]?.originalSize).toBe(original.byteLength);
    expect(restoredAssets[0]?.optimizedSize).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});

test("remote GLB blocked by CORS shows a clear recovery message", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  await context.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = String(input);
      if (url.includes("blocked.example")) return Promise.reject(new TypeError("Failed to fetch"));
      if (url.includes("oversized.example")) {
        return Promise.resolve(new Response(new Uint8Array(8 * 1024 * 1024 + 1), {
          status: 200,
          headers: { "content-type": "model/gltf-binary" },
        }));
      }
      return nativeFetch(input, init);
    };
  });
  const page = await context.newPage();
  try {
    await createWeakProject(page, "CORS rejection");
    await openSecondaryAction(page, "import-glb");
    await page.locator("#glb-url").fill("https://blocked.example/model.glb");
    await page.locator('[data-action="load-glb-url"]').click();
    await expect(page.locator(".glb-import-error")).toContainText("CORS restrictions");
    await expect(page.locator(".glb-import-error")).toContainText("choose a local file");

    await page.locator("#glb-url").fill("https://oversized.example/model.glb");
    await page.locator('[data-action="load-glb-url"]').click();
    await expect(page.locator(".glb-import-error")).toContainText("more than 8,388,608 bytes received");
    await expect(page.locator(".glb-import-error")).toContainText("8,388,608 bytes allowed for level weak");
  } finally {
    await context.close();
  }
});

test("oversized local GLB is rejected with the active level's file-size limit", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  try {
    await createWeakProject(page, "File size rejection");
    await openSecondaryAction(page, "import-glb");
    await page.locator("#glb-file").setInputFiles({
      name: "oversized.glb",
      mimeType: "model/gltf-binary",
      buffer: Buffer.alloc(8 * 1024 * 1024 + 1),
    });
    await page.locator('[data-action="analyze-glb"]').click();
    await expect(page.locator(".glb-import-error")).toContainText("GLB file size limit exceeded");
    await expect(page.locator(".glb-import-error")).toContainText("8,388,608 bytes allowed for level weak");
    await expect(page.locator(".glb-analysis")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("capture_views exports PNG and JPEG offscreen without moving the user camera; reference images persist and delete locally", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  try {
    const projectId = await createWeakProject(page, "Capture and reference");
    await openCommandConsole(page);
    await runConsoleCommand(page, { command: "add_primitive", primitive: "cube", id: "capture-cube", name: "Capture cube" });
    await expect(page.locator(".command-console-feedback")).toContainText("Command completed");
    await page.locator('[data-action="close-command-console"]').click();

    const referencePng = makePixelPng();
    await openSecondaryAction(page, "open-reference-panel");
    await page.locator("#reference-file").setInputFiles({ name: "test-reference.png", mimeType: "image/png", buffer: referencePng });
    await expect(page.locator(".reference-overlay img")).toBeVisible();
    await expect.poll(async () => readStoredReference(page, projectId)).toEqual({ fileName: "test-reference.png", width: 1, height: 1, type: "image/png" });
    for (const [index, view] of ["left", "right", "top"].entries()) {
      await page.locator("#reference-view").selectOption(view);
      await page.locator("#reference-file").setInputFiles({ name: `${view}-reference.png`, mimeType: "image/png", buffer: referencePng });
      await expect.poll(async () => (await readStoredReferenceImages(page, projectId)).length).toBe(index + 2);
    }
    expect(await readStoredReferenceImages(page, projectId)).toHaveLength(4);
    expect((await readStoredDesign(page, projectId))?.scene.referenceImages).toHaveLength(4);
    await page.locator("#reference-view").selectOption("back");
    await page.locator("#reference-file").setInputFiles({ name: "fifth-reference.png", mimeType: "image/png", buffer: referencePng });
    await expect(page.locator(".reference-status")).toContainText("up to four reference images");
    await expect.poll(async () => (await readStoredReferenceImages(page, projectId)).length).toBe(4);
    await page.locator("#reference-view").selectOption("front");
    await page.locator("#reference-opacity").evaluate((element) => {
      const slider = element as HTMLInputElement;
      slider.value = "0.3";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(page.locator(".reference-overlay img")).toHaveCSS("opacity", "0.3");
    await page.locator('[data-action="toggle-reference"]').click();
    await expect(page.locator(".reference-overlay img")).toHaveCount(0);
    await page.locator('[data-action="toggle-reference"]').click();
    await expect(page.locator(".reference-overlay img")).toHaveCSS("opacity", "0.3");

    await page.reload();
    await expect(page.locator(".reference-overlay img")).toBeVisible();
    await expect.poll(async () => readStoredReference(page, projectId)).toMatchObject({ fileName: "test-reference.png", width: 1, height: 1 });
    await expect(page.locator(".viewport-host canvas")).toHaveAttribute("data-camera-position", /,/);
    const canvas = page.locator(".viewport-host canvas");
    const cameraPositionBefore = await canvas.getAttribute("data-camera-position");
    const cameraTargetBefore = await canvas.getAttribute("data-camera-target");
    await openCommandConsole(page);
    await runConsoleCommand(page, {
      command: "set_reference_frame",
      view: "front",
      image_width_px: 1,
      image_height_px: 1,
      height_m: 1,
      anchor: "bottom",
      tolerance: 0.15,
    });
    await expect(page.locator(".command-console-feedback")).toContainText("Command completed");
    await page.locator('[data-action="close-command-console"]').click();

    await page.locator("#capture-width").fill("256");
    await page.locator("#capture-height").fill("256");
    await page.locator("#capture-contact-sheet").check();
    await page.locator("#capture-overlay-reference").check();
    await page.locator("#capture-grid").check();
    await page.locator('[data-action="capture-views"]').click();
    await expect(page.locator(".capture-view-card")).toHaveCount(6, { timeout: 30_000 });
    await expect(page.locator(".capture-contact-sheet img")).toBeVisible();
    await expect(page.locator(".capture-status")).not.toContainText("failed");
    const pngResults = await page.locator(".capture-view-card img").evaluateAll((images) => images.map((image) => ({
      src: (image as HTMLImageElement).src,
      width: (image as HTMLImageElement).naturalWidth,
      height: (image as HTMLImageElement).naturalHeight,
    })));
    expect(pngResults).toHaveLength(6);
    for (const image of pngResults) {
      expect(image.src).toMatch(/^data:image\/png;base64,/);
      expect(image.width).toBe(256);
      expect(image.height).toBe(256);
    }
    const sheetDimensions = await page.locator(".capture-contact-sheet img").evaluate((image) => ({ width: (image as HTMLImageElement).naturalWidth, height: (image as HTMLImageElement).naturalHeight }));
    expect(sheetDimensions.width).toBeLessThanOrEqual(1_024);
    expect(sheetDimensions.height).toBeLessThanOrEqual(1_024);
    await expect(page.locator(".capture-camera-data").first()).toContainText('"position"');
    await expect(canvas).toHaveAttribute("data-camera-position", cameraPositionBefore!);
    await expect(canvas).toHaveAttribute("data-camera-target", cameraTargetBefore!);

    const jsonDownloadPromise = page.waitForEvent("download");
    await page.locator('[data-action="download-capture-json"]').click();
    const jsonDownload = await jsonDownloadPromise;
    expect(jsonDownload.suggestedFilename()).toBe("nexora-captured-views.json");
    const jsonPath = await jsonDownload.path();
    expect(jsonPath).not.toBeNull();
    const capturedJson = JSON.parse(await readFile(jsonPath!, "utf8")) as { format: string; target: { scope: string; object_id?: string }; views: Array<{ view: string; dataUrl: string; camera: { position: number[] } }> };
    expect(capturedJson.format).toBe("png");
    expect(capturedJson.target).toMatchObject({ scope: "scene" });
    expect(capturedJson.views).toHaveLength(6);
    expect(capturedJson.views[0]?.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(capturedJson.views[0]?.camera.position).toHaveLength(3);

    for (const angle of ["back", "left", "right", "top", "three_quarter"]) {
      await page.locator(`[data-capture-view="${angle}"]`).uncheck();
    }
    await page.locator("#capture-contact-sheet").uncheck();
    await page.locator("#capture-overlay-reference").uncheck();
    await page.locator("#capture-grid").uncheck();
    await page.locator("#capture-format").selectOption("jpeg");
    await page.locator('[data-action="capture-views"]').click();
    await expect(page.locator(".capture-view-card")).toHaveCount(1, { timeout: 30_000 });
    await expect(page.locator('.capture-view-card[data-captured-view="front"] img')).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
    await expect(page.locator(".capture-contact-sheet")).toHaveCount(0);
    await expect(canvas).toHaveAttribute("data-camera-position", cameraPositionBefore!);
    await expect(canvas).toHaveAttribute("data-camera-target", cameraTargetBefore!);
    const savedDesign = await readStoredDesign(page, projectId);
    expect(savedDesign?.scene.objects.map((object) => object.id)).toEqual(["capture-cube"]);

    await page.locator('[data-action="remove-reference"]').click();
    await expect(page.locator(".reference-overlay img")).toBeVisible();
    await expect(page.locator("#reference-view")).toHaveValue("left");
    await expect.poll(async () => readStoredReference(page, projectId)).toBeNull();
    await expect.poll(async () => readStoredReferenceImages(page, projectId)).toHaveLength(3);
    await expect.poll(async () => (await readStoredDesign(page, projectId))?.scene.referenceImages?.map((image) => image.view)).toEqual(["left", "right", "top"]);
    await openSecondaryAction(page, "open-reference-panel");
    await page.locator("#reference-view").selectOption("front");
    await page.locator("#reference-file").setInputFiles({ name: "keep-until-project-delete.png", mimeType: "image/png", buffer: makePixelPng() });
    await expect(page.locator(".reference-overlay img")).toBeVisible();
    await expect.poll(async () => readStoredReference(page, projectId)).toMatchObject({ fileName: "keep-until-project-delete.png", width: 1, height: 1 });
    await page.goto("/#/projects");
    await page.locator(`[data-action="request-delete"][data-project-id="${projectId}"]`).click();
    await page.locator(`[data-action="confirm-delete"][data-project-id="${projectId}"]`).click();
    await expect(page.locator(".project-card")).toHaveCount(0);
    await expect.poll(async () => readStoredReference(page, projectId)).toBeNull();
  } finally {
    await context.close();
  }
});

test("compare_to_reference shows the IoU, difference legend, and six-view scores without changing the scene or camera", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  try {
    const projectId = await createWeakProject(page, "Reference comparison");
    await openCommandConsole(page);
    await runConsoleCommand(page, { command: "add_primitive", primitive: "cube", id: "comparison-cube", name: "Comparison cube" });
    await expect(page.locator(".command-console-feedback")).toContainText("Command completed");
    await page.locator('[data-action="close-command-console"]').click();

    const canvas = page.locator(".viewport-host canvas");
    await expect(canvas).toHaveAttribute("data-camera-position", /,/);
    const cameraPositionBefore = await canvas.getAttribute("data-camera-position");
    const cameraTargetBefore = await canvas.getAttribute("data-camera-target");
    await openSecondaryAction(page, "open-reference-panel");
    await page.locator("#reference-file").setInputFiles({ name: "cube-silhouette.png", mimeType: "image/png", buffer: makeSilhouettePng() });
    await expect(page.locator(".reference-overlay img")).toBeVisible();
    await expect(page.locator(".reference-compare-controls")).toBeVisible();
    await expect(page.locator("#reference-compare-angle")).toHaveValue("front");
    await page.locator("#reference-compare-best").check();

    await page.locator('[data-action="compare-reference"]').click();
    await expect(page.locator(".reference-comparison-result")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".reference-comparison-status")).toContainText("Silhouette comparison completed");
    const scoreText = await page.locator(".reference-comparison-result h3").innerText();
    const percentage = Number(scoreText.match(/\(([0-9]+)%\)/)?.[1] ?? 0);
    expect(percentage).toBeGreaterThan(90);
    expect(scoreText).toMatch(/\d+\.\d+/);
    await expect(page.locator(".reference-difference-figure img")).toHaveAttribute("src", /^data:image\/png;base64,/);
    await expect(page.locator(".reference-difference-figure img")).toHaveJSProperty("naturalWidth", 256);
    await expect(page.locator(".reference-difference-missing")).toContainText("Missing");
    await expect(page.locator(".reference-difference-extra")).toContainText("Extra");
    await expect(page.locator("[data-reference-view-score]")).toHaveCount(6);
    await expect.poll(async () => (await readStoredDesign(page, projectId))?.scene.objects.map((object) => object.id)).toEqual(["comparison-cube"]);
    await expect(canvas).toHaveAttribute("data-camera-position", cameraPositionBefore!);
    await expect(canvas).toHaveAttribute("data-camera-target", cameraTargetBefore!);
  } finally {
    await context.close();
  }
});


test("all local exporters generate files in Chromium with the selected format", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  const downloads: Array<{ name: string; path: string | null }> = [];
  page.on("download", async (download) => downloads.push({ name: download.suggestedFilename(), path: await download.path() }));
  try {
    await createWeakProject(page, "Exporter format checks");
    await openCommandConsole(page);
    await runConsoleCommand(page, { command: "add_primitive", primitive: "cube", id: "export-cube", name: "Export Cube" });
    await page.locator('[data-action="close-command-console"]').click();
    await openSecondaryAction(page, "export-glb");
    const cases = [
      { format: "glb", names: ["case-glb.glb"] },
      { format: "gltf", names: ["case-gltf.gltf"] },
      { format: "obj", names: ["case-obj.mtl", "case-obj.obj"] },
      { format: "stl", names: ["case-stl.stl"] },
      { format: "ply", names: ["case-ply.ply"] },
    ] as const;
    for (const entry of cases) {
      const before = downloads.length;
      await page.locator("#export-format").selectOption(entry.format);
      await page.locator("#export-name").fill(`case-${entry.format}`);
      await page.locator('#export-form button[type="submit"]').click();
      await expect(page.locator(".export-status")).toHaveText("Local export completed.", { timeout: 15_000 });
      await expect.poll(() => downloads.length, { timeout: 5_000 }).toBe(before + entry.names.length);
      const created = downloads.slice(before);
      expect(created.map((item) => item.name).sort()).toEqual([...entry.names].sort());
      for (const item of created) expect(item.path).not.toBeNull();
      const byName = new Map(created.map((item) => [item.name, item.path!]));
      if (entry.format === "glb") expect((await readFile(byName.get("case-glb.glb")!)).subarray(0, 4).toString("ascii")).toBe("glTF");
      if (entry.format === "gltf") expect(JSON.parse(await readFile(byName.get("case-gltf.gltf")!, "utf8")).asset.version).toBe("2.0");
      if (entry.format === "obj") {
        const obj = await readFile(byName.get("case-obj.obj")!, "utf8");
        const mtl = await readFile(byName.get("case-obj.mtl")!, "utf8");
        expect(obj).toContain("mtllib case-obj.mtl");
        expect(obj).toMatch(/^usemtl NexoraMaterial_\d+$/mu);
        expect(mtl).toMatch(/^newmtl NexoraMaterial_\d+$/mu);
      }
      if (entry.format === "stl") expect((await readFile(byName.get("case-stl.stl")!)).byteLength).toBeGreaterThan(84);
      if (entry.format === "ply") expect((await readFile(byName.get("case-ply.ply")!, "utf8")).startsWith("ply")).toBe(true);
    }

    const beforeUntexturedObj = downloads.length;
    await page.locator("#export-format").selectOption("obj");
    await page.locator("#export-name").fill("case-unmaterialed");
    await page.locator("#export-materials").uncheck();
    await page.locator('#export-form button[type="submit"]').click();
    await expect(page.locator(".export-status")).toHaveText("Local export completed.");
    await expect.poll(() => downloads.length, { timeout: 5_000 }).toBe(beforeUntexturedObj + 1);
    expect(downloads.slice(beforeUntexturedObj).map((item) => item.name)).toEqual(["case-unmaterialed.obj"]);
  } finally {
    await context.close();
  }
});

test("converter URL setting persists locally and disables FBX when blank", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => localStorage.setItem("nexora-locale", "en"));
  const page = await context.newPage();
  try {
    await createWeakProject(page, "Converter settings");
    await page.locator('[data-action="open-settings"]').click();
    await expect(page.locator("#converter-service-url")).toHaveValue("");
    await page.locator("#converter-api-key").fill("playwright-fake-key");
    await expect(page.locator(".converter-settings-status")).toHaveText("");
    await page.locator('[data-action="save-converter-url"]').click();
    await expect(page.locator(".converter-settings-status")).toHaveText("Service settings saved on this device.");
    await page.locator('[data-action="close-settings"]').click();
    await page.locator('[data-action="open-settings"]').click();
    await expect(page.locator("#converter-api-key")).toHaveValue("playwright-fake-key");
    await page.locator('[data-action="close-settings"]').click();
    await openSecondaryAction(page, "export-glb");
    await expect(page.locator("#export-format option[value=fbx]")).toBeDisabled();
    await expect(page.locator(".export-unavailable")).toHaveText("FBX — Not available currently");
  } finally {
    await context.close();
  }
});

test("FBX browser flow uploads one GLB, polls job status, handles network failure, and downloads FBX", async ({ browser }) => {
  const context = await browser.newContext(browserOptions);
  await context.addInitScript(() => {
    localStorage.setItem("nexora-locale", "en");
    localStorage.setItem("nexora-converter-url", "https://converter.example");
    localStorage.setItem("nexora-converter-api-key", "playwright-fake-key");
  });
  const page = await context.newPage();
  const files: string[] = [];
  page.on("download", (download) => files.push(download.suggestedFilename()));
  let postCount = 0;
  let statusCount = 0;
  let receivedOptions: unknown;
  let receivedGlb = false;
  const authorizationHeaders: string[] = [];
  await page.route("https://converter.example/**", async (route) => {
    const request = route.request();
    if (request.method() !== "OPTIONS") authorizationHeaders.push(request.headers().authorization ?? "");
    const origin = request.headers().origin ?? "http://localhost";
    const cors = { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "Authorization, Content-Type, X-Conversion-Options", "access-control-expose-headers": "Content-Disposition, Location" };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    if (request.method() === "POST") {
      postCount += 1;
      receivedOptions = request.headers()["x-conversion-options"];
      const body = request.postDataBuffer();
      receivedGlb = Boolean(body && body.subarray(0, 4).toString("ascii") === "glTF");
      await route.fulfill({ status: 202, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000001", status: "queued" }) });
      return;
    }
    if (request.url().includes("/download?")) {
      await route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="converted-model.fbx"' }, body: "mock-fbx" });
      return;
    }
    statusCount += 1;
    if (statusCount <= 3) {
      await route.abort("failed");
      return;
    }
    await route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000001", status: "completed", download_url: "/v1/jobs/00000000-0000-4000-8000-000000000001/download?token=temporary" }) });
  });
  try {
    await createWeakProject(page, "FBX browser flow");
    await openCommandConsole(page);
    await runConsoleCommand(page, { command: "add_primitive", primitive: "cube", id: "fbx-cube", name: "FBX Cube" });
    await page.locator('[data-action="close-command-console"]').click();
    await openSecondaryAction(page, "export-glb");
    await page.locator("#export-format").selectOption("fbx");
    await page.locator("#export-name").fill("selected-fbx");
    await page.locator("#export-axes").selectOption("Z-up");
    await page.locator("#export-unit").selectOption("cm");
    await page.locator("#export-materials").uncheck();
    await page.locator('#export-form button[type="submit"]').click();
    await expect(page.locator(".export-status")).toHaveText("Connection to the converter was interrupted. Check the network and retry.");
    await expect(page.locator('[data-action="retry-export"]')).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.locator('[data-action="retry-export"]').click();
    const download = await downloadPromise;
    await expect(page.locator(".export-status")).toHaveText("FBX conversion completed and downloaded.");
    expect(download.suggestedFilename()).toBe("selected-fbx.fbx");
    expect(postCount).toBe(1);
    expect(statusCount).toBeGreaterThanOrEqual(2);
    expect(receivedGlb).toBe(true);
    expect(JSON.parse(String(receivedOptions))).toEqual({ axes: "Z-up", unit: "cm", includeMaterials: false });
    expect(authorizationHeaders.length).toBeGreaterThanOrEqual(4);
    expect(authorizationHeaders.every((header) => header === "Bearer playwright-fake-key")).toBe(true);
    expect(files).toContain("selected-fbx.fbx");
  } finally {
    await context.close();
  }
});
