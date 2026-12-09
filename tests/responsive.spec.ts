import { test, expect, type Browser, type Page } from "@playwright/test";

const viewports = [
  { width: 360, height: 800, name: "360x800" },
  { width: 412, height: 915, name: "412x915" },
  { width: 800, height: 360, name: "800x360" },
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

async function expectNoHorizontalPageOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    documentClientWidth: document.documentElement.clientWidth,
    bodyWidth: document.body.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(metrics.documentWidth, JSON.stringify(metrics)).toBe(metrics.documentClientWidth);
  expect(metrics.bodyWidth, JSON.stringify(metrics)).toBeLessThanOrEqual(metrics.documentClientWidth);
}

async function expectContainedLayout(page: Page) {
  const issues = await page.evaluate(() => {
    const selector = ".topbar, .screen, .screen-design, .screen-command-docs, .command-doc-card, .command-environment, .design-workspace, .design-viewport, .design-inspector, .project-form, .settings-panel";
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
    return { overlap, toolbarOutsideViewport, tabsDisplay: tabs ? getComputedStyle(document.querySelector(".inspector-tabs")!).display : "none", sidePanelsDisplay: sidePanels ? getComputedStyle(document.querySelector(".inspector-side-panels")!).display : "none", panelRects };
  });
  expect(geometry.overlap, `viewport/inspector overlap at ${viewport.name}`).toBe(false);
  expect(geometry.toolbarOutsideViewport, `toolbar outside viewport at ${viewport.name}`).toBe(false);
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

for (const viewport of viewports) {
  for (const locale of locales) {
    for (const theme of themes) {
      test(`layout ${viewport.name} · ${locale} · ${theme}`, async ({ browser }) => {
        const { context, page } = await createMobilePage(browser, viewport, locale, theme);
        try {
          await page.goto("/");
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);

          await page.goto("/#/docs");
          await expect(page.locator(".screen-command-docs")).toBeVisible();
          await expect(page.locator(".command-doc-card")).toHaveCount(7);
          await expect(page.locator(".command-docs-title")).toHaveText(locale === "ar" ? "توثيق محرك الأوامر" : "Command engine documentation");
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);

          await page.goto("/#/new");
          await expect(page.locator("#project-name")).toBeVisible();
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await page.locator("#project-name").fill("Nexora test model");
          await page.locator("#project-form button[type=submit]").click();
          await expect(page.locator(".screen-design")).toBeVisible();
          await expect(page.locator(".design-title-row h1")).toHaveCount(0);
          await expect(page.locator(".topbar-title")).toHaveText("Nexora test model");
          await expectNoHorizontalPageOverflow(page);
          await expectContainedLayout(page);
          await expectDesignColumnsDoNotOverlap(page, viewport);

          await page.getByRole("button", { name: locale === "ar" ? "الإعدادات" : "Settings" }).click();
          await expect(page.locator(".settings-panel")).toBeVisible();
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
        } finally {
          await context.close();
        }
      });
    }
  }
}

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
