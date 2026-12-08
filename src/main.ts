import "./styles.css";

type ThemeId = "coral" | "paper" | "sun" | "night";
type Locale = "ar" | "en";

const themeIds: ThemeId[] = ["coral", "paper", "sun", "night"];
const themeNames: Record<Locale, Record<ThemeId, string>> = {
  ar: {
    coral: "مرجان",
    paper: "ورق",
    sun: "شمس",
    night: "ليل",
  },
  en: {
    coral: "Coral",
    paper: "Paper",
    sun: "Sun",
    night: "Night",
  },
};

const copy = {
  ar: {
    documentTitle: "Nexora 3D — مساحة التصميم",
    stage: "المرحلة ٢ · تأسيس الواجهة",
    theme: "الثيم",
    chooseTheme: "اختر ثيمًا",
    switchLanguage: "التبديل إلى الإنجليزية",
    tools: "الأدوات",
    toolsNote: "تُضاف الأدوات في مراحل لاحقة",
    selectTool: "تحديد",
    moveTool: "تحريك",
    rotateTool: "تدوير",
    scaleTool: "تحجيم",
    viewport: "مساحة العرض ثلاثي الأبعاد",
    viewportBadge: "مساحة العرض · عنصر نائب",
    viewportTitle: "مكان شاشة 3D",
    viewportDescription: "سيظهر هنا عارض المجسمات في مرحلة لاحقة.",
    scenePanel: "المشهد والأجسام",
    sceneEmpty: "المشهد فارغ حاليًا",
    sceneHint: "سيظهر تسلسل العناصر هنا",
    propertiesPanel: "الخصائص",
    propertiesEmpty: "اختر جسمًا لعرض خصائصه",
    propertiesHint: "لوحة الخصائص جاهزة",
    status: "هيكل تجريبي جاهز",
    footerNote: "لا يوجد محرك 3D في هذه المرحلة",
    addObject: "إضافة جسم — تتاح في مرحلة لاحقة",
    viewOrientation: "يتبدل التخطيط تلقائيًا مع اتجاه الشاشة",
  },
  en: {
    documentTitle: "Nexora 3D — Design workspace",
    stage: "Stage 2 · Interface foundation",
    theme: "Theme",
    chooseTheme: "Choose a theme",
    switchLanguage: "Switch to Arabic",
    tools: "Tools",
    toolsNote: "Tools arrive in later stages",
    selectTool: "Select",
    moveTool: "Move",
    rotateTool: "Rotate",
    scaleTool: "Scale",
    viewport: "3D viewport",
    viewportBadge: "Viewport · Placeholder",
    viewportTitle: "3D view goes here",
    viewportDescription: "The model viewer will be added in a later stage.",
    scenePanel: "Scene & objects",
    sceneEmpty: "The scene is empty",
    sceneHint: "Object hierarchy will appear here",
    propertiesPanel: "Properties",
    propertiesEmpty: "Select an object to inspect its properties",
    propertiesHint: "Properties panel placeholder",
    status: "Foundation preview ready",
    footerNote: "No 3D engine in this stage",
    addObject: "Add object — available in a later stage",
    viewOrientation: "Layout switches automatically with screen orientation",
  },
} as const;

type CopyKey = keyof (typeof copy)["en"];

const icons = {
  cube: `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="m32 6 22 12.5v27L32 58 10 45.5v-27L32 6Z"/><path d="M10.5 18.8 32 31l21.5-12.2M32 31v26"/><path d="m21 12.2 22 12.6v12.6"/></svg>`,
  select: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 3 14 11-7 1.2-3.2 5.8L5 3Z"/><path d="m12 15 4 5"/></svg>`,
  move: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5"/></svg>`,
  rotate: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.7-4L4 9"/><path d="M4 4v5h5M4 13a8 8 0 0 0 14.7 4L20 15"/><path d="M20 20v-5h-5"/></svg>`,
  scale: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><path d="m4 4 6 6m10-6-6 6M4 20l6-6m10 6-6-6"/></svg>`,
  layers: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>`,
  palette: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.1a2 2 0 0 0 1.5-3.3 1.8 1.8 0 0 1 1.4-3h1.1A4.9 4.9 0 0 0 22 9.8C22 6 17.5 3 12 3Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="9.5" cy="7.5" r="1"/><circle cx="14" cy="7" r="1"/></svg>`,
  chevron: `<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 7.5 5 5 5-5"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  sparkle: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/></svg>`,
};

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("The application root element is missing.");
}

function readStoredValue<T extends string>(key: string, values: readonly T[], fallback: T): T {
  try {
    const storedValue = window.localStorage.getItem(key);
    return values.find((value) => value === storedValue) ?? fallback;
  } catch {
    return fallback;
  }
}

function storeValue(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

let activeTheme = readStoredValue<ThemeId>("nexora-theme", themeIds, "coral");
let activeLocale = readStoredValue<Locale>("nexora-locale", ["ar", "en"], "ar");

const toolDefinitions: { key: CopyKey; icon: string }[] = [
  { key: "selectTool", icon: icons.select },
  { key: "moveTool", icon: icons.move },
  { key: "rotateTool", icon: icons.rotate },
  { key: "scaleTool", icon: icons.scale },
];

app.innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <a class="brand" href="/" aria-label="Nexora 3D">
        <span class="brand-mark" aria-hidden="true">${icons.cube}</span>
        <span class="brand-wordmark"><strong>NEXORA</strong><span>3D</span></span>
      </a>
      <div class="topbar-center"><span class="stage-badge" data-copy="stage"></span></div>
      <div class="topbar-actions">
        <div class="theme-control">
          <button class="utility-button theme-trigger" id="theme-trigger" type="button" aria-haspopup="menu" aria-expanded="false">
            <span class="theme-trigger-icon">${icons.palette}</span>
            <span id="active-theme-name"></span>
            <span class="chevron-icon">${icons.chevron}</span>
          </button>
          <div class="theme-menu" id="theme-menu" role="menu" hidden>
            ${themeIds
              .map(
                (theme) => `
                  <button class="theme-option" type="button" role="menuitemradio" aria-checked="false" data-theme-option="${theme}">
                    <span class="theme-swatch swatch-${theme}" aria-hidden="true"></span>
                    <span data-theme-name="${theme}"></span>
                    <span class="theme-check" aria-hidden="true">✓</span>
                  </button>`,
              )
              .join("")}
          </div>
        </div>
        <button class="utility-button language-button" id="language-button" type="button">
          <span class="language-glyph" aria-hidden="true">文</span>
          <span id="language-label"></span>
        </button>
      </div>
    </header>

    <div class="editor-layout">
      <nav class="tool-rail" aria-label="">
        <div class="rail-heading" data-copy="tools"></div>
        <div class="tool-list">
          ${toolDefinitions
            .map(
              ({ key, icon }) => `
                <button class="tool-button" type="button" disabled aria-label="">
                  <span class="tool-icon">${icon}</span>
                  <span class="tool-label" data-copy="${key}"></span>
                </button>`,
            )
            .join("")}
        </div>
        <p class="rail-note" data-copy="toolsNote"></p>
      </nav>

      <main class="viewport" aria-label="" data-aria="viewport" tabindex="0">
        <div class="viewport-toolbar">
          <div class="viewport-breadcrumb"><span class="breadcrumb-dot"></span><span data-copy="viewportBadge"></span></div>
          <span class="viewport-scale">100%</span>
        </div>
        <div class="viewport-center">
          <div class="viewport-placeholder">
            <div class="placeholder-cube">${icons.cube}</div>
            <p class="placeholder-overline">NEXORA · STAGE 02</p>
            <h1 data-copy="viewportTitle"></h1>
            <p class="placeholder-description" data-copy="viewportDescription"></p>
          </div>
        </div>
        <div class="orientation-hint"><span class="orientation-icon">↻</span><span data-copy="viewOrientation"></span></div>
      </main>

      <aside class="panels-area" aria-label="">
        <section class="panel-card scene-card" aria-labelledby="scene-heading">
          <div class="panel-heading">
            <span class="panel-heading-icon">${icons.layers}</span>
            <h2 id="scene-heading" data-copy="scenePanel"></h2>
            <button class="panel-action" type="button" disabled aria-label="" data-aria="addObject">${icons.plus}</button>
          </div>
          <div class="panel-content scene-content">
            <div class="empty-state-icon">${icons.cube}</div>
            <p class="panel-empty-title" data-copy="sceneEmpty"></p>
            <p class="panel-empty-hint" data-copy="sceneHint"></p>
          </div>
        </section>

        <section class="panel-card properties-card" aria-labelledby="properties-heading">
          <div class="panel-heading">
            <span class="panel-heading-icon">${icons.sliders}</span>
            <h2 id="properties-heading" data-copy="propertiesPanel"></h2>
            <span class="panel-placeholder-tag">—</span>
          </div>
          <div class="panel-content properties-content">
            <div class="properties-placeholder">
              <span class="properties-sparkle">${icons.sparkle}</span>
              <p class="panel-empty-title" data-copy="propertiesEmpty"></p>
              <p class="panel-empty-hint" data-copy="propertiesHint"></p>
            </div>
          </div>
        </section>
      </aside>
    </div>

    <footer class="statusbar">
      <div class="status-left"><span class="status-indicator"></span><span data-copy="status"></span></div>
      <div class="status-right"><span class="status-separator"></span><span data-copy="footerNote"></span></div>
    </footer>
  </div>
`;

function requireElement<T extends Element>(element: T | null, selector: string): T {
  if (!element) {
    throw new Error(`The interface element ${selector} is missing.`);
  }
  return element;
}

const themeTrigger = requireElement(document.querySelector<HTMLButtonElement>("#theme-trigger"), "#theme-trigger");
const themeMenu = requireElement(document.querySelector<HTMLDivElement>("#theme-menu"), "#theme-menu");
const languageButton = requireElement(document.querySelector<HTMLButtonElement>("#language-button"), "#language-button");
const themeControl = requireElement(document.querySelector<HTMLDivElement>(".theme-control"), ".theme-control");

function setMenuOpen(isOpen: boolean): void {
  themeMenu.hidden = !isOpen;
  themeTrigger.setAttribute("aria-expanded", String(isOpen));
}

function applyTheme(): void {
  document.documentElement.dataset.theme = activeTheme;
  const activeThemeName = document.querySelector<HTMLSpanElement>("#active-theme-name");
  if (activeThemeName) {
    activeThemeName.textContent = themeNames[activeLocale][activeTheme];
  }
  themeMenu.querySelectorAll<HTMLButtonElement>("[data-theme-option]").forEach((option) => {
    const isActive = option.dataset.themeOption === activeTheme;
    option.setAttribute("aria-checked", String(isActive));
  });
  themeTrigger.setAttribute(
    "aria-label",
    `${copy[activeLocale].theme}: ${themeNames[activeLocale][activeTheme]}`,
  );
}

function applyLocale(): void {
  document.documentElement.lang = activeLocale;
  document.documentElement.dir = activeLocale === "ar" ? "rtl" : "ltr";
  document.title = copy[activeLocale].documentTitle;

  document.querySelectorAll<HTMLElement>("[data-copy]").forEach((element) => {
    const key = element.dataset.copy as CopyKey | undefined;
    if (key) {
      element.textContent = copy[activeLocale][key];
    }
  });

  document.querySelectorAll<HTMLElement>("[data-aria]").forEach((element) => {
    const key = element.dataset.aria as CopyKey | undefined;
    if (key) {
      element.setAttribute("aria-label", copy[activeLocale][key]);
    }
  });

  document.querySelectorAll<HTMLButtonElement>(".tool-button").forEach((button, index) => {
    const tool = toolDefinitions[index];
    if (tool) {
      button.setAttribute("aria-label", copy[activeLocale][tool.key]);
    }
  });

  themeMenu.setAttribute("aria-label", copy[activeLocale].chooseTheme);
  themeMenu.querySelectorAll<HTMLElement>("[data-theme-name]").forEach((element) => {
    const theme = element.dataset.themeName as ThemeId | undefined;
    if (theme) {
      element.textContent = themeNames[activeLocale][theme];
    }
  });

  languageButton.setAttribute("aria-label", copy[activeLocale].switchLanguage);
  const languageLabel = document.querySelector<HTMLSpanElement>("#language-label");
  if (languageLabel) {
    languageLabel.textContent = activeLocale === "ar" ? "English" : "العربية";
  }

  const toolRail = document.querySelector<HTMLElement>(".tool-rail");
  if (toolRail) {
    toolRail.setAttribute("aria-label", copy[activeLocale].tools);
  }
  const panelsArea = document.querySelector<HTMLElement>(".panels-area");
  if (panelsArea) {
    panelsArea.setAttribute("aria-label", `${copy[activeLocale].scenePanel} · ${copy[activeLocale].propertiesPanel}`);
  }

  applyTheme();
}

themeTrigger.addEventListener("click", () => {
  setMenuOpen(themeMenu.hasAttribute("hidden"));
});

themeMenu.addEventListener("click", (event: MouseEvent) => {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const option = target.closest<HTMLButtonElement>("[data-theme-option]");
  const selectedTheme = option?.dataset.themeOption;
  if (selectedTheme && themeIds.includes(selectedTheme as ThemeId)) {
    activeTheme = selectedTheme as ThemeId;
    storeValue("nexora-theme", activeTheme);
    applyTheme();
    setMenuOpen(false);
    themeTrigger.focus();
  }
});

languageButton.addEventListener("click", () => {
  activeLocale = activeLocale === "ar" ? "en" : "ar";
  storeValue("nexora-locale", activeLocale);
  applyLocale();
});

document.addEventListener("pointerdown", (event: PointerEvent) => {
  const target = event.target;
  if (target instanceof Node && !themeControl.contains(target)) {
    setMenuOpen(false);
  }
});

document.addEventListener("keydown", (event: KeyboardEvent) => {
  if (event.key === "Escape" && !themeMenu.hidden) {
    setMenuOpen(false);
    themeTrigger.focus();
  }
});

applyLocale();
