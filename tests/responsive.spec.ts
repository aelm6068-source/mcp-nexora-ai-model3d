import { test, expect, type Browser, type Page } from "@playwright/test";

const viewports = [
  { width: 360, height: 800, name: "360x800" },
  { width: 412, height: 915, name: "412x915" },
  { width: 360, height: 640, name: "360x640" },
  { width: 800, height: 360, name: "800x360" },
  { width: 640, height: 360, name: "640x360" },
  { width: 1280, height: 720, name: "1280x720" },
  { width: 1920, height: 1080, name: "1920x1080" },
] as const;
const locales = ["ar", "en"] as const;
const themes = ["coral", "paper", "sun", "night"] as const;

type Viewport = (typeof viewports)[number];
type Locale = (typeof locales)[number];
type Theme = (typeof themes)[number];

async function createMobilePage(browser: Browser, viewport: Viewport, locale: Locale, theme: Theme) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await context.addInitScript(({ selectedLocale, selectedTheme }) => {
    localStorage.setItem("nexora-locale", selectedLocale);
    localStorage.setItem("nexora-theme", selectedTheme);
  }, { selectedLocale: locale, selectedTheme: theme });
  const page = await context.newPage();
  return { context, page };
}

async function openSecondaryAction(page: Page, action: string) {
  await page.locator('[data-action="toggle-more-tools"]').click();
  const menu = page.locator("#design-actions-menu");
  await expect(menu).toBeVisible();
  const geometry = await page.evaluate(() => {
    const menuElement = document.querySelector<HTMLElement>("#design-actions-menu")!;
    const viewportElement = document.querySelector<HTMLElement>(".design-viewport")!;
    const menuRect = menuElement.getBoundingClientRect();
    const viewportRect = viewportElement.getBoundingClientRect();
    return { menu: { left: menuRect.left, right: menuRect.right, top: menuRect.top, bottom: menuRect.bottom }, viewport: { left: viewportRect.left, right: viewportRect.right, top: viewportRect.top, bottom: viewportRect.bottom } };
  });
  expect(geometry.menu.left).toBeGreaterThanOrEqual(geometry.viewport.left - 1);
  expect(geometry.menu.right).toBeLessThanOrEqual(geometry.viewport.right + 1);
  expect(geometry.menu.top).toBeGreaterThanOrEqual(geometry.viewport.top - 1);
  expect(geometry.menu.bottom).toBeLessThanOrEqual(geometry.viewport.bottom + 1);
  const actionButton = page.locator(`[data-action="${action}"]`);
  const receivesPointer = await actionButton.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const topmost = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return topmost !== null && (topmost === element || element.contains(topmost));
  });
  expect(receivesPointer, `${action} is obscured by another layer`).toBe(true);
  await actionButton.click();
}

async function expectDesignAreaAndCounter(page: Page, viewport: Viewport) {
  const geometry = await page.evaluate(() => {
    const area = document.querySelector<HTMLElement>(".design-viewport")!.getBoundingClientRect();
    const toolbar = document.querySelector<HTMLElement>(".design-toolbar")!;
    const topbar = document.querySelector<HTMLElement>(".topbar")!;
    return { width: area.width, height: area.height, viewportWidth: innerWidth, viewportHeight: innerHeight, toolbarDirection: getComputedStyle(toolbar).flexDirection, topbarHeight: topbar.getBoundingClientRect().height, toolCount: toolbar.querySelectorAll(".tool-button").length };
  });
  if (viewport.height > viewport.width) expect(geometry.height / geometry.viewportHeight).toBeGreaterThanOrEqual(0.5);
  else expect(geometry.width / geometry.viewportWidth).toBeGreaterThanOrEqual(0.55);
  expect(geometry.toolCount).toBe(5);
  if (viewport.width < 1024 && viewport.height < 480) {
    expect(geometry.topbarHeight).toBe(40);
    expect(geometry.toolbarDirection).toBe("column");
  } else if (viewport.height > viewport.width) {
    expect(geometry.toolbarDirection).toBe("row");
  }
  await expect(page.locator(".screen-design .triangle-counter")).toHaveCount(1);
  await expect(page.locator(".triangle-counter")).toHaveAttribute("data-usage-state", /^(low|medium|high)$/);
}

async function expectNoHorizontalPageOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    documentClientWidth: document.documentElement.clientWidth,
    bodyWidth: document.body.scrollWidth,
    bodyClientWidth: document.body.clientWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(metrics.documentWidth, JSON.stringify(metrics)).toBe(metrics.documentClientWidth);
  expect(metrics.bodyWidth, JSON.stringify(metrics)).toBe(metrics.bodyClientWidth);
  expect(metrics.bodyClientWidth, JSON.stringify(metrics)).toBe(metrics.documentClientWidth);
}

async function expectContainedLayout(page: Page) {
  const issues = await page.evaluate(() => {
    const selector = ".topbar, .screen, .screen-design, .screen-command-docs, .command-doc-card, .command-environment, .page-heading-copy, .design-workspace, .design-viewport, .design-inspector, .project-form, .level-options, .level-option, .recommendation-card, .project-card, .project-card-title-row, .settings-panel, .scene-tree, .scene-tree-row, .object-properties, .property-fieldset, .property-vector-grid, .command-console-panel, .activity-list, .glb-import-panel, .glb-drop-zone, .glb-analysis, .reference-panel, .reference-compare-controls, .reference-compare-field, .reference-compare-check, .reference-comparison-result, .reference-difference-figure, .capture-controls, .capture-options, .capture-view-fieldset, .capture-results, .capture-view-card, .capture-contact-sheet, .reference-opacity-field, .ai-bridge-section, .ai-bridge-secret-block, .ai-bridge-secret-value, .ai-bridge-activity-list";
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter((element) => {
        const style = getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const xOverflow = element.scrollWidth > element.clientWidth + 1 && !["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(element).overflowX);
        const outOfViewport = rect.left < -1 || rect.right > innerWidth + 1;
        return xOverflow || outOfViewport ? `${element.className || element.tagName}: ${JSON.stringify({ left: rect.left, right: rect.right, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth })}` : null;
      })
      .filter((issue): issue is string => issue !== null);
  });
  expect(issues).toEqual([]);
}

async function expectDesignColumnsDoNotOverlap(page: Page, viewport: Viewport) {
  const geometry = await page.evaluate(() => {
    const read = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element || getComputedStyle(element).display === "none") return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const intersects = (a: NonNullable<ReturnType<typeof read>>, b: NonNullable<ReturnType<typeof read>>) =>
      a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
    const viewportRect = read(".design-viewport");
    const inspector = read(".design-inspector");
    const toolbar = read(".design-toolbar");
    const tabs = read(".inspector-tabs");
    const sidePanels = read(".inspector-side-panels");
    const panelRects = Array.from(document.querySelectorAll<HTMLElement>(".inspector-side-panel"))
      .filter((element) => getComputedStyle(element).display !== "none")
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
      });
    const overlap = viewportRect && inspector ? intersects(viewportRect, inspector) : false;
    const toolbarOutsideViewport = viewportRect && toolbar
      ? toolbar.left < viewportRect.left - 1 || toolbar.top < viewportRect.top - 1 || toolbar.right > viewportRect.right + 1 || toolbar.bottom > viewportRect.bottom + 1
      : false;
    const toolbarElement = document.querySelector<HTMLElement>(".design-toolbar");
    const toolbarStyle = toolbarElement ? getComputedStyle(toolbarElement) : null;
    return { overlap, toolbarOutsideViewport, viewportRect, toolbar, toolbarFlexDirection: toolbarStyle?.flexDirection, toolbarInsets: toolbarStyle ? { top: toolbarStyle.top, bottom: toolbarStyle.bottom, left: toolbarStyle.left, right: toolbarStyle.right, transform: toolbarStyle.transform } : null, tabsDisplay: tabs ? getComputedStyle(document.querySelector(".inspector-tabs")!).display : "none", sidePanelsDisplay: sidePanels ? getComputedStyle(document.querySelector(".inspector-side-panels")!).display : "none", panelRects };
  });
  expect(geometry.overlap, `viewport/inspector overlap at ${viewport.name}`).toBe(false);
  expect(geometry.toolbarOutsideViewport, `toolbar outside viewport at ${viewport.name}: ${JSON.stringify(geometry)}`).toBe(false);
  if (viewport.width === 800) {
    expect(geometry.tabsDisplay).not.toBe("none");
    expect(geometry.sidePanelsDisplay).toBe("none");
  }
  if (viewport.width >= 1024) {
    expect(geometry.panelRects).toHaveLength(2);
    const [first, second] = geometry.panelRects;
    expect(Math.max(first!.left, second!.left)).toBeGreaterThanOrEqual(Math.min(first!.right, second!.right) - 1);
  }
}

async function expectEditorFieldsContained(page: Page) {
  const issues = await page.evaluate(() => {
    const visible = (element: HTMLElement) => {
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
    };
    const containedSelectors = [
      [".scene-tree-row", ".scene-tree"],
      [".property-fieldset", ".object-properties"],
      [".property-vector-grid", ".property-fieldset"],
      [".object-properties", ".inspector-content, .inspector-side-content"],
      [".property-number-field input, .property-color-field input", ".inspector-content, .inspector-side-content"],
    ] as const;
    const failures: string[] = [];
    for (const [childSelector, parentSelector] of containedSelectors) {
      for (const child of Array.from(document.querySelectorAll<HTMLElement>(childSelector)).filter(visible)) {
        const parent = child.closest<HTMLElement>(parentSelector);
        if (!parent || !visible(parent)) continue;
        const childRect = child.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();
        if (childRect.left < parentRect.left - 1 || childRect.right > parentRect.right + 1) {
          failures.push(`${child.className || child.tagName} is clipped by ${parent.className || parent.tagName}`);
        }
      }
    }
    const inputs = Array.from(document.querySelectorAll<HTMLElement>(".object-properties input")).filter(visible);
    for (let left = 0; left < inputs.length; left += 1) {
      for (let right = left + 1; right < inputs.length; right += 1) {
        const a = inputs[left]!.getBoundingClientRect();
        const b = inputs[right]!.getBoundingClientRect();
        if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
          failures.push("property input controls overlap");
        }
      }
    }
    return failures;
  });
  expect(issues).toEqual([]);
}

for (const viewport of viewports) {
  for (const locale of locales) {
    for (const theme of themes) {
      test(`layout ${viewport.name} · ${locale} · ${theme}`, async ({ browser }) => {
        const { context, page } = await createMobilePage(browser, viewport, locale, theme);
        try {
          await page.goto("/#/projects");
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);

          await page.goto("/#/docs");
          await expect(page.locator(".screen-command-docs")).toBeVisible();
          await expect(page.locator(".command-doc-card")).toHaveCount(11);
          await expect(page.locator(".command-docs-title")).toHaveText(locale === "ar" ? "توثيق محرك الأوامر" : "Command engine documentation");
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);

          await page.goto("/#/new");
          await expect(page.locator("#project-name")).toBeVisible();
          await expect(page.locator(".screen-form .page-heading-copy > .eyebrow")).toHaveText("NEXORA 3D");
          await expect(page.locator(".screen-form")).not.toContainText(/Stage 3|المرحلة 3/);
          await expect(page.locator(".recommendation-note")).toHaveCount(1);
          await expect(page.locator(".page-heading-copy .page-description")).toHaveCount(0);
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await page.locator("#project-name").fill("Nexora test model");
          await page.locator("#project-form button[type=submit]").click();
          await expect(page.locator(".screen-design")).toBeVisible();
          expect(new URL(page.url()).hash).toMatch(/^#\/design\/[^/]+$/);
          await expect(page.locator(".design-title-row h1")).toHaveCount(0);
          await expect(page.locator(".topbar-title")).toHaveText("Nexora test model");
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await expectDesignColumnsDoNotOverlap(page, viewport);
          await expectDesignAreaAndCounter(page, viewport);

          if (viewport.width < 1024) {
            const inspector = page.locator(".design-inspector");
            const drawerToggle = page.locator('[data-action="cycle-inspector-state"]');
            await drawerToggle.click();
            await expect(inspector).toHaveAttribute("data-inspector-state", "full");
            await drawerToggle.click();
            await expect(inspector).toHaveAttribute("data-inspector-state", "collapsed");
            await drawerToggle.click();
            await expect(inspector).toHaveAttribute("data-inspector-state", "half");
          }

          await openSecondaryAction(page, "open-command-console");
          await expect(page.locator(".command-console-panel")).toBeVisible();
          await page.locator("#command-json").fill(JSON.stringify({
            command: "batch",
            commands: [
              { command: "add_primitive", primitive: "cube", id: "matrix-cube-a", name: "Cube A" },
              { command: "add_primitive", primitive: "cube", id: "matrix-cube-b", name: "Cube B", transform: { position: [3, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } },
            ],
          }));
          await page.locator('#command-console-form button[type="submit"]').click();
          await expect(page.locator(".activity-section li").first()).toContainText(locale === "ar" ? "وحدة الأوامر" : "Command console");
          await expect(page.locator(".activity-section li").first()).toContainText("batch");
          await expect(page.locator(".command-console-feedback")).toContainText(locale === "ar" ? "تم تنفيذ الأمر" : "Command completed");
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await page.locator('[data-action="close-command-console"]').click();

          await openSecondaryAction(page, "import-glb");
          await expect(page.locator(".glb-import-panel")).toBeVisible();
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          const importPanel = await page.locator(".glb-import-panel").evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, width: rect.width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
          });
          expect(importPanel.left).toBeGreaterThanOrEqual(-1);
          expect(importPanel.right).toBeLessThanOrEqual(viewport.width + 1);
          expect(importPanel.scrollWidth).toBeLessThanOrEqual(importPanel.clientWidth + 1);
          await page.locator('[data-action="close-glb-import"]').first().click();

          await openSecondaryAction(page, "export-glb");
          const exportGeometry = await page.locator(".export-panel").evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, overflowY: style.overflowY };
          });
          expect(exportGeometry.left).toBeGreaterThanOrEqual(-1);
          expect(exportGeometry.right).toBeLessThanOrEqual(viewport.width + 1);
          expect(exportGeometry.top).toBeGreaterThanOrEqual(-1);
          expect(exportGeometry.bottom).toBeLessThanOrEqual(viewport.height + 1);
          expect(exportGeometry.scrollWidth).toBeLessThanOrEqual(exportGeometry.clientWidth + 1);
          expect(exportGeometry.overflowY).toBe("auto");
          await expect(page.locator("#export-format")).toBeVisible();
          await expect(page.locator("#export-name")).toBeVisible();
          await page.locator('[data-action="close-export"]').click();

          const sceneTab = page.locator('[data-action="select-inspector"][data-tab="scene"]');
          if (viewport.width < 1024) await sceneTab.click();
          const visibleTree = viewport.width < 1024 ? ".inspector-content" : ".inspector-side-panels";
          await page.locator(`${visibleTree} [data-action="select-object"][data-object-id="matrix-cube-b"]`).click();
          const canvas = page.locator(".viewport-host canvas");
          await canvas.scrollIntoViewIfNeeded();
          const canvasBounds = await canvas.boundingBox();
          expect(canvasBounds).not.toBeNull();
          await page.touchscreen.tap(canvasBounds!.x + canvasBounds!.width / 2, canvasBounds!.y + canvasBounds!.height / 2);
          await expect(canvas).toHaveAttribute("data-selected-object-id", "matrix-cube-a");
          for (const [tool, mode] of [["move", "translate"], ["rotate", "rotate"], ["scale", "scale"]] as const) {
            await page.locator(`[data-action="set-tool"][data-tool="${tool}"]`).click();
            await expect(page.locator(`[data-action="set-tool"][data-tool="${tool}"]`)).toHaveAttribute("aria-pressed", "true");
            await expect(canvas).toHaveAttribute("data-transform-mode", mode);
          }
          const propertiesScope = viewport.width < 1024 ? ".inspector-content" : '.inspector-side-panel[aria-labelledby="inspector-side-properties-heading"]';
          await expect(page.locator(`${propertiesScope} .object-properties`)).toBeVisible();
          await expect(page.locator(`${propertiesScope} input[data-transform-field="position"][data-axis="0"]`)).toBeVisible();
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await expectDesignColumnsDoNotOverlap(page, viewport);
          await expectEditorFieldsContained(page);

          await openSecondaryAction(page, "open-reference-panel");
          const referenceBase64 = await page.evaluate(() => {
            const canvas = document.createElement("canvas");
            canvas.width = 32;
            canvas.height = 32;
            const context = canvas.getContext("2d")!;
            context.fillStyle = "#ffffff";
            context.fillRect(8, 8, 16, 16);
            return canvas.toDataURL("image/png").split(",")[1]!;
          });
          await page.locator("#reference-file").setInputFiles({ name: "matrix-reference.png", mimeType: "image/png", buffer: Buffer.from(referenceBase64, "base64") });
          await expect(page.locator(".reference-compare-controls")).toBeVisible();
          await expect(page.locator("#reference-compare-angle")).toHaveValue("front");
          await expect(page.locator('[data-action="compare-reference"]')).toBeEnabled();
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await page.locator('[data-action="remove-reference"]').click();
          await expect(page.locator(".reference-overlay")).toHaveCount(0);

          await page.getByRole("button", { name: locale === "ar" ? "الإعدادات" : "Settings" }).click();
          await expect(page.locator(".settings-panel")).toBeVisible();
          await expect(page.locator(".ai-bridge-section")).toBeVisible();
          await expect(page.locator(".ai-bridge-section")).toContainText(locale === "ar" ? "ربط الذكاء الاصطناعي" : "Connect AI");
          await page.locator('[data-action="toggle-ai-bridge"]').click();
          await expect(page.locator('[data-action="toggle-ai-bridge"]')).toHaveAttribute("aria-expanded", "true");
          await expect(page.locator('[data-action="create-ai-bridge-session"]')).toBeVisible();
          await expect(page.locator('[data-action="create-ai-bridge-session"]')).toBeEnabled();
          await expect(page.locator(".ai-bridge-section")).not.toContainText("/mcp/");
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await expect(page.locator(".build-id")).toHaveText(/[0-9a-f]{7} · \d{4}-\d{2}-\d{2}/);
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          const settings = await page.locator(".settings-panel").evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, width: rect.width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
          });
          expect(settings.left).toBeGreaterThanOrEqual(-1);
          expect(settings.right).toBeLessThanOrEqual(viewport.width + 1);
          expect(settings.scrollWidth).toBeLessThanOrEqual(settings.clientWidth + 1);
          await page.locator('[data-action="close-settings"]').click();

          await page.goto("/#/projects");
          await expect(page.locator(".screen-projects")).toBeVisible();
          const titleRow = page.locator(".project-card-title-row");
          await expect(titleRow).toBeVisible();
          const titleRowGeometry = await titleRow.evaluate((element) => {
            const title = element.querySelector("h2")!.getBoundingClientRect();
            const badge = element.querySelector(".level-badge")!.getBoundingClientRect();
            return {
              sameRow: Math.max(title.top, badge.top) < Math.min(title.bottom, badge.bottom),
              separate: title.right <= badge.left + 1 || badge.right <= title.left + 1,
            };
          });
          expect(titleRowGeometry.sameRow).toBe(true);
          expect(titleRowGeometry.separate).toBe(true);
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
        } finally {
          await context.close();
        }
      });
    }
  }
}

test("new-project diagnostics catch viewport shrink or hidden horizontal overflow", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await context.addInitScript(() => {
    localStorage.setItem("nexora-locale", "ar");
    localStorage.setItem("nexora-theme", "coral");
  });
  const page = await context.newPage();
  try {
    await page.goto("/?debug=1#/new");
    const report = page.locator("#debug-report");
    await expect(report).toBeVisible();
    await expect(report).toContainText("document.documentElement.scrollWidth: 360");
    await expect(report).toContainText("document.documentElement.clientWidth: 360");
    await expect(report).toContainText("- لا توجد عناصر متجاوزة.");
    const metrics = await page.evaluate(() => ({
      visualScale: window.visualViewport?.scale ?? null,
      documentWidth: document.documentElement.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
      bodyWidth: document.body.scrollWidth,
      bodyClientWidth: document.body.clientWidth,
      headingFontSize: getComputedStyle(document.querySelector(".screen-form h1")!).fontSize,
      logoMarkWidth: document.querySelector(".brand-mark")!.getBoundingClientRect().width,
      formWidth: document.querySelector(".project-form")!.getBoundingClientRect().width,
    }));
    expect(metrics.visualScale).toBe(1);
    expect(metrics.documentWidth).toBe(metrics.documentClientWidth);
    expect(metrics.bodyWidth).toBe(metrics.bodyClientWidth);
    expect(metrics.headingFontSize).toBe("24px");
    expect(metrics.logoMarkWidth).toBe(28);
    expect(metrics.formWidth).toBeLessThanOrEqual(360);
  } finally {
    await context.close();
  }
});

test("project name survives IME composition and ordinary text entry; trim and length errors are explicit", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  try {
    await page.goto("/#/new");
    const input = page.locator("#project-name");
    await input.focus();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "م", selectionStart: 1, selectionEnd: 1 });
    await cdp.send("Input.imeSetComposition", { text: "مشروع", selectionStart: 5, selectionEnd: 5 });
    await cdp.send("Input.imeSetComposition", { text: "مشروع عربي", selectionStart: 10, selectionEnd: 10 });
    await cdp.send("Input.insertText", { text: "مشروع عربي" });
    await expect(input).toHaveValue("مشروع عربي");
    await page.locator("#project-form button[type=submit]").click();
    await expect(page.locator(".topbar-title")).toHaveText("مشروع عربي");
    await expect(page.locator(".project-card a")).toHaveCount(0);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nexora-projects") ?? "[]") as Array<{ name: string }>);
    expect(saved[0]?.name).toBe("مشروع عربي");

    await page.goto("/#/new");
    const ordinaryInput = page.locator("#project-name");
    await ordinaryInput.fill("  Ordinary name  ");
    await page.locator("#project-form button[type=submit]").click();
    await expect(page.locator(".topbar-title")).toHaveText("Ordinary name");

    await page.goto("/#/new");
    await page.locator("#project-name").evaluate((element) => {
      const inputElement = element as HTMLInputElement;
      inputElement.removeAttribute("maxlength");
      inputElement.value = "x".repeat(61);
    });
    await page.locator("#project-form").evaluate((form) => (form as HTMLFormElement).requestSubmit());
    await expect(page.locator("#project-name-error")).toHaveText(/60/);
    await expect(page.locator("#project-name")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator(".screen-design")).toHaveCount(0);
  } finally {
    await context.close();
  }
});
