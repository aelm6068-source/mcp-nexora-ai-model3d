import { readFile } from "node:fs/promises";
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

async function openCommandConsole(page: Page): Promise<void> {
  await page.locator('[data-action="open-command-console"]').click();
  await expect(page.locator(".command-console-panel")).toBeVisible();
}

async function runConsoleCommand(page: Page, input: unknown): Promise<void> {
  await page.locator("#command-json").fill(JSON.stringify(input));
  await page.locator('#command-console-form button[type="submit"]').click();
}

async function readStoredDesign(page: Page, projectId: string): Promise<{
  id: string;
  project: { name: string; level: string };
  scene: { level: string; objects: Array<{ id: string; name: string; transform: { position: number[] }; material: { roughness: number } }> };
  hiddenIds: string[];
} | null> {
  return page.evaluate((id) => new Promise((resolve) => {
    const opening = indexedDB.open("nexora-designs", 1);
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
    await page.locator('[data-action="export-glb"]').click();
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
    await expect(page.locator(".engine-scene-count")).toContainText("0");
    await expect(page.locator(".command-console-panel")).toBeVisible();
  } finally {
    await context.close();
  }
});
