import "./styles.css";
import { getViewportMetrics } from "./renderer-metrics";
import { checkGlbFileSize, LEVEL_LIMITS, QUALITY_LEVELS, type QualityLevel } from "./engine/limits";
import { CommandEngine, type OperationResult } from "./engine/engine";
import { hashSceneState } from "./engine/hash";
import { analyzeReferencePixels, type ReferencePixelAnalysis } from "./engine/reference-analysis";
import { captureViewAngles, captureViewsSchema, compareToReferenceSchema, executeCommandsInputSchema, mcpAnalyzeReferenceSchema, mcpCaptureViewsSchema, mcpCompareToReferenceSchema, mcpFillWebSchema, mcpImportGlbSchema, mcpSetReferenceFrameSchema, type CaptureViewsCommand, type CompareToReferenceCommand, type Material, type Transform } from "./engine/schemas";
import { fillWebInWorker } from "./web-fill-client";
import type { WebFillRequest, WebSilhouetteInput } from "./engine/web-fill";
import type { DesignViewportBridge, EditorTool } from "./design-bridge";
import { deleteOfflineCommand, deleteOfflineCommands, deleteStoredAsset, deleteStoredAssets, deleteStoredCloudProject, deleteStoredDesign, deleteStoredReference, enqueueOfflineCommand, readOfflineCommands, readStoredAssets, readStoredCloudProject, readStoredDesign, readStoredReferences, writeStoredAsset, writeStoredCloudProject, writeStoredDesign, writeStoredReference, type StoredCloudProject, type StoredDesign, type StoredGlbAsset, type StoredProjectMetadata, type StoredReferenceImage } from "./design-storage";
import type { GlbPreparationResult } from "./glb-import";
import type { ImportSource } from "./engine/schemas";
import type { CapturedViewsResult, ReferenceComparisonResult } from "./renderer";
import type { ExportAxis, ExportFormat, ExportOptions, ExportUnit } from "./exporters";
import { AiBridgeClient, DEFAULT_BRIDGE_ORIGIN, type BridgeSession, type BridgeStatus, type ConnectionState } from "./ai-bridge-client";
import { CloudProjectClient, type CloudConnectionState, type CloudSnapshot } from "./cloud-project-client";
import type { BrowserRequest } from "./ai-bridge-protocol";

type ThemeId = "coral" | "paper" | "sun" | "night";
type Locale = "ar" | "en";
type InspectorDrawerState = "collapsed" | "half" | "full";
type Route =
  | { kind: "projects" }
  | { kind: "new" }
  | { kind: "docs" }
  | { kind: "design"; id: string }
  | { kind: "not-found" };

const bridgeCopy = {
  ar: {
    bridgeTitle: "ربط الذكاء الاصطناعي",
    bridgeDescription: "تُحفظ تغييرات المشهد على السحابة تلقائيًا، ويظل العارض مفتوحًا للأدوات التي تحتاج الرسم.",
    bridgeAction: "ربط الذكاء الاصطناعي",
    bridgeManage: "إدارة اتصال AI",
    bridgeExpand: "فتح إعدادات الاتصال",
    bridgeCollapse: "إخفاء إعدادات الاتصال",
    bridgeCreate: "إنشاء جلسة آمنة",
    bridgeBusy: "جارٍ الاتصال…",
    bridgeStatusConnected: "تبويب Nexora متصل",
    bridgeStatusConnecting: "جارٍ الاتصال بالمتصفح…",
    bridgeStatusDisconnected: "المتصفح غير متصل",
    bridgeAiActive: "هناك طلب ذكاء اصطناعي جارٍ",
    bridgeAiIdle: "لا توجد طلبات AI الآن",
    bridgeExpires: "تنتهي الجلسة",
    bridgeRenew: "تجديد وتبديل السر الآن",
    bridgeRevoke: "إلغاء الجلسة فورًا",
    bridgeShowLink: "إظهار رابط MCP",
    bridgeHideLink: "إخفاء رابط MCP",
    bridgeShowHeader: "إظهار خيار Bearer الاختياري",
    bridgeHideHeader: "إخفاء خيار Bearer",
    bridgeCopyLink: "نسخ رابط MCP الأساسي",
    bridgeCopyEndpoint: "نسخ عنوان Bearer",
    bridgeCopyHeader: "نسخ ترويسة Bearer",
    bridgeCopied: "تم النسخ",
    bridgeCopyFailed: "تعذر النسخ؛ انسخ النص الظاهر يدويًا.",
    bridgeWarning: "عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام",
    bridgeWarningEnglish: "Treat it like a password, do not share it, revoke it after use.",
    bridgeLinkLabel: "رابط MCP الأساسي — السر داخل المسار",
    bridgeEndpointLabel: "عنوان MCP لخيار Bearer",
    bridgeHeaderLabel: "Authorization header",
    bridgeAutoRenew: "يُبدّل سر الجلسة تلقائيًا عند انتهاء الصلاحية.",
    bridgeAutoRenewing: "جارٍ تبديل سر الجلسة…",
    bridgeAutoRenewed: "انتهت الصلاحية وتم تبديل السر تلقائيًا.",
    bridgeAutoRenewFailed: "تعذر التبديل التلقائي؛ أعد الاتصال بالإنترنت لتجديد الجلسة.",
    bridgeCreateFailed: "تعذر إنشاء الجلسة. حاول مرة أخرى بعد قليل.",
    bridgeRenewFailed: "تعذر تجديد الجلسة. تحقق من الاتصال ثم أعد المحاولة.",
    bridgeRevokeFailed: "تعذر إلغاء الجلسة. تحقق من الاتصال ثم أعد المحاولة.",
    bridgeRevoked: "تم إلغاء الجلسة وإبطال سرها.",
    bridgeStorageWarning: "تعذر حفظ الجلسة في هذا التبويب؛ انسخ إعداد الاتصال قبل إغلاقه.",
    bridgeStatusFailed: "تعذر تحديث حالة الاتصال الآن.",
    bridgeActivity: "نشاط الجلسة",
    bridgeNoActivity: "لا يوجد نشاط بعد.",
    bridgeSucceeded: "نجح",
    bridgeFailed: "فشل",
    bridgeOpenDesign: "افتح تصميمًا أولًا لإنشاء اتصال يعمل على المحرك المحلي.",
    bridgeOpenProject: "افتح التصميم في هذا التبويب واضغط ربط الذكاء الاصطناعي.",
    bridgeHelp: "إرشادات اتصال MCP",
    bridgeClientHint: "رابط MCP الأساسي هو الخيار الافتراضي. خيار Bearer اختياري ويستخدم عنوان الجلسة نفسه.",
    cloudUnlinked: "هذا المشروع محفوظ على هذا الجهاز فقط.",
    cloudSaved: "محفوظ على السحابة",
    cloudSaving: "جارٍ الحفظ على السحابة…",
    cloudOffline: "غير متصل — التعديلات محفوظة محليًا وفي انتظار المزامنة.",
    cloudFailed: "تعذر الحفظ على السحابة؛ احتُفظ بالتعديل محليًا.",
    cloudQueued: "تعديلات غير متصلة بانتظار المزامنة.",
    cloudDelete: "احذف نسخة السحابة",
    cloudDeleteConfirm: "سيُحذف مشهد السحابة وسجل مراجعاته نهائيًا. سيبقى المشروع المحلي. هل تريد المتابعة؟",
    cloudDeleted: "حُذفت نسخة السحابة؛ بقي المشروع المحلي.",
    cloudDeleteFailed: "تعذر حذف نسخة السحابة. تحقق من الاتصال ثم أعد المحاولة.",
    cloudSkipped: "تُخُطّي بعض التعديلات غير المتصلة لأن كائناتها لم تعد موجودة.",
  },
  en: {
    bridgeTitle: "Connect AI",
    bridgeDescription: "Scene changes are saved to the cloud automatically; keep the editor open for tools that need rendering.",
    bridgeAction: "Connect AI",
    bridgeManage: "Manage AI connection",
    bridgeExpand: "Open connection controls",
    bridgeCollapse: "Hide connection controls",
    bridgeCreate: "Create secure session",
    bridgeBusy: "Connecting…",
    bridgeStatusConnected: "Nexora tab connected",
    bridgeStatusConnecting: "Connecting to browser…",
    bridgeStatusDisconnected: "Browser disconnected",
    bridgeAiActive: "An AI request is active",
    bridgeAiIdle: "No active AI requests",
    bridgeExpires: "Session expires",
    bridgeRenew: "Renew and rotate secret now",
    bridgeRevoke: "Revoke session now",
    bridgeShowLink: "Show MCP URL",
    bridgeHideLink: "Hide MCP URL",
    bridgeShowHeader: "Show optional Bearer option",
    bridgeHideHeader: "Hide Bearer option",
    bridgeCopyLink: "Copy primary MCP URL",
    bridgeCopyEndpoint: "Copy Bearer endpoint",
    bridgeCopyHeader: "Copy Bearer header",
    bridgeCopied: "Copied",
    bridgeCopyFailed: "Could not copy; copy the visible text manually.",
    bridgeWarning: "Treat it like a password, do not share it, revoke it after use.",
    bridgeWarningEnglish: "Treat it like a password, do not share it, revoke it after use.",
    bridgeLinkLabel: "Primary MCP URL — secret in the path",
    bridgeEndpointLabel: "MCP endpoint for Bearer option",
    bridgeHeaderLabel: "Authorization header",
    bridgeAutoRenew: "The session secret rotates automatically when it expires.",
    bridgeAutoRenewing: "Rotating the session secret…",
    bridgeAutoRenewed: "The session expired and its secret was rotated automatically.",
    bridgeAutoRenewFailed: "Automatic rotation failed; reconnect to the internet to renew the session.",
    bridgeCreateFailed: "Could not create the session. Try again shortly.",
    bridgeRenewFailed: "Could not renew the session. Check the connection and retry.",
    bridgeRevokeFailed: "Could not revoke the session. Check the connection and retry.",
    bridgeRevoked: "The session was revoked and its secret invalidated.",
    bridgeStorageWarning: "This tab could not save the session; copy the connector settings before closing it.",
    bridgeStatusFailed: "Could not refresh connection status right now.",
    bridgeActivity: "Session activity",
    bridgeNoActivity: "No activity yet.",
    bridgeSucceeded: "Succeeded",
    bridgeFailed: "Failed",
    bridgeOpenDesign: "Open a design first to connect the local engine.",
    bridgeOpenProject: "Open the design in this tab and connect AI.",
    bridgeHelp: "MCP connection guide",
    bridgeClientHint: "The MCP URL is the default. Bearer is optional and uses the same session.",
    cloudUnlinked: "This project is stored on this device only.",
    cloudSaved: "Saved to cloud",
    cloudSaving: "Saving to cloud…",
    cloudOffline: "Offline — edits are stored locally and waiting to sync.",
    cloudFailed: "Cloud save failed; the edit is retained locally.",
    cloudQueued: "Offline edits are waiting to sync.",
    cloudDelete: "Delete cloud copy",
    cloudDeleteConfirm: "This permanently deletes the cloud scene and revision history. The local project remains. Continue?",
    cloudDeleted: "Cloud copy deleted; the local project remains.",
    cloudDeleteFailed: "Could not delete the cloud copy. Check the connection and retry.",
    cloudSkipped: "Some offline edits were skipped because their objects no longer exist.",
  },
} as const;

type BridgeCopyKey = keyof typeof bridgeCopy.ar;

interface Project {
  id: string;
  name: string;
  level: QualityLevel;
  createdAt: string;
  updatedAt: string;
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface DeviceAssessment {
  cores: number | null;
  memory: number | null;
  webgl2: boolean;
  maxTextureSize: number | null;
  suggestedLevel: QualityLevel;
}

const themeIds: ThemeId[] = ["coral", "paper", "sun", "night"];
const qualityLevels: readonly QualityLevel[] = QUALITY_LEVELS;
const projectStorageKey = "nexora-projects";
const converterUrlStorageKey = "nexora-converter-url";
const converterApiKeyStorageKey = "nexora-converter-api-key";
const aiBridgeSessionStorageKey = "nexora-ai-bridge-session-v1";
const themeNames: Record<Locale, Record<ThemeId, string>> = {
  ar: { coral: "مرجان", paper: "ورق مزاج", sun: "شمس", night: "ليل" },
  en: { coral: "Coral", paper: "Paper", sun: "Sun", night: "Night" },
};
const qualityNames: Record<Locale, Record<QualityLevel, string>> = {
  ar: { weak: "ضعيف", medium: "متوسط", strong: "قوي" },
  en: { weak: "Low", medium: "Medium", strong: "High" },
};
const qualityLimits = LEVEL_LIMITS;

const copy = {
  ar: {
    documentTitle: "Nexora 3D — مساحة التصميم",
    brandLabel: "العودة إلى مشاريعي",
    projects: "مشاريعي",
    projectsIntro: "مساحة عملك ومشاريع التصميم المحفوظة على هذا الجهاز.",
    newProject: "إنشاء مشروع",
    newProjectShort: "مشروع جديد",
    emptyTitle: "لسه مفيش مشاريع",
    emptyDescription: "ابدأ مشروعك الأول، وهيظهر هنا على هذا الجهاز.",
    localStorageNote: "الحفظ مؤقت ومحلي في هذا المتصفح.",
    projectName: "اسم المشروع",
    projectNamePlaceholder: "مثال: مجسم تجريبي",
    projectNameRequired: "اكتب اسمًا للمشروع قبل الإنشاء.",
    projectNameTooLong: "اسم المشروع يجب ألا يتجاوز 60 حرفًا.",
    projectNameLengthHint: "من حرف واحد إلى 60 حرفًا.",
    quality: "مستوى الجودة",
    weak: "ضعيف",
    medium: "متوسط",
    strong: "قوي",
    weakDescription: "مناسب للأجهزة الأقل قدرة.",
    mediumDescription: "توازن بين التفاصيل والأداء.",
    strongDescription: "تفاصيل أعلى للأجهزة القوية.",
    objectLimit: "مثلث لكل مجسم",
    sceneLimit: "مثلث للمشهد كله",
    imageLimit: "أقصى مقاس للصورة",
    recommended: "مقترح",
    recommendedLevel: "المستوى المقترح",
    recommendationNote: "الاقتراح إرشادي فقط؛ تقدر تختار أي مستوى.",
    deviceSignals: "إشارات الجهاز المتاحة",
    cpuCores: "أنوية المعالج المنطقية",
    memory: "ذاكرة الجهاز المقدّرة",
    webgl2: "WebGL 2",
    available: "متاح",
    unavailable: "غير متاح",
    maxTexture: "أقصى حجم نسيج WebGL",
    unknown: "غير معروف",
    createNow: "إنشاء وفتح التصميم",
    backToProjects: "العودة إلى مشاريعي",
    openProject: "فتح المشروع",
    deleteProject: "حذف المشروع",
    deleteQuestion: "هل تريد حذف هذا المشروع من هذا الجهاز؟ لا يمكن التراجع عن الحذف.",
    confirmDelete: "نعم، احذف",
    cancelDelete: "إلغاء",
    lastEdited: "آخر تعديل",
    updatedAtUnknown: "وقت التعديل غير معروف",
    settings: "الإعدادات",
    closeSettings: "إغلاق الإعدادات",
    fullscreen: "ملء الشاشة",
    exitFullscreen: "إنهاء ملء الشاشة",
    fullscreenBrowserNote: "يستخدم الزر واجهة ملء الشاشة في المتصفح عند توفرها.",
    fullscreenUnsupported: "واجهة ملء الشاشة غير متاحة في هذا المتصفح.",
    fullscreenFailed: "تعذر تغيير وضع ملء الشاشة.",
    reinstallFullscreenNotice: "لتطبيق تغيير ملء الشاشة على التطبيق المثبّت، احذفه ثم ثبّته من جديد.",
    moreTools: "المزيد",
    openMoreTools: "فتح قائمة الإجراءات الإضافية",
    cycleInspectorState: "تغيير حالة لوحة المشهد والخصائص",
    openReferencePanel: "فتح قسم الصورة المرجعية",
    theme: "الثيم",
    language: "اللغة",
    arabic: "العربية",
    english: "English",
    debugVersion: "الإصدار 0.1.0",
    buildLabel: "البناء",
    debugTitle: "تشخيص عرض الهاتف",
    debugCopy: "نسخ التقرير",
    debugCopied: "تم نسخ التقرير",
    debugCopyFailed: "تعذر النسخ؛ حدد النص يدويًا",
    debugClose: "إغلاق التشخيص",
    debugNoOverflow: "لا توجد عناصر متجاوزة.",
    levelDetails: "حدود المستوى (للقراءة فقط)",
    chooseLevelFirst: "تظهر حدود المشروع هنا بعد اختياره أو إنشائه.",
    objectTriangles: "حد المثلثات لكل مجسم",
    sceneTriangles: "حد مثلثات المشهد",
    maxImageSize: "أقصى مقاس للصور",
    licenseLinks: "الترخيص ومعلومات المشروع",
    installSection: "تثبيت التطبيق",
    installButton: "تثبيت Nexora 3D",
    installReady: "المتصفح جاهز لبدء التثبيت.",
    installAlreadyAdded: "التطبيق مثبت بالفعل على هذا الجهاز.",
    installIosInstructions: "على iPhone أو iPad: افتح الموقع في Safari، اضغط مشاركة ثم إضافة إلى الشاشة الرئيسية، وفعّل «فتح كتطبيق ويب» قبل الإضافة.",
    installFallbackInstructions: "زر التثبيت المباشر غير متاح هنا. افتح قائمة المتصفح وابحث عن «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».",
    updateAvailable: "يتوفر تحديث جديد للتطبيق.",
    applyUpdate: "تحديث الآن",
    license: "الترخيص AGPL-3.0",
    contributing: "دليل المساهمة",
    design: "التصميم",
    triangleCounter: "المثلثات في المشهد",
    performance: "أداء العارض",
    fps: "إطارات/ث",
    drawCalls: "نداءات الرسم",
    renderTime: "زمن الرسم",
    resolution: "دقة الرسم",
    commandDocsLink: "توثيق الأوامر",
    commandDocsTitle: "توثيق محرك الأوامر",
    commandDocsIntro: "مخططات JSON Schema والأمثلة مولدة مباشرةً من مخططات التحقق المستخدمة في المحرك.",
    commandDocsLoading: "جارٍ تحميل مخططات الأوامر…",
    commandDocsLoadFailed: "تعذر تحميل مخططات الأوامر.",
    commandSchema: "مخطط JSON Schema",
    commandExample: "مثال JSON",
    environmentTitle: "بيئة التنفيذ",
    environmentDescription: "تعيد الدالة المستوى والحدود والعدادات والأوامر المتاحة ووضع التشغيل المحلي أو الضيف أو MCP.",
    viewportLaterTitle: "مساحة التصميم جاهزة",
    viewportLaterDescription: "العارض ثلاثي الأبعاد غير متاح على هذا الجهاز.",
    viewportLabel: "عارض التصميم ثلاثي الأبعاد باستخدام WebGL 2",
    emptyScene: "المشهد فارغ حاليًا",
    currentLevel: "مستوى المشروع",
    noProjectFound: "المشروع غير موجود على هذا الجهاز",
    projectMissingDescription: "قد يكون المشروع حُذف أو أُنشئ في متصفح مختلف.",
    notFound: "الصفحة غير موجودة",
    projectCountOne: "مشروع واحد",
    projectCountMany: "مشاريع",
    savedOnDevice: "محفوظ على هذا الجهاز",
    close: "إغلاق",
    sceneTab: "المشهد",
    propertiesTab: "الخصائص",
    objects: "المجسمات",
    objectName: "اسم المجسم",
    hideObject: "إخفاء المجسم",
    showObject: "إظهار المجسم",
    deleteObject: "حذف المجسم",
    noSelection: "اختر مجسمًا من الشجرة أو مساحة العرض.",
    transform: "التحويل",
    position: "الموضع",
    rotation: "الدوران (درجة)",
    scale: "المقياس",
    material: "الخامة",
    color: "اللون",
    metalness: "المعدنية",
    roughness: "الخشونة",
    sceneUsage: "مثلثات المشهد",
    commandConsole: "وحدة الأوامر",
    openCommandConsole: "فتح وحدة الأوامر",
    closeCommandConsole: "إغلاق وحدة الأوامر",
    runCommand: "تنفيذ JSON",
    commandJsonLabel: "أمر JSON أو batch",
    activityLog: "سجل النشاط",
    activityEmpty: "لا توجد أوامر منفذة بعد.",
    actorUser: "المستخدم",
    actorConsole: "وحدة الأوامر",
    commandSucceeded: "تم تنفيذ الأمر.",
    undo: "تراجع",
    redo: "إعادة",
    undoUnavailable: "لا يوجد إجراء للتراجع عنه.",
    invalidJson: "تعذر قراءة JSON",
    exportGlb: "تصدير GLB",
    exportComplete: "تم تصدير ملف GLB.",
    exportFailed: "تعذر تصدير GLB.",
    exportTitle: "تصدير المجسم",
    exportFormat: "الصيغة",
    exportName: "اسم الملف",
    exportAxes: "المحور الرأسي",
    exportYUp: "Y-up",
    exportZUp: "Z-up",
    exportUnit: "الوحدة",
    exportMetres: "متر",
    exportCentimetres: "سنتيمتر",
    exportMillimetres: "مليمتر",
    exportMaterials: "تضمين الخامات",
    exportStart: "بدء التصدير",
    exportWorking: "جارٍ التصدير…",
    exportRetry: "إعادة المحاولة",
    exportClose: "إغلاق التصدير",
    exportLocalSuccess: "اكتمل التصدير المحلي.",
    exportRemoteSuccess: "اكتمل تحويل FBX وتنزيله.",
    exportNameInvalid: "استخدم اسمًا بلا مسارات أو رموز خاصة.",
    exportNetworkError: "انقطع الاتصال بخدمة التحويل. تحقق من الشبكة ثم أعد المحاولة.",
    exportServiceError: "تعذر إكمال التحويل. أعد المحاولة.",
    exportBusy: "الخدمة مشغولة الآن. أعد المحاولة بعد قليل.",
    exportTooLarge: "يتجاوز ملف GLB حد خدمة التحويل البالغ 25 ميغابايت.",
    exportUnauthorized: "رفضت خدمة التحويل الطلب؛ راجع إعدادات الخدمة.",
    converterService: "خدمة تحويل FBX",
    converterServiceUrl: "رابط خدمة التحويل",
    converterApiKey: "مفتاح API (اختياري)",
    converterServiceHint: "يُحفظ الرابط والمفتاح على هذا الجهاز فقط. اترك الرابط فارغًا لتعطيل FBX؛ المفتاح مطلوب فقط إذا كانت الخدمة مهيأة به.",
    converterServiceSave: "حفظ الإعدادات",
    converterServiceSaved: "تم حفظ إعدادات الخدمة على هذا الجهاز.",
    converterServiceInvalid: "أدخل رابط خدمة صحيحًا يبدأ بـ https:// أو http://.",
    converterUnavailable: "غير متاح حاليًا",
    selectTool: "تحديد",
    moveTool: "تحريك",
    rotateTool: "تدوير",
    scaleTool: "تحجيم",
    importGlb: "استيراد GLB",
    referenceAction: "المرجع",
    referenceControls: "مقارنة بالصورة المرجعية",
    referenceRole: "دور الصورة",
    referenceLimit: "يمكن حفظ أربع صور مرجعية كحد أقصى لكل مشروع.",
    captureOverlayReference: "إظهار صورة المرجع فوق اللقطة",
    captureGrid: "إظهار شبكة إحداثيات مرقّمة كل 10%",
    referenceOpacity: "شفافية المرجع",
    addReference: "إضافة صورة مرجعية",
    replaceReference: "استبدال الصورة",
    removeReference: "حذف الصورة",
    hideReference: "إخفاء المرجع",
    showReference: "إظهار المرجع",
    referenceSaved: "تم حفظ الصورة المرجعية في هذا المشروع.",
    referenceWorking: "جارٍ تجهيز الصورة المرجعية…",
    referenceRemoved: "تم حذف الصورة المرجعية.",
    referenceInvalid: "اختر صورة PNG أو JPEG أو WebP.",
    referenceFailed: "تعذر حفظ الصورة المرجعية محليًا.",
    referenceCompareButton: "قياس التطابق",
    referenceComparePending: "جارٍ تحليل تطابق الشكل…",
    referenceCompareComplete: "اكتمل قياس التطابق.",
    referenceCompareFailed: "تعذر تحليل التطابق.",
    referenceCompareNoImage: "أضف صورة مرجعية قبل المقارنة.",
    referenceCompareAngle: "زاوية العرض",
    referenceCompareBest: "ابحث عن أفضل زاوية من الست",
    referenceCompareTolerance: "حد لون الخلفية (RGB 0–128)",
    referenceCompareScore: "درجة تطابق الشكل (IoU)",
    referenceCompareBestAngle: "الزاوية الأنسب",
    referenceCompareRatios: "نسبة العرض إلى الارتفاع — المرجع / المجسم",
    referenceCompareAspectSimilarity: "تقارب النسب",
    referenceCompareAlpha: "استُخدمت قناة الشفافية لاستخراج الشكل.",
    referenceCompareEdge: "فُصلت الخلفية من لون الحواف ضمن الحد المحدد.",
    referenceCompareAlt: "صورة فروق المقارنة: الأحمر ناقص، والأزرق زائد.",
    referenceCompareViews: "درجات الزوايا",
    referenceCompareMissing: "ناقص في المجسم",
    referenceCompareExtra: "زائد في المجسم",
    capturePending: "جارٍ التقاط الزوايا…",
    captureComplete: "اكتمل التقاط الزوايا.",
    captureFailed: "تعذر التقاط الصور.",
    captureResults: "نتائج اللقطات",
    captureContactSheet: "لوحة جميع الزوايا",
    captureViewsLabel: "زوايا الالتقاط",
    captureTarget: "الهدف",
    captureScene: "المشهد كله",
    captureSelected: "المجسم المحدد",
    captureSize: "حجم الصورة بالبكسل",
    captureFormat: "تنسيق الصورة",
    capturePng: "PNG",
    captureJpeg: "JPEG",
    captureNow: "التقاط الزوايا",
    captureTargetMissing: "اختر مجسمًا أولًا أو التقط المشهد كله.",
    captureSelectedUnavailable: "اختر مجسمًا من شجرة المشهد قبل التقاطه.",
    cameraData: "بيانات الكاميرا",
    downloadCaptureJson: "تنزيل النتائج بصيغة JSON",
    downloadCapture: "تنزيل الصورة",
    clearCapture: "مسح النتائج",
    captureFront: "أمامي",
    captureBack: "خلفي",
    captureLeft: "يسار",
    captureRight: "يمين",
    captureTop: "علوي",
    captureThreeQuarter: "ثلاثة أرباع",
    importGlbTitle: "استيراد مجسم GLB",
    chooseGlbFile: "اختيار ملف GLB",
    dropGlbFile: "أو اسحب ملف GLB وأفلته هنا",
    remoteGlbUrl: "رابط GLB",
    loadRemoteGlb: "تحميل الرابط",
    maxDimension: "أكبر بُعد بالمتر",
    optimization: "التحسين المحلي",
    optimizeAuto: "تلقائي",
    optimizeOff: "إيقاف",
    analyzeGlb: "تحليل ومعاينة",
    confirmImport: "تأكيد الاستيراد",
    cancel: "إلغاء",
    glbAnalysis: "تحليل النموذج",
    originalTriangles: "المثلثات قبل التحسين",
    optimizedTriangles: "المثلثات بعد التحسين",
    originalMeshes: "عدد المجسمات",
    originalFileSize: "حجم الملف الأصلي",
    optimizedFileSize: "حجم النسخة المحسنة",
    textureDetails: "الصور والخامات",
    missingMaterials: "بدائيات بلا خامة",
    perMeshTriangles: "المثلثات لكل شبكة",
    optimizationNotes: "ملاحظات التحسين",
    importReady: "المعاينة جاهزة. لن يُضاف النموذج إلا بعد التأكيد.",
    importWorking: "جارٍ تحليل GLB محليًا…",
    importSucceeded: "تم استيراد النموذج وحفظ أصله على هذا الجهاز.",
    importSourceRequired: "اختر ملف GLB أو أدخل رابطًا أولًا.",
    invalidGlbType: "اختر ملفًا بامتداد GLB.",
    glbImportFailed: "تعذر استيراد GLB",
    glbDropHint: "أفلت ملف GLB هنا",
    noRenderer: "العارض غير جاهز بعد؛ انتظر لحظة ثم أعد المحاولة.",
    localSaveFailed: "تعذر حفظ المشهد محليًا؛ تحقق من مساحة المتصفح.",
  },
  en: {
    documentTitle: "Nexora 3D — Design workspace",
    brandLabel: "Back to my projects",
    projects: "My projects",
    projectsIntro: "Your workspace and design projects saved on this device.",
    newProject: "Create a project",
    newProjectShort: "New project",
    emptyTitle: "No projects yet",
    emptyDescription: "Start your first project and it will appear here on this device.",
    localStorageNote: "Temporary storage is local to this browser.",
    projectName: "Project name",
    projectNamePlaceholder: "For example: Test model",
    projectNameRequired: "Enter a project name before creating it.",
    projectNameTooLong: "Project name must be 60 characters or fewer.",
    projectNameLengthHint: "Enter 1 to 60 characters.",
    quality: "Quality level",
    weak: "Low",
    medium: "Medium",
    strong: "High",
    weakDescription: "For devices with less available power.",
    mediumDescription: "A balance between detail and performance.",
    strongDescription: "More detail for capable devices.",
    objectLimit: "triangles per object",
    sceneLimit: "triangles per scene",
    imageLimit: "maximum image size",
    recommended: "Suggested",
    recommendedLevel: "Suggested level",
    recommendationNote: "This is guidance only; you can choose any level.",
    deviceSignals: "Available device signals",
    cpuCores: "Logical CPU cores",
    memory: "Estimated device memory",
    webgl2: "WebGL 2",
    available: "Available",
    unavailable: "Unavailable",
    maxTexture: "WebGL max texture size",
    unknown: "Unknown",
    createNow: "Create and open design",
    backToProjects: "Back to my projects",
    openProject: "Open project",
    deleteProject: "Delete project",
    deleteQuestion: "Delete this project from this device? This cannot be undone.",
    confirmDelete: "Yes, delete",
    cancelDelete: "Cancel",
    lastEdited: "Last edited",
    updatedAtUnknown: "Edit time unavailable",
    settings: "Settings",
    closeSettings: "Close settings",
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
    fullscreenBrowserNote: "This button uses the browser Fullscreen API when available.",
    fullscreenUnsupported: "Fullscreen is not available in this browser.",
    fullscreenFailed: "Could not change fullscreen mode.",
    reinstallFullscreenNotice: "To apply fullscreen changes to the installed app, remove it and install it again.",
    moreTools: "More",
    openMoreTools: "Open additional actions",
    cycleInspectorState: "Change scene and properties panel state",
    openReferencePanel: "Open reference image section",
    theme: "Theme",
    language: "Language",
    arabic: "العربية",
    english: "English",
    debugVersion: "Version 0.1.0",
    buildLabel: "Build",
    debugTitle: "Mobile viewport diagnostics",
    debugCopy: "Copy report",
    debugCopied: "Report copied",
    debugCopyFailed: "Could not copy; select the text manually",
    debugClose: "Close diagnostics",
    debugNoOverflow: "No overflowing elements found.",
    levelDetails: "Level limits (read-only)",
    chooseLevelFirst: "Project limits appear here after you select or create a project.",
    objectTriangles: "Triangle limit per object",
    sceneTriangles: "Scene triangle limit",
    maxImageSize: "Maximum image size",
    licenseLinks: "License and project information",
    installSection: "Install app",
    installButton: "Install Nexora 3D",
    installReady: "This browser is ready to start the installation.",
    installAlreadyAdded: "The app is already installed on this device.",
    installIosInstructions: "On iPhone or iPad: open this site in Safari, tap Share, then Add to Home Screen, and turn on Open as Web App before adding.",
    installFallbackInstructions: "Direct installation is unavailable here. Open your browser menu and look for Install app or Add to Home Screen.",
    updateAvailable: "A new app update is available.",
    applyUpdate: "Update now",
    license: "AGPL-3.0 license",
    contributing: "Contribution guide",
    design: "Design",
    triangleCounter: "Scene triangles",
    performance: "Viewer performance",
    fps: "FPS",
    drawCalls: "Draw calls",
    renderTime: "Render time",
    resolution: "Render resolution",
    commandDocsLink: "Command docs",
    commandDocsTitle: "Command engine documentation",
    commandDocsIntro: "JSON Schemas and examples are generated directly from the validation schemas used by the engine.",
    commandDocsLoading: "Loading command schemas…",
    commandDocsLoadFailed: "Command schemas could not be loaded.",
    commandSchema: "JSON Schema",
    commandExample: "JSON example",
    environmentTitle: "Execution environment",
    environmentDescription: "Returns the level, limits, counters, available commands, and local, guest, or MCP mode.",
    viewportLaterTitle: "Design space is ready",
    viewportLaterDescription: "The 3D viewer is unavailable on this device.",
    viewportLabel: "3D design viewer using WebGL 2",
    emptyScene: "The scene is currently empty",
    currentLevel: "Project level",
    noProjectFound: "Project not found on this device",
    projectMissingDescription: "It may have been deleted or created in a different browser.",
    notFound: "Page not found",
    projectCountOne: "1 project",
    projectCountMany: "projects",
    savedOnDevice: "Saved on this device",
    close: "Close",
    sceneTab: "Scene",
    propertiesTab: "Properties",
    objects: "Objects",
    objectName: "Object name",
    hideObject: "Hide object",
    showObject: "Show object",
    deleteObject: "Delete object",
    noSelection: "Select an object from the tree or viewport.",
    transform: "Transform",
    position: "Position",
    rotation: "Rotation (degrees)",
    scale: "Scale",
    material: "Material",
    color: "Color",
    metalness: "Metalness",
    roughness: "Roughness",
    sceneUsage: "Scene triangles",
    commandConsole: "Command console",
    openCommandConsole: "Open command console",
    closeCommandConsole: "Close command console",
    runCommand: "Run JSON",
    commandJsonLabel: "JSON command or batch",
    activityLog: "Activity log",
    activityEmpty: "No commands have run yet.",
    actorUser: "User",
    actorConsole: "Command console",
    commandSucceeded: "Command completed.",
    undo: "Undo",
    redo: "Redo",
    undoUnavailable: "There is no action to undo.",
    invalidJson: "Could not parse JSON",
    exportGlb: "Export GLB",
    exportComplete: "GLB file exported.",
    exportFailed: "Could not export GLB.",
    exportTitle: "Export model",
    exportFormat: "Format",
    exportName: "File name",
    exportAxes: "Up axis",
    exportYUp: "Y-up",
    exportZUp: "Z-up",
    exportUnit: "Unit",
    exportMetres: "Metres",
    exportCentimetres: "Centimetres",
    exportMillimetres: "Millimetres",
    exportMaterials: "Include materials",
    exportStart: "Start export",
    exportWorking: "Exporting…",
    exportRetry: "Retry",
    exportClose: "Close export",
    exportLocalSuccess: "Local export completed.",
    exportRemoteSuccess: "FBX conversion completed and downloaded.",
    exportNameInvalid: "Use a file name without paths or special characters.",
    exportNetworkError: "Connection to the converter was interrupted. Check the network and retry.",
    exportServiceError: "The conversion could not be completed. Retry.",
    exportBusy: "The service is busy. Retry shortly.",
    exportTooLarge: "The GLB exceeds the converter's 25 MB upload limit.",
    exportUnauthorized: "The converter rejected the request; check its configuration.",
    converterService: "FBX conversion service",
    converterServiceUrl: "Converter service URL",
    converterApiKey: "API key (optional)",
    converterServiceHint: "URL and key are saved on this device only. Leave the URL blank to disable FBX; a key is needed only when the service is configured to require one.",
    converterServiceSave: "Save settings",
    converterServiceSaved: "Service settings saved on this device.",
    converterServiceInvalid: "Enter a valid service URL beginning with https:// or http://.",
    converterUnavailable: "Not available currently",
    selectTool: "Select",
    moveTool: "Move",
    rotateTool: "Rotate",
    scaleTool: "Scale",
    importGlb: "Import GLB",
    referenceAction: "Reference",
    referenceControls: "Compare with reference",
    referenceRole: "Reference image role",
    referenceLimit: "A project can store up to four reference images.",
    captureOverlayReference: "Overlay the reference image on captures",
    captureGrid: "Show a coordinate grid numbered every 10%",
    referenceOpacity: "Reference opacity",
    addReference: "Add reference image",
    replaceReference: "Replace image",
    removeReference: "Remove image",
    hideReference: "Hide reference",
    showReference: "Show reference",
    referenceSaved: "The reference image is saved with this project.",
    referenceWorking: "Preparing the reference image…",
    referenceRemoved: "The reference image was removed.",
    referenceInvalid: "Choose a PNG, JPEG, or WebP image.",
    referenceFailed: "Could not save the reference image locally.",
    referenceCompareButton: "Measure similarity",
    referenceComparePending: "Comparing silhouettes…",
    referenceCompareComplete: "Silhouette comparison completed.",
    referenceCompareFailed: "Could not compare the silhouettes.",
    referenceCompareNoImage: "Add a reference image before comparing.",
    referenceCompareAngle: "View angle",
    referenceCompareBest: "Search for the best of all six views",
    referenceCompareTolerance: "Background color tolerance (RGB 0–128)",
    referenceCompareScore: "Silhouette similarity (IoU)",
    referenceCompareBestAngle: "Best view",
    referenceCompareRatios: "Aspect ratios — reference / model",
    referenceCompareAspectSimilarity: "Aspect-ratio similarity",
    referenceCompareAlpha: "The image alpha channel was used to extract the silhouette.",
    referenceCompareEdge: "The background was separated using edge color and the selected tolerance.",
    referenceCompareAlt: "Difference image: red is missing; blue is extra.",
    referenceCompareViews: "View scores",
    referenceCompareMissing: "Missing from model",
    referenceCompareExtra: "Extra in model",
    capturePending: "Capturing views…",
    captureComplete: "View capture completed.",
    captureFailed: "Could not capture the views.",
    captureResults: "Captured views",
    captureContactSheet: "All-view contact sheet",
    captureViewsLabel: "Capture angles",
    captureTarget: "Target",
    captureScene: "Whole scene",
    captureSelected: "Selected object",
    captureSize: "Image dimensions in pixels",
    captureFormat: "Image format",
    capturePng: "PNG",
    captureJpeg: "JPEG",
    captureNow: "Capture views",
    captureTargetMissing: "Choose an object first or capture the whole scene.",
    captureSelectedUnavailable: "Select an object in the scene tree before capturing it.",
    cameraData: "Camera data",
    downloadCaptureJson: "Download results as JSON",
    downloadCapture: "Download image",
    clearCapture: "Clear results",
    captureFront: "Front",
    captureBack: "Back",
    captureLeft: "Left",
    captureRight: "Right",
    captureTop: "Top",
    captureThreeQuarter: "Three-quarter",
    importGlbTitle: "Import a GLB model",
    chooseGlbFile: "Choose a GLB file",
    dropGlbFile: "or drag and drop a GLB file here",
    remoteGlbUrl: "GLB URL",
    loadRemoteGlb: "Load URL",
    maxDimension: "Largest dimension (metres)",
    optimization: "Local optimization",
    optimizeAuto: "Automatic",
    optimizeOff: "Off",
    analyzeGlb: "Analyze and preview",
    confirmImport: "Confirm import",
    cancel: "Cancel",
    glbAnalysis: "Model analysis",
    originalTriangles: "Triangles before optimization",
    optimizedTriangles: "Triangles after optimization",
    originalMeshes: "Mesh count",
    originalFileSize: "Original file size",
    optimizedFileSize: "Optimized file size",
    textureDetails: "Images and materials",
    missingMaterials: "Primitives without a material",
    perMeshTriangles: "Triangles per mesh",
    optimizationNotes: "Optimization notes",
    importReady: "Preview is ready. The model is added only after confirmation.",
    importWorking: "Analyzing GLB locally…",
    importSucceeded: "Model imported and its original saved on this device.",
    importSourceRequired: "Choose a GLB file or enter a URL first.",
    invalidGlbType: "Choose a file with the .glb extension.",
    glbImportFailed: "Could not import GLB",
    glbDropHint: "Drop a GLB file here",
    noRenderer: "The viewer is not ready yet; wait a moment and try again.",
    localSaveFailed: "Could not save the scene locally; check browser storage space.",
  },
} as const;
type CopyKey = keyof (typeof copy)["en"];

const icons = {
  cube: `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="m32 6 22 12.5v27L32 58 10 45.5v-27L32 6Z"/><path d="M10.5 18.8 32 31l21.5-12.2M32 31v26"/><path d="m21 12.2 22 12.6v12.6"/></svg>`,
  facet: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 21 20H3L12 3Z"/><path d="M12 3v17m0-17 9 17m-18 0 9-10"/></svg>`,
  polyhedron: `<svg viewBox="0 0 100 100" fill="none" aria-hidden="true"><path d="m50 8 34 20v42L50 90 16 70V28L50 8Z"/><path d="m50 8 22 36 12-16M50 8 28 44 16 28m34-20v41m34 21L50 49 16 70m34-21v41"/><circle cx="50" cy="49" r="3"/></svg>`,
  toolSelect: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 3 13 10-6 1.2L9 20 5 3Z"/></svg>`,
  toolMove: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v18M3 12h18m-9-9-3 3m3-3 3 3m6 6-3-3m3 3-3 3m-6 6 3-3m-3 3-3-3m-6-6 3 3m-3-3 3-3"/></svg>`,
  toolRotate: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14-5L4 8m0-5v5h5m-5 5a8 8 0 0 0 14 5l2-2m0 5v-5h-5"/></svg>`,
  toolScale: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9V4h5M4 4l6 6m10 5v5h-5m5 0-6-6M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 8.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Z"/><path d="m19.4 13.5 1.1.8-1.1 2-1.3-.5a7.8 7.8 0 0 1-1.4.8l-.2 1.4h-2.3l-.3-1.4a7.8 7.8 0 0 1-1.6 0l-.7 1.2-2-1.1.5-1.3a7.8 7.8 0 0 1-.8-1.4l-1.4-.2v-2.3l1.4-.3a7.8 7.8 0 0 1 0-1.6l-1.2-.7 1.1-2 1.3.5a7.8 7.8 0 0 1 1.4-.8l.2-1.4h2.3l.3 1.4a7.8 7.8 0 0 1 1.6 0l.7-1.2 2 1.1-.5 1.3a7.8 7.8 0 0 1 .8 1.4l1.4.2v2.3l-1.4.3a7.8 7.8 0 0 1 0 1.6Z"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5m0 0 6-6m-6 6 6 6"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`,
  palette: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.1a2 2 0 0 0 1.5-3.3 1.8 1.8 0 0 1 1.4-3h1.1A4.9 4.9 0 0 0 22 9.8C22 6 17.5 3 12 3Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="9.5" cy="7.5" r="1"/><circle cx="14" cy="7" r="1"/></svg>`,
  globe: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>`,
};

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("The application root is missing.");
}
let viewportModule: typeof import("./renderer") | null = null;
let viewportModulePromise: Promise<typeof import("./renderer")> | null = null;

function loadViewportModule(): Promise<typeof import("./renderer")> {
  if (viewportModule) return Promise.resolve(viewportModule);
  if (!viewportModulePromise) {
    viewportModulePromise = import("./renderer").then((module) => {
      viewportModule = module;
      return module;
    });
  }
  return viewportModulePromise;
}

function mountCurrentDesignViewport(): void {
  void loadViewportModule().then((module) => {
    const route = getRoute();
    if (route.kind !== "design" || !getProject(route.id)) {
      module.disposeDesignViewport();
      aiBridgeViewportReady = false;
      syncAiBridgeConnectionForRoute(route);
      return;
    }
    const project = getProject(route.id);
    if (!project) return;
    ensureDesignSession(project);
    const host = app?.querySelector<HTMLElement>(".viewport-host");
    if (host) {
      module.mountDesignViewport(host, designBridge());
      aiBridgeViewportReady = true;
      syncAiBridgeConnectionForRoute(route);
    }
  }).catch(() => {
    const status = app?.querySelector<HTMLElement>(".viewport-status");
    if (status) {
      status.textContent = document.documentElement.lang === "en"
        ? "The 3D viewer could not be loaded."
        : "تعذر تحميل العارض ثلاثي الأبعاد.";
      status.hidden = false;
    }
  });
}

function disposeLoadedDesignViewport(): void {
  aiBridgeViewportReady = false;
  syncAiBridgeConnectionForRoute();
  if (viewportModule) {
    viewportModule.disposeDesignViewport();
  } else if (viewportModulePromise) {
    void viewportModulePromise.then((module) => module.disposeDesignViewport()).catch(() => undefined);
  }
}

let commandDocumentationModule: typeof import("./engine/documentation") | null = null;
let commandDocumentationPromise: Promise<typeof import("./engine/documentation")> | null = null;

function loadCommandDocumentation(): Promise<typeof import("./engine/documentation")> {
  if (commandDocumentationModule) return Promise.resolve(commandDocumentationModule);
  if (!commandDocumentationPromise) {
    commandDocumentationPromise = import("./engine/documentation").then((module) => {
      commandDocumentationModule = module;
      return module;
    });
  }
  return commandDocumentationPromise;
}

function mountCommandDocumentation(): void {
  void loadCommandDocumentation().then((module) => {
    if (getRoute().kind !== "docs") return;
    const list = app?.querySelector<HTMLElement>("#command-docs-list");
    if (!list) return;
    const schemaLabel = t("commandSchema");
    const exampleLabel = t("commandExample");
    list.innerHTML = module.getCommandDocumentation().map((definition) => `
      <article class="command-doc-card" data-command-doc="${escapeHtml(definition.name)}">
        <header><h2>${escapeHtml(definition.name)}</h2><p>${escapeHtml(definition.description[activeLocale])}</p></header>
        <details><summary>${schemaLabel}</summary><pre class="command-doc-code">${escapeHtml(JSON.stringify(definition.schema, null, 2))}</pre></details>
        <details><summary>${exampleLabel}</summary><pre class="command-doc-code">${escapeHtml(JSON.stringify(definition.example, null, 2))}</pre></details>
      </article>`).join("");
    const environmentDocs = module.getEnvironmentFunctionDocumentation();
    const signature = app?.querySelector<HTMLElement>("[data-environment-signature]");
    const modes = app?.querySelector<HTMLElement>("[data-environment-modes]");
    if (signature) signature.textContent = environmentDocs.signature;
    if (modes) modes.textContent = environmentDocs.modes.join(" · ");
    const loading = app?.querySelector<HTMLElement>("#command-docs-loading");
    if (loading) loading.hidden = true;
  }).catch(() => {
    const loading = app?.querySelector<HTMLElement>("#command-docs-loading");
    const error = app?.querySelector<HTMLElement>("#command-docs-error");
    if (loading) loading.hidden = true;
    if (error) error.hidden = false;
  });
}
window.history.scrollRestoration = "manual";

function readStoredValue<T extends string>(key: string, values: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return values.find((item) => item === value) ?? fallback;
  } catch {
    return fallback;
  }
}

function storeValue(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function readAiBridgeSession(): BridgeSession | null {
  try {
    const raw = window.sessionStorage.getItem(aiBridgeSessionStorageKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const session = value as Partial<BridgeSession>;
    if (!session.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(session.id)
      || typeof session.secret !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(session.secret)
      || typeof session.manageToken !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(session.manageToken)
      || typeof session.expiresAt !== "number" || !Number.isFinite(session.expiresAt)
      || typeof session.ttlHours !== "number" || !Number.isFinite(session.ttlHours)) return null;
    return { id: session.id, secret: session.secret, manageToken: session.manageToken, expiresAt: session.expiresAt, ttlHours: session.ttlHours };
  } catch {
    return null;
  }
}

function persistAiBridgeSession(session: BridgeSession | null): boolean {
  try {
    if (session) window.sessionStorage.setItem(aiBridgeSessionStorageKey, JSON.stringify({ id: session.id, secret: session.secret, manageToken: session.manageToken, expiresAt: session.expiresAt, ttlHours: session.ttlHours }));
    else window.sessionStorage.removeItem(aiBridgeSessionStorageKey);
    return true;
  } catch {
    return false;
  }
}

function readProjects(): Project[] {
  try {
    const raw = window.localStorage.getItem(projectStorageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Project => {
      if (!item || typeof item !== "object") return false;
      const project = item as Partial<Project>;
      return (
        typeof project.id === "string" &&
        typeof project.name === "string" &&
        project.name.trim().length > 0 &&
        qualityLevels.includes(project.level as QualityLevel) &&
        typeof project.createdAt === "string" &&
        typeof project.updatedAt === "string"
      );
    });
  } catch {
    return [];
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const replacements: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return replacements[character] ?? character;
  });
}

function t(key: CopyKey): string {
  return copy[activeLocale][key];
}

function bridgeT(key: BridgeCopyKey): string {
  return bridgeCopy[activeLocale][key];
}

let activeTheme = readStoredValue<ThemeId>("nexora-theme", themeIds, "coral");
let activeLocale = readStoredValue<Locale>("nexora-locale", ["ar", "en"], "ar");
const aiBridgeClient = new AiBridgeClient();
const cloudProjectClient = new CloudProjectClient();
let aiBridgeSession = readAiBridgeSession();
let activeCloudProject: StoredCloudProject | null = null;
let cloudSyncState: "unlinked" | "saved" | "saving" | "offline" | "failed" = "unlinked";
let cloudConnectionState: CloudConnectionState = "disconnected";
let cloudRevision = 0;
let cloudSavedAt = 0;
let cloudQueueCount = 0;
let cloudSkipNotice = false;
let aiBridgeConnectionState: ConnectionState = "disconnected";
let aiBridgeStatus: BridgeStatus = { browserConnected: false, aiActive: false, activity: [] };
let aiBridgeConnectionSessionId: string | null = null;
let aiBridgeViewportReady = false;
let aiBridgeExpanded = false;
let aiBridgeBusy = false;
let aiBridgeRevealLink = false;
let aiBridgeRevealBearer = false;
let aiBridgeNotice: BridgeCopyKey | null = null;
let aiBridgeRequestCount = 0;
let aiWebFillProgress: { phase: string; progress: number } | null = null;
let aiBridgeAutoRenewing = false;
let aiBridgeRenewTimer: number | null = null;
let aiBridgeStatusTimer: number | null = null;
let editorCommandTail: Promise<unknown> = Promise.resolve();

function enqueueEditorCommand<T>(operation: () => T | Promise<T>): Promise<T> {
  const result = editorCommandTail.then(operation, operation);
  editorCommandTail = result.then(() => undefined, () => undefined);
  return result;
}

try {
  window.localStorage.removeItem("nexora-zoom-mode");
} catch {
  // Local storage may be unavailable.
}
let projects = readProjects();
let settingsOpen = false;
let converterServiceUrl = (() => {
  try {
    return window.localStorage.getItem(converterUrlStorageKey) ?? "";
  } catch {
    return "";
  }
})();
let converterApiKey = (() => {
  try {
    return window.localStorage.getItem(converterApiKeyStorageKey) ?? "";
  } catch {
    return "";
  }
})();
let converterSettingsStatus = "";
let exportDialogOpen = false;
let exportPending = false;
let exportStatus = "";
let exportIsError = false;
let exportFormat: ExportFormat | "fbx" = "glb";
let exportName = "nexora-scene";
let exportAxes: ExportAxis = "Y-up";
let exportUnit: ExportUnit = "m";
let exportIncludeMaterials = true;
let exportJobId: string | null = null;
let moreToolsOpen = false;
let referencePanelOpen = false;
let inspectorDrawerState: InspectorDrawerState = "half";
let fullscreenError = "";
let versionTapCount = 0;
let debugPanelOpen = new URLSearchParams(window.location.search).get("debug") === "1";
let debugCopyStatus: "copied" | "failed" | null = null;
let settingsScrollY: number | null = null;
let pendingDeleteId: string | null = null;
let draftProjectName = "";
let projectNameCompositionActive = false;
let renderAfterComposition = false;
let projectNameError: "required" | "tooLong" | null = null;
let draftProjectLevel: QualityLevel;
let storageWarning = false;
let activeInspectorTab: "scene" | "properties" = "scene";
let activeDesignId: string | null = null;
let activeEngine: CommandEngine | null = null;
let selectedObjectId: string | null = null;
let selectedWebNode: { webId: string; nodeId: string } | null = null;
let hiddenObjectIds = new Set<string>();
let activeTool: EditorTool = "select";
let activityLog: Array<{ id: number; command: string; actor: "user" | "console" | "ai"; success: boolean }> = [];
let activitySequence = 0;
let commandConsoleOpen = false;
let commandConsoleDraft = '{"command":"add_primitive","primitive":"cube","name":"Cube"}';
let commandConsoleFeedback = "";
let persistenceWarning = false;
let designLoadInProgress: string | null = null;
let storedGlbAssets: StoredGlbAsset[] = [];
let storedReferenceImage: StoredReferenceImage | null = null;
let storedReferenceImages: StoredReferenceImage[] = [];
let selectedReferenceView: (typeof captureViewAngles)[number] = "front";
let referenceObjectUrl: string | null = null;
const referenceObjectUrls = new Map<(typeof captureViewAngles)[number], string>();
let referenceOpen = false;
let referenceOpacity = 0.5;
let referenceStatus = "";
let referenceComparisonResult: ReferenceComparisonResult | null = null;
let referenceComparisonPending = false;
let referenceComparisonError = "";
let referenceComparisonRequestId = 0;
let referenceCompareAngle: (typeof captureViewAngles)[number] = "front";
let referenceSearchBestView = false;
let referenceBackgroundTolerance = 24;
let captureResult: CapturedViewsResult | null = null;
let capturePending = false;
let captureError = "";
let captureWidth = 512;
let captureHeight = 512;
let captureFormat: "png" | "jpeg" = "png";
let captureContactSheet = false;
let captureOverlayReference = false;
let captureGrid = false;
let captureTarget: "scene" | "selected" = "scene";
let selectedCaptureViews = new Set<string>(captureViewAngles);
let glbImportDialogOpen = false;
let selectedGlbFile: File | null = null;
let glbUrlDraft = "";
let glbImportStatus = "";
let glbImportError = "";
let glbImportPending = false;
let glbOptimizeMode: "auto" | "off" = "auto";
let glbMaxDimensionMeters = 2;
let preparedGlb: GlbPreparationResult | null = null;
let preparedGlbSource: ImportSource | null = null;
let preparedGlbName = "";
let deferredInstallPrompt: InstallPromptEvent | null = null;
let pwaRegistration: ServiceWorkerRegistration | null = null;
let updateAvailable = false;
let reloadAfterWorkerActivation = false;
let hadServiceWorkerController = false;

function isAppInstalled(): boolean {
  return window.matchMedia("(display-mode: fullscreen)").matches
    || window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function installInstructions(): string {
  const userAgent = navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/i.test(userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return isIos ? t("installIosInstructions") : t("installFallbackInstructions");
}

function canUseFullscreen(): boolean {
  return document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === "function";
}

async function toggleFullscreen(): Promise<void> {
  fullscreenError = "";
  if (!canUseFullscreen()) {
    fullscreenError = t("fullscreenUnsupported");
    if (settingsOpen) render();
    return;
  }
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    fullscreenError = t("fullscreenFailed");
    if (settingsOpen) {
      render();
      focusAfterRender('[data-action="toggle-fullscreen"]');
    }
  }
}

function renderFullscreenSection(): string {
  const available = canUseFullscreen();
  const active = Boolean(document.fullscreenElement);
  return `<section class="settings-section fullscreen-section" aria-labelledby="fullscreen-heading"><h3 id="fullscreen-heading">${t("fullscreen")}</h3><button class="button-secondary fullscreen-button" type="button" data-action="toggle-fullscreen" aria-pressed="${active}" ${available ? "" : "disabled"}>${active ? t("exitFullscreen") : t("fullscreen")}</button><p class="install-instructions">${available ? t("fullscreenBrowserNote") : t("fullscreenUnsupported")}</p><p class="install-instructions">${t("reinstallFullscreenNotice")}</p><p class="fullscreen-status" role="status" aria-live="polite">${escapeHtml(fullscreenError)}</p></section>`;
}

document.addEventListener("fullscreenchange", () => {
  if (settingsOpen) {
    render();
    focusAfterRender('[data-action="toggle-fullscreen"]');
  }
});

function renderInstallSection(): string {
  let content: string;
  if (isAppInstalled()) {
    content = `<p class="install-instructions" role="status">${t("installAlreadyAdded")}</p>`;
  } else if (deferredInstallPrompt) {
    content = `<button class="button-primary install-app-button" type="button" data-action="install-app">${t("installButton")}</button><p class="install-instructions">${t("installReady")}</p>`;
  } else {
    content = `<p class="install-instructions" role="note">${installInstructions()}</p>`;
  }
  return `<section class="settings-section install-section" aria-labelledby="install-heading"><h3 id="install-heading">${t("installSection")}</h3>${content}</section>`;
}

function renderConverterServiceSection(): string {
  return `<section class="settings-section" aria-labelledby="converter-heading"><h3 id="converter-heading">${t("converterService")}</h3><label class="field-label" for="converter-service-url">${t("converterServiceUrl")}</label><input class="text-input converter-url-input" id="converter-service-url" type="url" inputmode="url" dir="ltr" autocomplete="url" placeholder="https://converter.example" value="${escapeHtml(converterServiceUrl)}" /><label class="field-label" for="converter-api-key">${t("converterApiKey")}</label><input class="text-input converter-url-input" id="converter-api-key" type="password" dir="ltr" autocomplete="off" value="${escapeHtml(converterApiKey)}" /><p class="settings-note">${t("converterServiceHint")}</p><button class="button-secondary converter-save-button" type="button" data-action="save-converter-url">${t("converterServiceSave")}</button><p class="converter-settings-status" role="status" aria-live="polite">${escapeHtml(converterSettingsStatus)}</p></section>`;
}

function renderUpdateBanner(): string {
  if (!updateAvailable) return "";
  return `<div class="update-banner" role="status" aria-live="polite"><p>${t("updateAvailable")}</p><button class="button-primary" type="button" data-action="apply-update">${t("applyUpdate")}</button></div>`;
}

async function promptToInstall(): Promise<void> {
  const promptEvent = deferredInstallPrompt;
  if (!promptEvent) return;
  deferredInstallPrompt = null;
  await promptEvent.prompt();
  await promptEvent.userChoice;
  if (settingsOpen) render();
}

function applyAvailableUpdate(): void {
  const waitingWorker = pwaRegistration?.waiting;
  if (!waitingWorker) {
    window.location.reload();
    return;
  }
  reloadAfterWorkerActivation = true;
  waitingWorker.postMessage({ type: "SKIP_WAITING" });
}

function initializePwa(): void {
  window.addEventListener("beforeinstallprompt", (event: Event) => {
    event.preventDefault();
    deferredInstallPrompt = event as InstallPromptEvent;
    if (settingsOpen) render();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (settingsOpen) render();
  });

  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

  hadServiceWorkerController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadServiceWorkerController) {
      hadServiceWorkerController = true;
      return;
    }
    if (reloadAfterWorkerActivation) {
      window.location.reload();
      return;
    }
    updateAvailable = true;
    render();
  });

  void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((registration) => {
    pwaRegistration = registration;
    if (registration.waiting && hadServiceWorkerController) {
      updateAvailable = true;
      render();
    }
    registration.addEventListener("updatefound", () => {
      const installingWorker = registration.installing;
      if (!installingWorker) return;
      installingWorker.addEventListener("statechange", () => {
        if (installingWorker.state === "installed" && hadServiceWorkerController) {
          updateAvailable = true;
          render();
        }
      });
    });
    const checkForUpdates = () => {
      void registration.update().catch(() => undefined);
    };
    window.addEventListener("focus", checkForUpdates, { passive: true });
    window.addEventListener("online", checkForUpdates, { passive: true });
  }).catch(() => undefined);
}

function setSettingsOpen(open: boolean): void {
  if (settingsOpen === open) return;
  settingsOpen = open;
  if (!open) {
    versionTapCount = 0;
    aiBridgeRevealLink = false;
    aiBridgeRevealBearer = false;
  }

  if (open) {
    settingsScrollY = window.scrollY;
    document.documentElement.classList.add("settings-scroll-locked");
    document.body.classList.add("settings-scroll-locked");
    document.body.style.position = "fixed";
    document.body.style.insetBlockStart = `-${settingsScrollY}px`;
    document.body.style.inlineSize = "100%";
    document.body.style.overflow = "hidden";
    return;
  }

  const scrollY = settingsScrollY;
  settingsScrollY = null;
  document.documentElement.classList.remove("settings-scroll-locked");
  document.body.classList.remove("settings-scroll-locked");
  document.body.style.removeProperty("position");
  document.body.style.removeProperty("inset-block-start");
  document.body.style.removeProperty("inline-size");
  document.body.style.removeProperty("overflow");
  if (scrollY !== null) {
    const previousScrollBehavior = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = "auto";
    window.scrollTo(0, scrollY);
    document.documentElement.style.scrollBehavior = previousScrollBehavior;
  }
}

function assessDevice(): DeviceAssessment {
  const cores = Number.isFinite(navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : null;
  const navigatorWithMemory = navigator as Navigator & { deviceMemory?: number };
  const memory = Number.isFinite(navigatorWithMemory.deviceMemory) ? navigatorWithMemory.deviceMemory ?? null : null;
  let webgl2 = false;
  let maxTextureSize: number | null = null;
  const canvas = document.createElement("canvas");
  try {
    const gl2 = canvas.getContext("webgl2");
    const gl = gl2 ?? canvas.getContext("webgl");
    webgl2 = gl2 !== null;
    if (gl) {
      maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    webgl2 = false;
    maxTextureSize = null;
  }

  let suggestedLevel: QualityLevel = "weak";
  if (cores !== null && memory !== null && maxTextureSize !== null && webgl2 && cores >= 8 && memory >= 8 && maxTextureSize >= 16_384) {
    suggestedLevel = "strong";
  } else if (cores !== null && memory !== null && maxTextureSize !== null && webgl2 && cores >= 6 && memory >= 4 && maxTextureSize >= 8_192) {
    suggestedLevel = "medium";
  }

  return { cores, memory, webgl2, maxTextureSize, suggestedLevel };
}

const deviceAssessment = assessDevice();
draftProjectLevel = deviceAssessment.suggestedLevel;

function getRoute(): Route {
  const hash = window.location.hash.replace(/^#/, "");
  if (!hash || hash === "/" || hash === "/projects") return { kind: "projects" };
  if (hash === "/new") return { kind: "new" };
  if (hash === "/docs") return { kind: "docs" };
  const designMatch = hash.match(/^\/design\/([^/]+)$/);
  if (designMatch?.[1]) {
    try {
      return { kind: "design", id: decodeURIComponent(designMatch[1]) };
    } catch {
      return { kind: "not-found" };
    }
  }
  return { kind: "not-found" };
}

function saveProjects(): void {
  storageWarning = !storeValue(projectStorageKey, JSON.stringify(projects));
}

function levelName(level: QualityLevel): string {
  return qualityNames[activeLocale][level];
}

function numberFormat(value: number): string {
  return new Intl.NumberFormat(activeLocale === "ar" ? "ar-EG" : "en-US", { maximumFractionDigits: 0, numberingSystem: "latn" }).format(value);
}

function formatDate(dateValue: string): string {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return t("updatedAtUnknown");
  return new Intl.DateTimeFormat(activeLocale === "ar" ? "ar-EG" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    numberingSystem: "latn",
  }).format(date);
}

function createProjectAccessToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function cloudStatusText(projectId: string | undefined): string {
  if (!projectId || activeCloudProject?.projectId !== projectId) return bridgeT("cloudUnlinked");
  if (cloudSyncState === "saving") return bridgeT("cloudSaving");
  if (cloudSyncState === "offline") return bridgeT("cloudOffline");
  if (cloudSyncState === "failed") return bridgeT("cloudFailed");
  if (cloudSkipNotice) return bridgeT("cloudSkipped");
  if (cloudQueueCount > 0) return bridgeT("cloudQueued");
  const time = cloudSavedAt > 0 ? new Intl.DateTimeFormat(activeLocale === "ar" ? "ar-EG" : "en-US", { hour: "2-digit", minute: "2-digit", numberingSystem: "latn" }).format(new Date(cloudSavedAt)) : "—";
  const revision = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(cloudRevision);
  return `${bridgeT("cloudSaved")} · r${revision} · ${time}`;
}

function updateCloudStatusDom(): void {
  const element = document.querySelector<HTMLElement>("[data-cloud-status]");
  if (!element) return;
  const route = getRoute();
  element.textContent = cloudStatusText(route.kind === "design" ? route.id : undefined);
  element.dataset.state = cloudSyncState;
}

function createCloudLink(projectId: string, accessToken: string, revision = 0, savedAt = Date.now()): StoredCloudProject {
  return { projectId, accessToken, revision, savedAt, lastSyncedAt: Date.now() };
}

function getProject(id: string): Project | undefined {
  return projects.find((project) => project.id === id);
}

function designBridge(): DesignViewportBridge {
  const scene = activeEngine?.getScene();
  return {
    objects: scene?.objects ?? [],
    webs: scene?.webs ?? [],
    assets: new Map(storedGlbAssets.map((asset) => [asset.assetId, asset.optimized])),
    referenceImages: storedReferenceImages.map((reference) => ({ ...reference, view: reference.view ?? "front" })),
    referenceFrames: scene?.referenceFrames ?? [],
    referenceVisible: referenceOpen,
    referenceOpacity,
    selectedId: selectedObjectId,
    selectedWebId: selectedWebNode?.webId ?? null,
    selectedWebNodeId: selectedWebNode?.nodeId ?? null,
    hiddenIds: hiddenObjectIds,
    tool: activeTool,
    onSelect: (id) => {
      selectedObjectId = id;
      selectedWebNode = null;
      if (id) activeInspectorTab = "properties";
      render();
    },
    onSelectWebNode: (webId, nodeId) => {
      selectedObjectId = null;
      selectedWebNode = webId && nodeId ? { webId, nodeId } : null;
      render();
    },
    onTransformCommit: (id, transform) => {
      runEditorCommand({ command: "set_transform", id, transform }, "user");
    },
  };
}

function revokeReferenceObjectUrl(): void {
  for (const url of referenceObjectUrls.values()) URL.revokeObjectURL(url);
  referenceObjectUrls.clear();
  referenceObjectUrl = null;
}

function selectReferenceView(view: (typeof captureViewAngles)[number]): void {
  selectedReferenceView = view;
  storedReferenceImage = storedReferenceImages.find((reference) => (reference.view ?? "front") === view) ?? null;
  referenceObjectUrl = referenceObjectUrls.get(view) ?? null;
}

let cloudQueueDraining = false;

function withGeneratedCommandIds(input: unknown, result: OperationResult): unknown {
  if (!result.ok || !input || typeof input !== "object" || Array.isArray(input)) return input;
  const record = input as Record<string, unknown>;
  const commands = record.command === "batch" && Array.isArray(record.commands)
    ? record.commands
    : Array.isArray(record.commands) ? record.commands : [record];
  const normalized = commands.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
    const command = raw as Record<string, unknown>;
    const generatedId = result.steps[index]?.objectId;
    if (!generatedId) return command;
    if (command.command === "add_primitive" && command.id === undefined) return { ...command, id: generatedId };
    if (command.command === "duplicate" && command.new_id === undefined) return { ...command, new_id: generatedId };
    return command;
  });
  if (record.command === "batch") return { ...record, commands: normalized };
  if (Array.isArray(record.commands)) return { ...record, commands: normalized };
  return normalized[0];
}

async function saveCloudLinkSnapshot(snapshot: CloudSnapshot): Promise<void> {
  if (!activeCloudProject || activeCloudProject.projectId !== snapshot.projectId) return;
  cloudRevision = snapshot.revision;
  cloudSavedAt = snapshot.savedAt;
  activeCloudProject = { ...activeCloudProject, revision: snapshot.revision, savedAt: snapshot.savedAt, lastSyncedAt: Date.now() };
  await writeStoredCloudProject(activeCloudProject);
}

async function applyCloudSnapshot(snapshot: CloudSnapshot, projectId: string): Promise<void> {
  if (activeDesignId !== projectId || !activeEngine || activeCloudProject?.projectId !== snapshot.projectId || designLoadInProgress === projectId) return;
  const queued = await readOfflineCommands(projectId).catch(() => []);
  cloudQueueCount = queued.length;
  if (queued.length > 0) {
    cloudSyncState = cloudConnectionState === "connected" ? "saving" : "offline";
    updateCloudStatusDom();
    return;
  }
  if (snapshot.revision < cloudRevision) return;
  const currentHash = hashSceneState(activeEngine.getScene());
  await saveCloudLinkSnapshot(snapshot);
  if (currentHash !== snapshot.hash) {
    activeEngine = CommandEngine.fromState(snapshot.scene);
    const existing = new Set(snapshot.scene.objects.map((object) => object.id));
    hiddenObjectIds = new Set([...hiddenObjectIds].filter((id) => existing.has(id)));
    if (selectedObjectId && !existing.has(selectedObjectId)) selectedObjectId = null;
    persistActiveDesign();
    render();
  }
  cloudSyncState = "saved";
  cloudSkipNotice = false;
  updateCloudStatusDom();
}

async function flushCloudQueue(projectId: string): Promise<void> {
  const link = activeCloudProject;
  if (cloudQueueDraining || !link || link.projectId !== projectId || cloudConnectionState !== "connected" || !navigator.onLine) return;
  cloudQueueDraining = true;
  cloudSyncState = "saving";
  updateCloudStatusDom();
  try {
    let queue = await readOfflineCommands(projectId);
    cloudQueueCount = queue.length;
    for (const command of queue) {
      try {
        const result = command.action === "execute"
          ? await cloudProjectClient.execute(link, command.input, command.baseRevision, command.id)
          : await cloudProjectClient.history(link, command.action, command.id);
        if ((result as { skippedCommands?: unknown[] }).skippedCommands?.length) cloudSkipNotice = true;
        await deleteOfflineCommand(command.id);
        queue = queue.filter((item) => item.id !== command.id);
        cloudQueueCount = queue.length;
      } catch (error) {
        const status = (error as { status?: number }).status;
        const code = (error as { code?: string }).code;
        if (status === 409 && code === "REBASE_SKIPPED") {
          await deleteOfflineCommand(command.id);
          queue = queue.filter((item) => item.id !== command.id);
          cloudQueueCount = queue.length;
          cloudSkipNotice = true;
          continue;
        }
        if (status === 400 || status === 409 || status === 413) {
          cloudSyncState = "failed";
          return;
        }
        cloudSyncState = "offline";
        return;
      }
    }
    if (queue.length === 0) {
      const snapshot = await cloudProjectClient.load(link);
      await saveCloudLinkSnapshot(snapshot);
      if (activeDesignId === projectId && designLoadInProgress !== projectId) {
        activeEngine = CommandEngine.fromState(snapshot.scene);
        const existing = new Set(snapshot.scene.objects.map((object) => object.id));
        hiddenObjectIds = new Set([...hiddenObjectIds].filter((id) => existing.has(id)));
        if (selectedObjectId && !existing.has(selectedObjectId)) selectedObjectId = null;
        persistActiveDesign();
      }
      cloudSyncState = "saved";
    } else cloudSyncState = "offline";
  } catch {
    cloudSyncState = "offline";
  } finally {
    cloudQueueDraining = false;
    updateCloudStatusDom();
    const route = getRoute();
    if (route.kind === "design" && route.id === projectId) render();
  }
}

async function syncCloudCommand(projectId: string, input: unknown, result: OperationResult, idempotencyKey?: string): Promise<void> {
  const link = activeCloudProject;
  if (!link || link.projectId !== projectId || !result.ok) return;
  const commandId = idempotencyKey ?? crypto.randomUUID();
  const queued = { id: commandId, projectId, baseRevision: cloudRevision, action: "execute" as const, input: withGeneratedCommandIds(input, result), createdAt: Date.now() };
  try { await enqueueOfflineCommand(queued); }
  catch { cloudSyncState = "failed"; updateCloudStatusDom(); return; }
  cloudQueueCount += 1;
  if (!navigator.onLine || cloudConnectionState !== "connected") {
    cloudSyncState = "offline";
    updateCloudStatusDom();
    return;
  }
  await flushCloudQueue(projectId);
}

function connectCloudProject(link: StoredCloudProject, projectId: string): void {
  cloudProjectClient.connect(link, (snapshot) => { void applyCloudSnapshot(snapshot, projectId); }, (state) => {
    cloudConnectionState = state;
    if (state === "connected") void flushCloudQueue(projectId);
    else if (!navigator.onLine) cloudSyncState = "offline";
    updateCloudStatusDom();
  });
}

function ensureDesignSession(project: Project): void {
  if (activeDesignId === project.id && activeEngine) return;
  cloudProjectClient.disconnect();
  activeCloudProject = null;
  cloudSyncState = "unlinked";
  cloudConnectionState = "disconnected";
  cloudRevision = 0;
  cloudSavedAt = 0;
  cloudQueueCount = 0;
  cloudSkipNotice = false;
  revokeReferenceObjectUrl();
  referenceComparisonRequestId += 1;
  activeDesignId = project.id;
  activeEngine = new CommandEngine(project.level);
  storedGlbAssets = [];
  storedReferenceImage = null;
  storedReferenceImages = [];
  selectedReferenceView = "front";
  referenceOpen = false;
  referencePanelOpen = false;
  moreToolsOpen = false;
  inspectorDrawerState = "half";
  referenceOpacity = 0.5;
  referenceStatus = "";
  referenceComparisonResult = null;
  referenceComparisonPending = false;
  referenceComparisonError = "";
  referenceCompareAngle = "front";
  referenceSearchBestView = false;
  referenceBackgroundTolerance = 24;
  captureResult = null;
  capturePending = false;
  captureError = "";
  selectedObjectId = null;
  hiddenObjectIds = new Set();
  activeTool = "select";
  activityLog = [];
  commandConsoleFeedback = "";
  persistenceWarning = false;
  designLoadInProgress = project.id;

  void Promise.all([readStoredDesign(project.id), readStoredAssets(project.id), readStoredReferences(project.id), readStoredCloudProject(project.id).catch(() => null)]).then(async ([stored, assets, references, cloudLink]) => {
    const route = getRoute();
    if (activeDesignId !== project.id || route.kind !== "design" || route.id !== project.id) return;
    storedGlbAssets = assets;
    storedReferenceImages = references;
    for (const reference of references) {
      const view = reference.view ?? "front";
      referenceObjectUrls.set(view, URL.createObjectURL(reference.blob));
    }
    if (references.length > 0) {
      selectReferenceView(references.some((reference) => (reference.view ?? "front") === "front") ? "front" : (references[0]!.view ?? "front"));
      referenceOpen = true;
      referencePanelOpen = true;
    }
    if (stored) {
      try {
        if (stored.schemaVersion !== 1 || stored.id !== project.id || stored.scene.level !== project.level) {
          throw new TypeError("The saved project metadata does not match this project.");
        }
        activeEngine = CommandEngine.fromState(stored.scene);
        hiddenObjectIds = new Set(stored.hiddenIds.filter((id) => activeEngine?.getScene().objects.some((object) => object.id === id)));
      } catch {
        activeEngine = new CommandEngine(project.level);
        hiddenObjectIds = new Set();
        persistenceWarning = true;
      }
    }
    let cloudLoaded = false;
    if (cloudLink) {
      activeCloudProject = cloudLink;
      cloudRevision = cloudLink.revision;
      cloudSavedAt = cloudLink.savedAt;
      cloudSyncState = "saving";
      try {
        const snapshot = await cloudProjectClient.load(cloudLink);
        const loadedRoute = getRoute();
        if (activeDesignId !== project.id || loadedRoute.kind !== "design" || loadedRoute.id !== project.id) return;
        activeEngine = CommandEngine.fromState(snapshot.scene);
        await saveCloudLinkSnapshot(snapshot);
        const offline = await readOfflineCommands(project.id);
        cloudQueueCount = offline.length;
        for (const queued of offline) {
          const replay = queued.action === "execute"
            ? activeEngine.execute(queued.input)
            : queued.action === "undo" ? activeEngine.undo() : activeEngine.redo();
          if (!replay.ok) cloudSkipNotice = true;
        }
        cloudSyncState = offline.length > 0 ? "offline" : "saved";
        cloudLoaded = true;
      } catch {
        cloudSyncState = "offline";
        cloudQueueCount = (await readOfflineCommands(project.id).catch(() => [])).length;
      }
    }
    designLoadInProgress = null;
    if (!stored || persistenceWarning || cloudLoaded) persistActiveDesign();
    render();
    updateCloudStatusDom();
    if (cloudLink) connectCloudProject(activeCloudProject ?? cloudLink, project.id);
  }).catch(() => {
    const route = getRoute();
    if (activeDesignId !== project.id || route.kind !== "design" || route.id !== project.id) return;
    designLoadInProgress = null;
    persistenceWarning = true;
    render();
  });
}

function persistActiveDesign(): void {
  const id = activeDesignId;
  const engine = activeEngine;
  const project = id ? getProject(id) : undefined;
  if (!id || !engine || !project || designLoadInProgress === id) return;
  const updatedProject: Project = { ...project, updatedAt: new Date().toISOString() };
  projects = projects.map((item) => item.id === id ? updatedProject : item);
  saveProjects();
  const record: StoredDesign = {
    id,
    schemaVersion: 1,
    project: updatedProject as StoredProjectMetadata,
    scene: engine.getScene(),
    hiddenIds: [...hiddenObjectIds],
    savedAt: new Date().toISOString(),
  };
  void writeStoredDesign(record).then(() => {
    if (activeDesignId === id && persistenceWarning) {
      persistenceWarning = false;
      render();
    }
  }).catch(() => {
    if (activeDesignId === id) {
      persistenceWarning = true;
      render();
    }
  });
}

async function decodeReferencePixels(reference: StoredReferenceImage): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(reference.blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Could not read the reference image pixels.");
    context.drawImage(bitmap, 0, 0);
    return { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

async function makeReferenceGridImage(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 512 / bitmap.width, 512 / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the reference grid image.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const stepX = canvas.width / 10;
    const stepY = canvas.height / 10;
    context.save();
    context.lineWidth = Math.max(1, canvas.width / 400);
    context.strokeStyle = "rgba(255,255,255,0.82)";
    context.fillStyle = "rgba(0,0,0,0.78)";
    context.font = `bold ${Math.max(9, Math.round(canvas.width / 32))}px sans-serif`;
    for (let index = 0; index <= 10; index += 1) {
      const x = index * stepX;
      const y = index * stepY;
      context.beginPath(); context.moveTo(x, 0); context.lineTo(x, canvas.height); context.stroke();
      context.beginPath(); context.moveTo(0, y); context.lineTo(canvas.width, y); context.stroke();
      const label = `${index * 10}%`;
      context.fillText(label, Math.min(x + 3, Math.max(0, canvas.width - context.measureText(label).width)), Math.min(canvas.height - 3, Math.max(10, y + 12)));
    }
    context.restore();
    return canvas.toDataURL("image/jpeg", 0.78);
  } finally {
    bitmap.close();
  }
}

function referenceAnalysisSummary(view: string, analysis: ReferencePixelAnalysis): string {
  return `${view}: ${analysis.foregroundMode} silhouette, ${analysis.boundingBox.width}×${analysis.boundingBox.height}px (${analysis.aspectRatio.toFixed(3)}), ${analysis.foregroundPixels} foreground pixels, ${analysis.contour.length} contour points, ${analysis.palette.length} dominant colors.`;
}

async function saveReferenceImage(file: File | undefined, view: (typeof captureViewAngles)[number] = selectedReferenceView): Promise<void> {
  if (!file) return;
  const projectId = activeDesignId;
  const project = projectId ? getProject(projectId) : undefined;
  if (!projectId || !project) return;
  const replacing = storedReferenceImages.some((reference) => (reference.view ?? "front") === view);
  if (!replacing && storedReferenceImages.length >= 4) {
    referenceStatus = t("referenceLimit");
    render();
    return;
  }
  referenceComparisonRequestId += 1;
  referenceComparisonResult = null;
  referenceComparisonPending = false;
  referenceComparisonError = "";
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type.toLowerCase())) {
    referenceStatus = t("referenceInvalid");
    render();
    return;
  }

  referenceStatus = t("referenceWorking");
  render();
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const maxDimension = qualityLimits[project.level].imageSize;
    const scale = Math.min(1, maxDimension / bitmap.width, maxDimension / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    let blob: Blob = file;
    if (scale < 1) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the reference image.");
      context.drawImage(bitmap, 0, 0, width, height);
      blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not encode the reference image.")), file.type, file.type === "image/png" ? undefined : 0.92);
      });
    }
    bitmap.close();
    bitmap = null;
    const savedAt = new Date().toISOString();
    const record: StoredReferenceImage = { projectId, view, fileName: file.name, width, height, blob, savedAt };
    await writeStoredReference(record);
    if (activeDesignId !== projectId) return;
    const oldUrl = referenceObjectUrls.get(view);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    referenceObjectUrls.set(view, URL.createObjectURL(blob));
    storedReferenceImages = [...storedReferenceImages.filter((reference) => (reference.view ?? "front") !== view), record];
    selectReferenceView(view);
    referenceOpen = true;
    referenceOpacity = 0.5;
    referenceStatus = t("referenceSaved");
    const metadata = await runEditorCommand({ command: "set_reference_image", view, file_name: file.name, width, height, saved_at: savedAt }, "user", projectId);
    if (!metadata?.ok) throw new Error(t("referenceFailed"));
  } catch (error) {
    if (activeDesignId === projectId) referenceStatus = `${t("referenceFailed")} ${error instanceof Error ? error.message : ""}`.trim();
  } finally {
    bitmap?.close();
    if (activeDesignId === projectId) render();
  }
}

async function removeReferenceImage(): Promise<void> {
  const projectId = activeDesignId;
  if (!projectId) return;
  const removedView = selectedReferenceView;
  referenceComparisonRequestId += 1;
  referenceComparisonResult = null;
  referenceComparisonPending = false;
  referenceComparisonError = "";
  try {
    await deleteStoredReference(projectId, removedView);
    if (activeDesignId !== projectId) return;
    const oldUrl = referenceObjectUrls.get(removedView);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    referenceObjectUrls.delete(removedView);
    storedReferenceImages = storedReferenceImages.filter((reference) => (reference.view ?? "front") !== removedView);
    const next = storedReferenceImages[0];
    if (next) selectReferenceView(next.view ?? "front");
    else {
      storedReferenceImage = null;
      referenceObjectUrl = null;
      referenceOpen = false;
    }
    referenceStatus = t("referenceRemoved");
    const metadata = await runEditorCommand({ command: "set_reference_image", view: removedView, remove: true }, "user", projectId);
    if (!metadata?.ok) throw new Error(t("referenceFailed"));
  } catch (error) {
    if (activeDesignId === projectId) referenceStatus = `${t("referenceFailed")} ${error instanceof Error ? error.message : ""}`.trim();
  }
  if (activeDesignId === projectId) render();
}

async function discardPreparedGlb(): Promise<void> {
  const previous = preparedGlb;
  preparedGlb = null;
  preparedGlbSource = null;
  preparedGlbName = "";
  if (previous) {
    const importer = await import("./glb-import");
    importer.disposePreparedGlb(previous);
  }
}

async function readBoundedRemoteGlb(response: Response, level: QualityLevel): Promise<Blob> {
  const allowed = LEVEL_LIMITS[level].glbFileBytes;
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isSafeInteger(declaredLength) && declaredLength > allowed) {
    void response.body?.cancel();
    throw new Error(`GLB file size limit exceeded: ${declaredLength.toLocaleString("en-US")} bytes requested; ${allowed.toLocaleString("en-US")} bytes allowed for level ${level}.`);
  }
  if (!response.body) {
    const blob = await response.blob();
    const checked = checkGlbFileSize(blob.size, level);
    if (!checked.ok) throw new Error(checked.failure.message);
    return blob;
  }
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > allowed) {
        await reader.cancel();
        throw new Error(`GLB file size limit exceeded: more than ${allowed.toLocaleString("en-US")} bytes received; ${allowed.toLocaleString("en-US")} bytes allowed for level ${level}.`);
      }
      chunks.push(part.value.slice().buffer);
    }
  } finally {
    reader.releaseLock();
  }
  return new Blob(chunks, { type: response.headers.get("content-type") || "model/gltf-binary" });
}

async function analyzeGlbSource(): Promise<void> {
  const projectId = activeDesignId;
  const project = projectId ? getProject(projectId) : undefined;
  if (!project || !activeEngine || designLoadInProgress === projectId) {
    glbImportError = t("noRenderer");
    render();
    return;
  }
  const file = selectedGlbFile;
  const urlText = glbUrlDraft.trim();
  if (!file && !urlText) {
    glbImportError = t("importSourceRequired");
    render();
    return;
  }
  if (!Number.isFinite(glbMaxDimensionMeters) || glbMaxDimensionMeters < 0.1 || glbMaxDimensionMeters > 100) {
    glbImportError = activeLocale === "ar" ? "أدخل أكبر بُعد بين 0.1 و100 متر." : "Enter a largest dimension from 0.1 to 100 metres.";
    render();
    return;
  }
  if (file && !file.name.toLowerCase().endsWith(".glb")) {
    glbImportError = t("invalidGlbType");
    render();
    return;
  }

  await discardPreparedGlb();
  glbImportError = "";
  glbImportStatus = t("importWorking");
  glbImportPending = true;
  render();
  try {
    let blob: Blob;
    let source: ImportSource;
    let resourceBaseUrl: string | undefined;
    let displayName: string;
    if (file) {
      const fileCheck = checkGlbFileSize(file.size, project.level);
      if (!fileCheck.ok) throw new Error(fileCheck.failure.message);
      blob = file;
      source = { kind: "local", fileName: file.name };
      displayName = file.name.replace(/\.glb$/i, "") || "Imported model";
    } else {
      let url: URL;
      try {
        url = new URL(urlText);
      } catch {
        throw new Error(activeLocale === "ar" ? "أدخل رابطًا صالحًا بصيغة HTTP أو HTTPS." : "Enter a valid HTTP or HTTPS URL.");
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error(activeLocale === "ar" ? "يجب أن يبدأ الرابط بـ HTTP أو HTTPS." : "The URL must use HTTP or HTTPS.");
      }
      const response = await fetch(url.href, { mode: "cors", credentials: "omit", redirect: "follow" });
      if (!response.ok) throw new Error(`Remote server returned HTTP ${response.status}.`);
      blob = await readBoundedRemoteGlb(response, project.level);
      source = { kind: "url", url: url.href };
      resourceBaseUrl = new URL(".", url.href).href;
      displayName = decodeURIComponent(url.pathname.split("/").filter(Boolean).at(-1) ?? "Imported model").replace(/\.glb$/i, "") || url.hostname;
    }

    const viewportModule = await loadViewportModule();
    const renderer = viewportModule.getDesignWebGLRenderer();
    if (!renderer) throw new Error(t("noRenderer"));
    const importer = await import("./glb-import");
    const result = await importer.prepareGlbImport(blob, {
      level: project.level,
      currentSceneTriangles: activeEngine.getSummary().sceneTriangles,
      maxDimensionMeters: glbMaxDimensionMeters,
      optimize: glbOptimizeMode,
      renderer,
      resourceBaseUrl,
    });
    if (activeDesignId !== projectId || !glbImportDialogOpen) {
      importer.disposePreparedGlb(result);
      return;
    }
    preparedGlb = result;
    preparedGlbSource = source;
    preparedGlbName = displayName.slice(0, 60);
    glbImportStatus = result.accepted ? t("importReady") : "";
    glbImportError = "";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    glbImportError = /failed to fetch|networkerror|cors|cross-origin|load failed/i.test(message)
      ? `${activeLocale === "ar" ? "تعذر الوصول للرابط بسبب الشبكة أو سياسة CORS. استخدم رابطًا يسمح بالوصول من هذا الموقع أو اختر ملفًا محليًا." : "The URL could not be fetched because of network or CORS restrictions. Use a CORS-enabled URL or choose a local file."} ${message}`
      : `${t("glbImportFailed")}: ${message}`;
    glbImportStatus = "";
  } finally {
    glbImportPending = false;
    if (activeDesignId === projectId && glbImportDialogOpen) render();
  }
}

async function confirmGlbImport(): Promise<void> {
  const requestedProjectId = activeDesignId;
  const project = requestedProjectId ? getProject(requestedProjectId) : undefined;
  const result = preparedGlb;
  const source = preparedGlbSource;
  if (!project || !result?.accepted || !source || !activeEngine || glbImportPending) return;
  const projectId = project.id;
  glbImportPending = true;
  glbImportError = "";
  glbImportStatus = t("importWorking");
  render();
  const assetId = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const asset: StoredGlbAsset = {
    projectId,
    assetId,
    fileName: `${preparedGlbName || "model"}.glb`,
    sourceKind: source.kind,
    sourceLabel: source.kind === "local" ? source.fileName : source.url,
    original: result.original,
    optimized: result.optimized,
    analysis: result.analysis,
    savedAt: new Date().toISOString(),
  };
  try {
    await writeStoredAsset(asset);
    if (activeDesignId !== projectId || !activeEngine) throw new Error("The active project changed before import completed.");
    const commandResult = await runEditorCommand({
      command: "import_glb",
      assetId,
      name: preparedGlbName || "Imported model",
      source,
      triangles: result.analysis.triangles,
      meshCount: result.analysis.meshes,
      fileSizeBytes: result.analysis.originalBytes,
      optimizedFileSizeBytes: result.analysis.optimizedBytes,
      imageCount: result.analysis.imageCount,
      missingMaterialCount: result.analysis.missingMaterialCount,
      optimize: glbOptimizeMode,
      maxDimensionMeters: glbMaxDimensionMeters,
    }, "user", projectId);
    if (!commandResult?.ok || !activeEngine.getScene().objects.some((object) => object.primitive === "imported" && object.assetId === assetId)) {
      await deleteStoredAsset(projectId, assetId);
      glbImportError = commandResult && !commandResult.ok ? commandResult.error.message : t("glbImportFailed");
      glbImportStatus = "";
      return;
    }
    storedGlbAssets = [...storedGlbAssets, asset];
    glbImportStatus = t("importSucceeded");
    await discardPreparedGlb();
    selectedGlbFile = null;
    glbUrlDraft = "";
    glbImportDialogOpen = false;
    render();
  } catch (error) {
    await deleteStoredAsset(projectId, assetId).catch(() => undefined);
    glbImportError = `${t("glbImportFailed")}: ${error instanceof Error ? error.message : String(error)}`;
    glbImportStatus = "";
  } finally {
    glbImportPending = false;
    if (glbImportDialogOpen) render();
  }
}

function addActivity(command: string, actor: "user" | "console" | "ai", success: boolean): void {
  activityLog = [{ id: ++activitySequence, command, actor, success }, ...activityLog].slice(0, 20);
}

function operationCommandName(input: unknown): string {
  if (!input || typeof input !== "object" || !("command" in input)) return "invalid command";
  const command = (input as { command?: unknown }).command;
  return typeof command === "string" ? command : "invalid command";
}

async function performCaptureViews(request: CaptureViewsCommand, projectId: string, actor: "user" | "console" | "ai"): Promise<CapturedViewsResult | null> {
  try {
    const project = getProject(projectId);
    if (!project) throw new Error(t("noProjectFound"));
    const module = await loadViewportModule();
    const result = await module.captureDesignViews(request, qualityLimits[project.level].imageSize);
    const route = getRoute();
    if (activeDesignId !== projectId || route.kind !== "design" || route.id !== projectId) return null;
    captureResult = result;
    captureError = "";
    commandConsoleFeedback = t("captureComplete");
    addActivity("capture_views", actor, true);
    return result;
  } catch (error) {
    const route = getRoute();
    if (activeDesignId !== projectId || route.kind !== "design" || route.id !== projectId) return null;
    captureResult = null;
    captureError = `${t("captureFailed")} ${error instanceof Error ? error.message : String(error)}`;
    commandConsoleFeedback = captureError;
    addActivity("capture_views", actor, false);
    return null;
  } finally {
    if (activeDesignId === projectId) {
      capturePending = false;
      const route = getRoute();
      if (route.kind === "design" && route.id === projectId) render();
    }
  }
}

async function performReferenceComparison(request: CompareToReferenceCommand, projectId: string, actor: "user" | "console" | "ai", requestId: number): Promise<ReferenceComparisonResult | null> {
  try {
    const references = await readStoredReferences(projectId);
    const reference = references.find((item) => (item.view ?? "front") === request.angle) ?? references.find((item) => (item.view ?? "front") === "front") ?? references[0] ?? null;
    if (!reference) throw new Error(t("referenceCompareNoImage"));
    const module = await loadViewportModule();
    const result = await module.compareDesignToReference(request, reference.blob);
    const route = getRoute();
    if (requestId !== referenceComparisonRequestId || activeDesignId !== projectId || route.kind !== "design" || route.id !== projectId) return null;
    referenceComparisonResult = result;
    referenceComparisonError = t("referenceCompareComplete");
    commandConsoleFeedback = t("referenceCompareComplete");
    addActivity("compare_to_reference", actor, true);
    return result;
  } catch (error) {
    const route = getRoute();
    if (requestId !== referenceComparisonRequestId || activeDesignId !== projectId || route.kind !== "design" || route.id !== projectId) return null;
    referenceComparisonResult = null;
    referenceComparisonError = `${t("referenceCompareFailed")} ${error instanceof Error ? error.message : String(error)}`;
    commandConsoleFeedback = referenceComparisonError;
    addActivity("compare_to_reference", actor, false);
    return null;
  } finally {
    if (requestId === referenceComparisonRequestId && activeDesignId === projectId) {
      referenceComparisonPending = false;
      const route = getRoute();
      if (route.kind === "design" && route.id === projectId) render();
    }
  }
}

function runEditorCommand(input: unknown, actor: "user" | "console" | "ai", expectedProjectId = activeDesignId, idempotencyKey?: string): Promise<OperationResult | null> {
  return enqueueEditorCommand(async () => {
    if (!activeEngine || !activeDesignId || activeDesignId !== expectedProjectId) return null;
    if (designLoadInProgress === activeDesignId) {
      commandConsoleFeedback = activeLocale === "ar" ? "انتظر اكتمال استعادة المشروع قبل تنفيذ الأوامر." : "Wait for the project to finish loading before running commands.";
      render();
      return null;
    }
    const projectId = activeDesignId;
    const result = activeEngine.execute(input);
    const commandName = operationCommandName(input);
    if (commandName === "capture_views") {
      if (!result.ok) {
        addActivity(commandName, actor, false);
        commandConsoleFeedback = result.error.message;
        render();
        return result;
      }
      const request = captureViewsSchema.parse(input);
      captureResult = null;
      captureError = "";
      capturePending = true;
      commandConsoleFeedback = t("capturePending");
      render();
      await performCaptureViews(request, projectId, actor);
      return result;
    }
    if (commandName === "compare_to_reference") {
      if (!result.ok) {
        addActivity(commandName, actor, false);
        commandConsoleFeedback = result.error.message;
        render();
        return result;
      }
      const request = compareToReferenceSchema.parse(input);
      const requestId = ++referenceComparisonRequestId;
      referenceComparisonResult = null;
      referenceComparisonError = "";
      referenceComparisonPending = true;
      commandConsoleFeedback = t("referenceComparePending");
      render();
      await performReferenceComparison(request, projectId, actor, requestId);
      return result;
    }
    addActivity(commandName, actor, result.ok);
    if (result.ok) {
      captureResult = null;
      captureError = "";
      referenceComparisonRequestId += 1;
      referenceComparisonResult = null;
      referenceComparisonPending = false;
      referenceComparisonError = "";
      const lastStep = result.steps[result.steps.length - 1];
      const nextIds = new Set(result.scene.objects.map((object) => object.id));
      hiddenObjectIds = new Set([...hiddenObjectIds].filter((id) => nextIds.has(id)));
      if (lastStep?.objectId && nextIds.has(lastStep.objectId)) {
        selectedObjectId = lastStep.objectId;
        if (!(actor === "user" && commandName === "rename" && activeInspectorTab === "scene")) {
          activeInspectorTab = "properties";
        }
      } else if (selectedObjectId && !nextIds.has(selectedObjectId)) {
        selectedObjectId = null;
      }
      commandConsoleFeedback = actor === "console" ? t("commandSucceeded") : "";
      persistActiveDesign();
      await syncCloudCommand(projectId, input, result, idempotencyKey);
    } else {
      commandConsoleFeedback = result.error.message;
    }
    render();
    return result;
  });
}

function runHistoryAction(direction: "undo" | "redo", actor: "user" | "ai" = "user", expectedProjectId = activeDesignId, idempotencyKey?: string): Promise<OperationResult | null> {
  return enqueueEditorCommand(async () => {
    if (!activeEngine || !activeDesignId || activeDesignId !== expectedProjectId) return null;
    const projectId = activeDesignId;
    const link = activeCloudProject?.projectId === projectId ? activeCloudProject : null;
    const commandId = idempotencyKey ?? crypto.randomUUID();
    const queuedBefore = link ? await readOfflineCommands(projectId).catch(() => []) : [];
    let result: OperationResult;
    let serverHandled = false;
    if (link && cloudConnectionState === "connected" && navigator.onLine && queuedBefore.length === 0) {
      try {
        const response = await cloudProjectClient.history(link, direction, commandId);
        result = response.result as OperationResult;
        activeEngine = CommandEngine.fromState(response.result.scene);
        await saveCloudLinkSnapshot({ projectId, revision: response.revision, scene: response.result.scene, hash: response.hash, savedAt: response.savedAt });
        cloudSyncState = "saved";
        serverHandled = true;
      } catch (error) {
        const status = (error as { status?: number }).status;
        if (status === 400 || status === 401 || status === 409 || status === 413) {
          addActivity(direction, actor, false);
          commandConsoleFeedback = t("undoUnavailable");
          cloudSyncState = status === 401 ? "failed" : "saved";
          render();
          return null;
        }
        result = direction === "undo" ? activeEngine.undo() : activeEngine.redo();
      }
    } else {
      result = direction === "undo" ? activeEngine.undo() : activeEngine.redo();
    }
    addActivity(direction, actor, result.ok);
    if (!result.ok) {
      commandConsoleFeedback = t("undoUnavailable");
    } else {
      referenceComparisonRequestId += 1;
      referenceComparisonResult = null;
      referenceComparisonPending = false;
      referenceComparisonError = "";
      const existing = new Set(result.scene.objects.map((object) => object.id));
      hiddenObjectIds = new Set([...hiddenObjectIds].filter((id) => existing.has(id)));
      if (selectedObjectId && !existing.has(selectedObjectId)) selectedObjectId = null;
      persistActiveDesign();
      commandConsoleFeedback = actor === "ai" ? "" : direction === "undo" ? t("undo") : t("redo");
      if (link && !serverHandled) {
        try {
          await enqueueOfflineCommand({ id: commandId, projectId, baseRevision: cloudRevision, action: direction, createdAt: Date.now() });
          cloudQueueCount += 1;
          cloudSyncState = "offline";
          if (cloudConnectionState === "connected" && navigator.onLine) await flushCloudQueue(projectId);
        } catch {
          cloudSyncState = "failed";
        }
      }
    }
    render();
    return result;
  });
}

function commitObjectPropertyChange(input: HTMLInputElement): void {
  const id = input.dataset.objectId ?? input.dataset.objectNameId;
  if (!id || !activeEngine) return;
  const object = activeEngine.getScene().objects.find((item) => item.id === id);
  if (!object) return;

  if (input.dataset.objectNameId) {
    runEditorCommand({ command: "rename", id, name: input.value.trim() }, "user");
    return;
  }

  const transformField = input.dataset.transformField;
  if (transformField === "position" || transformField === "rotation" || transformField === "scale") {
    const axis = Number(input.dataset.axis);
    const value = input.valueAsNumber;
    if (!Number.isInteger(axis) || axis < 0 || axis > 2 || !Number.isFinite(value)) {
      commandConsoleFeedback = activeLocale === "ar" ? "أدخل قيمة رقمية صالحة." : "Enter a valid number.";
      render();
      return;
    }
    const transform: Transform = {
      position: [...object.transform.position],
      rotation: [...object.transform.rotation],
      scale: [...object.transform.scale],
    };
    transform[transformField][axis] = value;
    runEditorCommand({ command: "set_transform", id, transform }, "user");
    return;
  }

  const materialField = input.dataset.materialField;
  if (materialField === "color" || materialField === "metalness" || materialField === "roughness") {
    const material: Material = { ...object.material };
    if (materialField === "color") material.color = input.value;
    else {
      const value = input.valueAsNumber;
      if (!Number.isFinite(value)) {
        commandConsoleFeedback = activeLocale === "ar" ? "أدخل قيمة رقمية صالحة." : "Enter a valid number.";
        render();
        return;
      }
      material[materialField] = value;
    }
    runEditorCommand({ command: "set_material", id, material }, "user");
  }
}

function renderSceneTree(): string {
  const scene = activeEngine?.getScene();
  const summary = activeEngine?.getSummary();
  if (!scene || !summary || scene.objects.length === 0) {
    return `<div class="inspector-empty"><div class="inspector-empty-mark" aria-hidden="true">${icons.polyhedron}</div><p>${t("emptyScene")}</p></div>`;
  }
  const rows = scene.objects.map((object) => {
    const hidden = hiddenObjectIds.has(object.id);
    const selected = selectedObjectId === object.id;
    const objectId = escapeHtml(object.id);
    return `<li class="scene-tree-row ${selected ? "is-selected" : ""} ${hidden ? "is-hidden" : ""}" role="treeitem" aria-selected="${selected}" data-object-row="${objectId}"><button class="object-select" type="button" data-action="select-object" data-object-id="${objectId}" aria-pressed="${selected}"><span class="object-kind" aria-hidden="true">◇</span><span class="object-name-text">${escapeHtml(object.name)}</span><small>${escapeHtml(object.primitive)}</small></button><button class="object-visibility" type="button" data-action="toggle-object-visibility" data-object-id="${objectId}" aria-label="${hidden ? t("showObject") : t("hideObject")}: ${escapeHtml(object.name)}" aria-pressed="${hidden}">${hidden ? "◉" : "◎"}</button><button class="object-delete" type="button" data-action="delete-object" data-object-id="${objectId}" aria-label="${t("deleteObject")}: ${escapeHtml(object.name)}">×</button><label class="visually-hidden" for="rename-${objectId}">${t("objectName")}</label><input id="rename-${objectId}" class="object-rename-input" type="text" maxlength="60" value="${escapeHtml(object.name)}" data-object-name-id="${objectId}" aria-label="${t("objectName")}: ${escapeHtml(object.name)}" /></li>`;
  }).join("");
  return `<ul class="scene-tree" role="tree" aria-label="${t("sceneTab")}">${rows}</ul>`;
}

function renderVectorFields(label: string, value: readonly number[], field: "position" | "rotation" | "scale", objectId: string): string {
  const axes = ["X", "Y", "Z"] as const;
  return `<fieldset class="property-fieldset"><legend>${label}</legend><div class="property-vector-grid">${value.map((coordinate, index) => `<label class="property-number-field"><span>${axes[index]}</span><input type="number" inputmode="decimal" step="${field === "rotation" ? "1" : field === "scale" ? "0.1" : "0.1"}" value="${Number(coordinate.toFixed(4))}" data-object-id="${escapeHtml(objectId)}" data-transform-field="${field}" data-axis="${index}" aria-label="${label} ${axes[index]}" /></label>`).join("")}</div></fieldset>`;
}

function renderSelectedProperties(project: Project): string {
  const object = activeEngine?.getScene().objects.find((item) => item.id === selectedObjectId);
  if (!object) return `<div class="inspector-empty"><p>${t("noSelection")}</p></div>`;
  const objectId = escapeHtml(object.id);
  const material: Material = object.material;
  return `<form class="object-properties" aria-label="${t("propertiesTab")}" onsubmit="return false"><h3>${escapeHtml(object.name)}</h3><fieldset class="property-fieldset"><legend>${t("transform")}</legend>${renderVectorFields(t("position"), object.transform.position, "position", objectId)}${renderVectorFields(t("rotation"), object.transform.rotation, "rotation", objectId)}${renderVectorFields(t("scale"), object.transform.scale, "scale", objectId)}</fieldset><fieldset class="property-fieldset"><legend>${t("material")}</legend><label class="property-color-field"><span>${t("color")}</span><input type="color" value="${escapeHtml(material.color)}" data-object-id="${objectId}" data-material-field="color" aria-label="${t("color")}" /></label><label class="property-number-field property-range-field"><span>${t("metalness")}</span><input type="number" inputmode="decimal" min="0" max="1" step="0.05" value="${material.metalness}" data-object-id="${objectId}" data-material-field="metalness" aria-label="${t("metalness")}" /></label><label class="property-number-field property-range-field"><span>${t("roughness")}</span><input type="number" inputmode="decimal" min="0" max="1" step="0.05" value="${material.roughness}" data-object-id="${objectId}" data-material-field="roughness" aria-label="${t("roughness")}" /></label></fieldset><section class="selected-object-limits"><p>${t("currentLevel")}: ${levelBadge(project.level)}</p></section></form>`;
}

function renderActivityLog(): string {
  if (activityLog.length === 0) return `<p class="activity-empty">${t("activityEmpty")}</p>`;
  return `<ol class="activity-list">${activityLog.map((entry) => `<li class="${entry.success ? "is-success" : "is-error"}"><code>${escapeHtml(entry.command)}</code><span>${entry.actor === "ai" ? "AI" : entry.actor === "console" ? t("actorConsole") : t("actorUser")}</span><span class="activity-result">${entry.success ? "✓" : "!"}</span></li>`).join("")}</ol>`;
}

function renderReferenceComparison(): string {
  const result = referenceComparisonResult;
  if (!result) return "";
  const viewLabels: Record<(typeof captureViewAngles)[number], CopyKey> = {
    front: "captureFront", back: "captureBack", left: "captureLeft", right: "captureRight", top: "captureTop", three_quarter: "captureThreeQuarter",
  };
  const formatRatio = (value: number): string => value.toLocaleString(activeLocale === "ar" ? "ar-EG" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: "latn" });
  const viewScores = result.viewScores.map(({ view, score }) => `<li data-reference-view-score="${view}">${t(viewLabels[view])}: ${formatRatio(score)} (${numberFormat(Math.round(score * 100))}%)</li>`).join("");
  const score = formatRatio(result.score);
  const percentage = numberFormat(Math.round(result.score * 100));
  const similarity = numberFormat(Math.round(result.aspectRatioSimilarity * 100));
  return `<section class="reference-comparison-result" aria-labelledby="reference-comparison-heading"><h3 id="reference-comparison-heading">${t("referenceCompareScore")}: ${score} (${percentage}%)</h3><p>${t("referenceCompareBestAngle")}: ${t(viewLabels[result.view])} · IoU ${score}</p><p>${t("referenceCompareRatios")}: ${formatRatio(result.referenceAspectRatio)} / ${formatRatio(result.modelAspectRatio)} · ${t("referenceCompareAspectSimilarity")}: ${similarity}%</p><p>${result.backgroundMode === "alpha" ? t("referenceCompareAlpha") : t("referenceCompareEdge")}</p><figure class="reference-difference-figure"><img src="${escapeHtml(result.differenceDataUrl)}" alt="${t("referenceCompareAlt")}" width="${result.width}" height="${result.height}" /><figcaption><span class="reference-difference-missing">${t("referenceCompareMissing")}</span><span class="reference-difference-extra">${t("referenceCompareExtra")}</span></figcaption></figure><details class="reference-view-scores"><summary>${t("referenceCompareViews")}</summary><ul>${viewScores}</ul></details></section>`;
}

function renderReferencePanel(): string {
  if (!storedReferenceImage && !referencePanelOpen) return "";
  const hasReference = Boolean(storedReferenceImage && referenceObjectUrl);
  const viewLabels: Record<(typeof captureViewAngles)[number], CopyKey> = {
    front: "captureFront", back: "captureBack", left: "captureLeft", right: "captureRight", top: "captureTop", three_quarter: "captureThreeQuarter",
  };
  const roleOptions = captureViewAngles.map((view) => `<option value="${view}" ${selectedReferenceView === view ? "selected" : ""}>${t(viewLabels[view])}${storedReferenceImages.some((reference) => (reference.view ?? "front") === view) ? " · ✓" : ""}</option>`).join("");
  const comparisonControls = hasReference
    ? `<div class="reference-compare-controls"><label class="reference-compare-field"><span>${t("referenceCompareAngle")}</span><select id="reference-compare-angle">${captureViewAngles.map((view) => `<option value="${view}" ${referenceCompareAngle === view ? "selected" : ""}>${t(viewLabels[view])}</option>`).join("")}</select></label><label class="reference-compare-check"><input id="reference-compare-best" type="checkbox" ${referenceSearchBestView ? "checked" : ""} /><span>${t("referenceCompareBest")}</span></label><label class="reference-compare-field"><span>${t("referenceCompareTolerance")}</span><input id="reference-compare-tolerance" type="number" min="0" max="128" step="1" value="${referenceBackgroundTolerance}" inputmode="numeric" /></label><button class="button-primary" type="button" data-action="compare-reference" ${referenceComparisonPending ? "disabled" : ""}>${referenceComparisonPending ? t("referenceComparePending") : t("referenceCompareButton")}</button></div>`
    : "";
  const comparisonStatus = referenceComparisonPending ? t("referenceComparePending") : referenceComparisonError;
  return `<section class="reference-panel" aria-labelledby="reference-heading"><div class="reference-panel-heading"><h2 id="reference-heading">${t("referenceControls")}</h2>${storedReferenceImage ? `<span class="reference-file-name">${t(viewLabels[selectedReferenceView])} · ${escapeHtml(storedReferenceImage.fileName)} · ${numberFormat(storedReferenceImage.width)} × ${numberFormat(storedReferenceImage.height)} px</span>` : ""}</div><label class="reference-role-field" for="reference-view"><span>${t("referenceRole")}</span><select id="reference-view">${roleOptions}</select></label><p class="reference-count">${numberFormat(storedReferenceImages.length)} / 4</p><input class="visually-hidden" id="reference-file" type="file" accept="image/png,image/jpeg,image/webp" aria-label="${storedReferenceImage ? t("replaceReference") : t("addReference")}" /><div class="reference-actions"><button class="button-secondary" type="button" data-action="choose-reference">${storedReferenceImage ? t("replaceReference") : t("addReference")}</button>${hasReference ? `<button class="button-secondary" type="button" data-action="toggle-reference">${referenceOpen ? t("hideReference") : t("showReference")}</button><button class="button-quiet" type="button" data-action="remove-reference">${t("removeReference")}</button>` : ""}</div>${hasReference ? `<label class="reference-opacity-field" for="reference-opacity"><span>${t("referenceOpacity")}</span><input id="reference-opacity" type="range" min="0" max="1" step="0.05" value="${referenceOpacity}" aria-label="${t("referenceOpacity")}" /></label>${comparisonControls}` : ""}<p class="reference-status" role="status" aria-live="polite">${escapeHtml(referenceStatus)}</p><p class="reference-comparison-status" role="status" aria-live="polite">${escapeHtml(comparisonStatus)}</p>${renderReferenceComparison()}</section>`;
}

function renderCaptureControls(project: Project): string {
  const maxImageDimension = qualityLimits[project.level].imageSize;
  const object = activeEngine?.getScene().objects.find((item) => item.id === selectedObjectId);
  const useSelected = captureTarget === "selected" && Boolean(object);
  const viewLabels: Record<(typeof captureViewAngles)[number], CopyKey> = {
    front: "captureFront", back: "captureBack", left: "captureLeft", right: "captureRight", top: "captureTop", three_quarter: "captureThreeQuarter",
  };
  return `<section class="capture-controls" aria-labelledby="capture-heading"><div class="capture-controls-heading"><div><h2 id="capture-heading">${t("captureViewsLabel")}</h2><p>${activeLocale === "ar" ? `الحد الأقصى ${numberFormat(maxImageDimension)} × ${numberFormat(maxImageDimension)} px` : `Maximum ${numberFormat(maxImageDimension)} × ${numberFormat(maxImageDimension)} px`}</p></div><button class="button-primary" type="button" data-action="capture-views" ${capturePending || selectedCaptureViews.size === 0 ? "disabled" : ""}>${capturePending ? t("capturePending") : t("captureNow")}</button></div><div class="capture-options"><label class="capture-option-field"><span>${t("captureTarget")}</span><select id="capture-target"><option value="scene" ${!useSelected ? "selected" : ""}>${t("captureScene")}</option><option value="selected" ${useSelected ? "selected" : ""} ${object ? "" : "disabled"}>${object ? `${t("captureSelected")}: ${escapeHtml(object.name)}` : t("captureSelected")}</option></select></label><div class="capture-dimensions"><label class="capture-option-field"><span>${t("captureSize")}</span><input id="capture-width" type="number" min="1" max="${maxImageDimension}" value="${captureWidth}" inputmode="numeric" aria-label="${t("captureSize")} — width" /></label><label class="capture-option-field"><span>${activeLocale === "ar" ? "الارتفاع" : "Height"}</span><input id="capture-height" type="number" min="1" max="${maxImageDimension}" value="${captureHeight}" inputmode="numeric" aria-label="${activeLocale === "ar" ? "الارتفاع" : "Height"}" /></label></div><label class="capture-option-field"><span>${t("captureFormat")}</span><select id="capture-format"><option value="png" ${captureFormat === "png" ? "selected" : ""}>${t("capturePng")}</option><option value="jpeg" ${captureFormat === "jpeg" ? "selected" : ""}>${t("captureJpeg")}</option></select></label><label class="capture-checkbox"><input id="capture-contact-sheet" type="checkbox" ${captureContactSheet ? "checked" : ""} /><span>${t("captureContactSheet")}</span></label><label class="capture-checkbox"><input id="capture-overlay-reference" type="checkbox" ${captureOverlayReference ? "checked" : ""} /><span>${t("captureOverlayReference")}</span></label><label class="capture-checkbox"><input id="capture-grid" type="checkbox" ${captureGrid ? "checked" : ""} /><span>${t("captureGrid")}</span></label><fieldset class="capture-view-fieldset"><legend>${t("captureViewsLabel")}</legend><div class="capture-view-options">${captureViewAngles.map((view) => `<label><input type="checkbox" data-capture-view="${view}" ${selectedCaptureViews.has(view) ? "checked" : ""} /><span>${t(viewLabels[view])}</span></label>`).join("")}</div></fieldset></div><p class="capture-status" role="status" aria-live="polite">${capturePending ? t("capturePending") : escapeHtml(captureError)}</p></section>`;
}

function renderCaptureResults(): string {
  const result = captureResult;
  if (!result) return "";
  const viewLabels: Record<(typeof captureViewAngles)[number], CopyKey> = {
    front: "captureFront", back: "captureBack", left: "captureLeft", right: "captureRight", top: "captureTop", three_quarter: "captureThreeQuarter",
  };
  const contactSheet = result.contactSheet
    ? `<figure class="capture-contact-sheet"><figcaption>${t("captureContactSheet")} · ${result.contactSheet.width} × ${result.contactSheet.height} px</figcaption><img src="${escapeHtml(result.contactSheet.dataUrl)}" alt="${t("captureContactSheet")}" /><a class="button-secondary" href="${escapeHtml(result.contactSheet.dataUrl)}" download="nexora-contact-sheet.${result.format}">${t("downloadCapture")}</a></figure>`
    : "";
  const cards = result.views.map((view) => `<article class="capture-view-card" data-captured-view="${view.view}"><h3>${t(viewLabels[view.view])}</h3><img src="${escapeHtml(view.dataUrl)}" alt="${t(viewLabels[view.view])}" width="${view.width}" height="${view.height}" /><p>${view.width} × ${view.height} px · ${result.format.toUpperCase()}</p><a class="button-secondary" href="${escapeHtml(view.dataUrl)}" download="nexora-${view.view}.${result.format}">${t("downloadCapture")}</a><details><summary>${t("cameraData")}</summary><pre class="capture-camera-data">${escapeHtml(JSON.stringify(view.camera, null, 2))}</pre></details></article>`).join("");
  return `<section class="capture-results" aria-labelledby="capture-results-heading"><div class="capture-results-heading"><div><h2 id="capture-results-heading">${t("captureResults")}</h2><p>${result.target.scope === "object" ? `${t("captureSelected")}: ${escapeHtml(result.target.object_id)}` : t("captureScene")} · ${result.width} × ${result.height} px</p></div><div class="capture-result-actions"><button class="button-secondary" type="button" data-action="download-capture-json">${t("downloadCaptureJson")}</button><button class="button-quiet" type="button" data-action="clear-capture">${t("clearCapture")}</button></div></div>${contactSheet}<div class="capture-view-grid">${cards}</div></section>`;
}

function startCaptureViews(): void {
  const projectId = activeDesignId;
  if (!projectId || capturePending) return;
  captureError = "";
  const object = activeEngine?.getScene().objects.find((item) => item.id === selectedObjectId);
  if (captureTarget === "selected" && !object) {
    captureError = t("captureSelectedUnavailable");
    render();
    return;
  }
  const request = {
    command: "capture_views",
    views: captureViewAngles.filter((view) => selectedCaptureViews.has(view)),
    width: captureWidth,
    height: captureHeight,
    format: captureFormat,
    contact_sheet: captureContactSheet,
    overlay_reference: captureOverlayReference,
    grid: captureGrid,
    ...(captureTarget === "selected" && object ? { object_id: object.id } : {}),
  };
  runEditorCommand(request, "user");
}

function downloadCaptureJson(): void {
  if (!captureResult) return;
  const blob = new Blob([JSON.stringify(captureResult, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "nexora-captured-views.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderCommandConsole(): string {
  if (!commandConsoleOpen) return "";
  return `<div class="command-console-backdrop" data-action="console-backdrop"><section class="command-console-panel" role="dialog" aria-modal="true" aria-labelledby="command-console-heading"><header class="command-console-heading"><h2 id="command-console-heading">${t("commandConsole")}</h2><button class="icon-button" type="button" data-action="close-command-console" aria-label="${t("closeCommandConsole")}">${t("close")}</button></header><form id="command-console-form"><label class="field-label" for="command-json">${t("commandJsonLabel")}</label><textarea id="command-json" class="command-json-input" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="${t("commandJsonLabel")}">${escapeHtml(commandConsoleDraft)}</textarea><div class="command-console-actions"><button class="button-primary" type="submit">${t("runCommand")}</button><button class="button-secondary" type="button" data-action="undo-command">${t("undo")}</button><button class="button-secondary" type="button" data-action="redo-command">${t("redo")}</button></div></form><p class="command-console-feedback" role="status" aria-live="polite">${escapeHtml(commandConsoleFeedback)}</p><section class="activity-section" aria-labelledby="activity-heading"><h3 id="activity-heading">${t("activityLog")}</h3>${renderActivityLog()}</section></section></div>`;
}

function renderExportDialog(): string {
  if (!exportDialogOpen) return "";
  const status = `<p class="export-status ${exportIsError ? "is-error" : ""}" role="status" aria-live="polite">${escapeHtml(exportStatus)}</p>`;
  const fbxHint = converterServiceUrl ? "" : `<p class="settings-note export-unavailable" role="note">FBX — ${t("converterUnavailable")}</p>`;
  return `
    <div class="export-backdrop" data-action="export-backdrop">
      <section class="export-panel" role="dialog" aria-modal="true" aria-labelledby="export-heading">
        <header class="command-console-heading"><h2 id="export-heading">${t("exportTitle")}</h2><button class="icon-button" type="button" data-action="close-export" aria-label="${t("exportClose")}" ${exportPending ? "disabled" : ""}>${t("close")}</button></header>
        <form id="export-form" class="export-form">
          <label class="export-field"><span>${t("exportFormat")}</span><select class="text-input" id="export-format" ${exportPending ? "disabled" : ""}><option value="glb" ${exportFormat === "glb" ? "selected" : ""}>GLB</option><option value="gltf" ${exportFormat === "gltf" ? "selected" : ""}>glTF</option><option value="obj" ${exportFormat === "obj" ? "selected" : ""}>OBJ + MTL</option><option value="stl" ${exportFormat === "stl" ? "selected" : ""}>STL</option><option value="ply" ${exportFormat === "ply" ? "selected" : ""}>PLY</option><option value="fbx" ${exportFormat === "fbx" ? "selected" : ""} ${converterServiceUrl ? "" : "disabled"}>FBX</option></select></label>
          ${fbxHint}
          <label class="export-field"><span>${t("exportName")}</span><input class="text-input" id="export-name" type="text" maxlength="80" value="${escapeHtml(exportName)}" autocomplete="off" ${exportPending ? "disabled" : ""} /></label>
          <div class="export-select-row"><label class="export-field"><span>${t("exportAxes")}</span><select class="text-input" id="export-axes" ${exportPending ? "disabled" : ""}><option value="Y-up" ${exportAxes === "Y-up" ? "selected" : ""}>${t("exportYUp")}</option><option value="Z-up" ${exportAxes === "Z-up" ? "selected" : ""}>${t("exportZUp")}</option></select></label><label class="export-field"><span>${t("exportUnit")}</span><select class="text-input" id="export-unit" ${exportPending ? "disabled" : ""}><option value="m" ${exportUnit === "m" ? "selected" : ""}>${t("exportMetres")}</option><option value="cm" ${exportUnit === "cm" ? "selected" : ""}>${t("exportCentimetres")}</option><option value="mm" ${exportUnit === "mm" ? "selected" : ""}>${t("exportMillimetres")}</option></select></label></div>
          <label class="export-checkbox"><input id="export-materials" type="checkbox" ${exportIncludeMaterials ? "checked" : ""} ${exportPending ? "disabled" : ""} /><span>${t("exportMaterials")}</span></label>
          <div class="export-actions"><button class="button-primary" type="submit" ${exportPending || (exportFormat === "fbx" && !converterServiceUrl) ? "disabled" : ""}>${exportPending ? t("exportWorking") : t("exportStart")}</button>${exportIsError ? `<button class="button-secondary" type="button" data-action="retry-export" ${exportPending ? "disabled" : ""}>${t("exportRetry")}</button>` : ""}</div>
          ${status}
        </form>
      </section>
    </div>`;
}

function openExportDialog(): void {
  const project = activeDesignId ? getProject(activeDesignId) : undefined;
  exportDialogOpen = true;
  exportPending = false;
  exportStatus = "";
  exportIsError = false;
  exportFormat = "glb";
  exportName = (project?.name || "nexora-scene").trim().replace(/[^\p{L}\p{N} _.-]+/gu, "_").slice(0, 80) || "nexora-scene";
  exportAxes = "Y-up";
  exportUnit = "m";
  exportIncludeMaterials = true;
  exportJobId = null;
  render();
  focusAfterRender("#export-format");
}

function normalizeConverterServiceUrl(value: string): string | null {
  if (!value.trim()) return "";
  try {
    const parsed = new URL(value.trim());
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

async function responsePayload(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json().catch(() => null);
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}

function setExportStatus(message: string, isError = false): void {
  exportStatus = message;
  exportIsError = isError;
  const status = app?.querySelector<HTMLElement>(".export-status");
  if (status) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }
}

function converterErrorMessage(code: unknown): string {
  if (code === "capacity_reached") return t("exportBusy");
  if (code === "file_too_large") return t("exportTooLarge");
  if (code === "unauthorized") return t("exportUnauthorized");
  if (code === "converter_unavailable" || code === "conversion_failed" || code === "conversion_timeout") return t("exportServiceError");
  return t("exportNetworkError");
}

function converterAuthorizationHeaders(): Record<string, string> {
  return converterApiKey ? { authorization: `Bearer ${converterApiKey}` } : {};
}

async function exportFbx(options: Omit<ExportOptions, "format">): Promise<void> {
  const origin = normalizeConverterServiceUrl(converterServiceUrl);
  if (!origin) throw new Error(converterServiceUrl ? "invalid_service_url" : "service_unavailable");
  let jobId = exportJobId;
  if (!jobId) {
    setExportStatus(t("exportWorking"));
    const renderer = await loadViewportModule();
    const [glb] = await renderer.exportDesignFiles({ ...options, format: "glb", axes: "Y-up", unit: "m" });
    if (!glb) throw new Error("empty_export");
    if (glb.blob.size > 25 * 1024 * 1024) throw new Error("file_too_large");
    let response: Response;
    try {
      response = await fetchWithTimeout(`${origin}/v1/jobs?target=fbx`, {
        method: "POST",
        headers: {
          ...converterAuthorizationHeaders(),
          "content-type": "model/gltf-binary",
          "x-conversion-options": JSON.stringify({ axes: options.axes, unit: options.unit, includeMaterials: options.includeMaterials }),
        },
        body: glb.blob,
      }, 30_000);
    } catch {
      throw new Error("network_error");
    }
    const payload = await responsePayload(response);
    if (response.status !== 202 || typeof payload.id !== "string") throw new Error(typeof payload.error === "string" ? payload.error : "service_error");
    jobId = payload.id;
    exportJobId = jobId;
  }

  const statusUrl = `${origin}/v1/jobs/${encodeURIComponent(jobId)}`;
  const deadline = Date.now() + 5 * 60 * 1000;
  let networkFailures = 0;
  while (Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 1_000));
    let response: Response;
    try {
      response = await fetchWithTimeout(statusUrl, { headers: converterAuthorizationHeaders() });
      networkFailures = 0;
    } catch {
      networkFailures += 1;
      if (networkFailures >= 3) throw new Error("network_error");
      setExportStatus(t("exportNetworkError"));
      continue;
    }
    if (!response.ok) {
      const payload = await responsePayload(response);
      if (response.status === 404) exportJobId = null;
      throw new Error(typeof payload.error === "string" ? payload.error : "service_error");
    }
    const payload = await responsePayload(response);
    if (payload.status === "failed") {
      exportJobId = null;
      throw new Error(typeof payload.error === "string" ? payload.error : "conversion_failed");
    }
    if (payload.status !== "completed") {
      setExportStatus(t("exportWorking"));
      continue;
    }
    if (typeof payload.download_url !== "string") throw new Error("service_error");
    const downloadUrl = new URL(payload.download_url, origin);
    if (downloadUrl.origin !== origin || !downloadUrl.pathname.startsWith("/v1/jobs/")) throw new Error("service_error");
    let downloadResponse: Response;
    try {
      downloadResponse = await fetchWithTimeout(downloadUrl.href, { headers: converterAuthorizationHeaders() }, 30_000);
    } catch {
      throw new Error("network_error");
    }
    if (!downloadResponse.ok) {
      const payload = await responsePayload(downloadResponse);
      throw new Error(typeof payload.error === "string" ? payload.error : "service_error");
    }
    triggerDownload(await downloadResponse.blob(), `${options.name}.fbx`);
    exportJobId = null;
    return;
  }
  throw new Error("conversion_timeout");
}

async function exportCurrentDesign(): Promise<void> {
  if (exportPending || !app) return;
  const formatInput = app.querySelector<HTMLSelectElement>("#export-format");
  const nameInput = app.querySelector<HTMLInputElement>("#export-name");
  const axesInput = app.querySelector<HTMLSelectElement>("#export-axes");
  const unitInput = app.querySelector<HTMLSelectElement>("#export-unit");
  const materialsInput = app.querySelector<HTMLInputElement>("#export-materials");
  exportFormat = formatInput?.value === "fbx" ? "fbx" : (formatInput?.value as ExportFormat | undefined) ?? "glb";
  exportName = nameInput?.value.trim() ?? exportName;
  exportAxes = axesInput?.value === "Z-up" ? "Z-up" : "Y-up";
  exportUnit = unitInput?.value === "cm" || unitInput?.value === "mm" ? unitInput.value : "m";
  exportIncludeMaterials = materialsInput?.checked ?? true;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,79}$/u.test(exportName)) {
    setExportStatus(t("exportNameInvalid"), true);
    render();
    return;
  }
  exportPending = true;
  setExportStatus(t("exportWorking"));
  render();
  const options: Omit<ExportOptions, "format"> = { name: exportName, axes: exportAxes, unit: exportUnit, includeMaterials: exportIncludeMaterials };
  try {
    if (exportFormat === "fbx") {
      await exportFbx(options);
      setExportStatus(t("exportRemoteSuccess"));
    } else {
      const renderer = await loadViewportModule();
      const files = await renderer.exportDesignFiles({ ...options, format: exportFormat });
      if (files.length === 0) throw new Error("empty_export");
      for (const file of files) {
        triggerDownload(file.blob, file.name);
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
      setExportStatus(t("exportLocalSuccess"));
    }
  } catch (error) {
    const code = error instanceof Error ? error.message : "service_error";
    setExportStatus(code === "network_error" ? t("exportNetworkError") : code === "file_too_large" ? t("exportTooLarge") : code === "service_unavailable" ? t("converterUnavailable") : code === "invalid_service_url" ? t("converterServiceInvalid") : code === "invalid_options" ? t("exportServiceError") : converterErrorMessage(code), true);
  } finally {
    exportPending = false;
    render();
  }
}

function getRouteTitle(route: Route): string {
  if (route.kind === "projects") return t("projects");
  if (route.kind === "new") return t("newProject");
  if (route.kind === "docs") return t("commandDocsTitle");
  if (route.kind === "design") return getProject(route.id)?.name ?? t("design");
  return t("notFound");
}

function levelBadge(level: QualityLevel): string {
  return `<span class="level-badge level-${level}">${escapeHtml(levelName(level))}</span>`;
}

function levelInfo(level: QualityLevel): string {
  const limits = qualityLimits[level];
  return `
    <dl class="limit-list">
      <div><dt>${t("objectTriangles")}</dt><dd>${numberFormat(limits.objectTriangles)}</dd></div>
      <div><dt>${t("sceneTriangles")}</dt><dd>${numberFormat(limits.sceneTriangles)}</dd></div>
      <div><dt>${t("maxImageSize")}</dt><dd>${numberFormat(limits.imageSize)} px</dd></div>
    </dl>`;
}

function renderProjectCard(project: Project): string {
  const projectId = escapeHtml(project.id);
  const projectName = escapeHtml(project.name);
  const isConfirmingDelete = pendingDeleteId === project.id;
  return `
    <article class="project-card">
      <div class="project-card-main">
        <div class="project-cube" aria-hidden="true">${icons.cube}</div>
        <div class="project-card-copy">
          <div class="project-card-title-row"><h2><a href="#/design/${encodeURIComponent(project.id)}" aria-label="${t("openProject")}: ${projectName}">${projectName}</a></h2>${levelBadge(project.level)}</div>
          <div class="project-meta"><span class="project-updated"><span>${t("lastEdited")}</span><time datetime="${escapeHtml(project.updatedAt)}">${escapeHtml(formatDate(project.updatedAt))}</time></span></div>
        </div>
      </div>
      ${isConfirmingDelete
        ? `<div class="delete-confirm" role="group" aria-label="${t("deleteProject")}"><p>${t("deleteQuestion")}</p><div class="delete-confirm-actions"><button class="button-danger" type="button" data-action="confirm-delete" data-project-id="${projectId}">${t("confirmDelete")}</button><button class="button-quiet" type="button" data-action="cancel-delete">${t("cancelDelete")}</button></div></div>`
        : `<div class="project-card-actions"><a class="button-secondary" href="#/design/${encodeURIComponent(project.id)}">${t("openProject")}</a><button class="icon-button delete-button" type="button" data-action="request-delete" data-project-id="${projectId}" aria-label="${t("deleteProject")}: ${projectName}">${icons.trash}</button></div>`}
    </article>`;
}

function renderProjectsScreen(): string {
  const content = projects.length === 0
    ? `
      <section class="empty-projects" aria-labelledby="empty-heading">
        <div class="empty-illustration" aria-hidden="true">${icons.polyhedron}</div>
        <h2 id="empty-heading">${t("emptyTitle")}</h2>
        <p>${t("emptyDescription")}</p>
        <a class="button-primary" href="#/new">${icons.plus}<span>${t("newProjectShort")}</span></a>
      </section>`
    : `<div class="projects-grid" aria-label="${t("projects")}">${projects.map(renderProjectCard).join("")}</div>`;
  const projectCount = activeLocale === "ar"
    ? `${numberFormat(projects.length)} ${t("projectCountMany")}`
    : projects.length === 1 ? t("projectCountOne") : `${numberFormat(projects.length)} ${t("projectCountMany")}`;
  return `
    <main class="screen screen-projects ${projects.length > 0 ? "has-projects" : ""}">
      <section class="page-heading">
        <div class="page-heading-copy"><p class="eyebrow">NEXORA 3D · ${t("savedOnDevice")}</p><h1>${t("projects")}</h1><p class="page-description">${t("projectsIntro")}</p></div>
      </section>
      <div class="command-docs-link-row"><a class="button-secondary" href="#/docs">${t("commandDocsLink")}</a></div>
      <div class="list-heading"><span>${projectCount}</span><span>${t("localStorageNote")}</span></div>
      ${content}
      ${projects.length > 0 ? `<a class="project-fab" href="#/new" aria-label="${t("newProjectShort")}" title="${t("newProjectShort")}">${icons.plus}</a>` : ""}
      ${storageWarning ? `<p class="storage-warning" role="status">${activeLocale === "ar" ? "تعذر حفظ التغيير في مساحة تخزين المتصفح." : "The browser could not save this change to local storage."}</p>` : ""}
    </main>`;
}

function renderCommandDocumentationScreen(): string {
  return `
    <main class="screen screen-command-docs">
      <a class="back-link" href="#/projects">${icons.arrow}<span>${t("backToProjects")}</span></a>
      <section class="page-heading"><div class="page-heading-copy"><p class="eyebrow">NEXORA 3D</p><h1 class="command-docs-title">${t("commandDocsTitle")}</h1><p class="page-description">${t("commandDocsIntro")}</p></div></section>
      <section class="command-environment" aria-labelledby="environment-heading"><h2 id="environment-heading">${t("environmentTitle")}</h2><p>${t("environmentDescription")}</p><code data-environment-signature>get_environment(engineOrScene, mode = "local")</code><p class="command-environment-modes"><span>${activeLocale === "ar" ? "الأوضاع" : "Modes"}:</span> <span data-environment-modes>local · guest · mcp</span></p></section>
      <p id="command-docs-loading" class="command-docs-status" role="status">${t("commandDocsLoading")}</p>
      <p id="command-docs-error" class="command-docs-status" role="alert" hidden>${t("commandDocsLoadFailed")}</p>
      <div id="command-docs-list" class="command-docs-list"></div>
    </main>`;
}

function deviceSignalRows(): string {
  const cores = deviceAssessment.cores === null ? t("unknown") : numberFormat(deviceAssessment.cores);
  const memory = deviceAssessment.memory === null ? t("unknown") : `${numberFormat(deviceAssessment.memory)} GB`;
  const texture = deviceAssessment.maxTextureSize === null ? t("unknown") : `${numberFormat(deviceAssessment.maxTextureSize)} px`;
  return `
    <div class="device-signals">
      <p class="subsection-title">${t("deviceSignals")}</p>
      <dl class="signal-list">
        <div><dt>${t("cpuCores")}</dt><dd>${cores}</dd></div>
        <div><dt>${t("memory")}</dt><dd>${memory}</dd></div>
        <div><dt>${t("webgl2")}</dt><dd>${deviceAssessment.webgl2 ? t("available") : t("unavailable")}</dd></div>
        <div><dt>${t("maxTexture")}</dt><dd>${texture}</dd></div>
      </dl>
    </div>`;
}

function renderLevelChoice(level: QualityLevel): string {
  const limits = qualityLimits[level];
  const descriptionKey: Record<QualityLevel, CopyKey> = {
    weak: "weakDescription",
    medium: "mediumDescription",
    strong: "strongDescription",
  };
  const isRecommended = level === deviceAssessment.suggestedLevel;
  return `
    <label class="level-option ${draftProjectLevel === level ? "is-selected" : ""} level-${level}" for="level-${level}">
      <input id="level-${level}" type="radio" name="project-level" value="${level}" ${draftProjectLevel === level ? "checked" : ""} />
      <span class="level-option-body">
        <span class="level-option-heading"><strong>${levelName(level)}</strong>${isRecommended ? `<span class="recommended-chip">${t("recommended")}</span>` : ""}</span>
        <span class="level-option-description">${t(descriptionKey[level])}</span>
        <span class="level-option-limits">${numberFormat(limits.objectTriangles)} · ${t("objectLimit")}<br />${numberFormat(limits.sceneTriangles)} · ${t("sceneLimit")}<br />${numberFormat(limits.imageSize)} px · ${t("imageLimit")}</span>
      </span>
    </label>`;
}

function renderNewProjectScreen(): string {
  return `
    <main class="screen screen-form">
      <a class="back-link" href="#/projects">${icons.arrow}<span>${t("backToProjects")}</span></a>
      <section class="page-heading compact-heading"><div class="page-heading-copy"><p class="eyebrow">NEXORA 3D</p><h1>${t("newProject")}</h1></div></section>
      <form class="project-form" id="project-form">
        <div class="project-name-field"><label class="field-label" for="project-name">${t("projectName")}</label>
        <input class="text-input" id="project-name" name="project-name" type="text" maxlength="60" required autocomplete="off" aria-describedby="project-name-help project-name-error" aria-invalid="${projectNameError !== null}" placeholder="${t("projectNamePlaceholder")}" />
        <p class="field-hint" id="project-name-help">${t("projectNameLengthHint")}</p><p class="field-error" id="project-name-error" role="alert"${projectNameError === null ? " hidden" : ""}>${projectNameError === "required" ? t("projectNameRequired") : projectNameError === "tooLong" ? t("projectNameTooLong") : ""}</p></div>
        <fieldset class="level-fieldset">
          <legend>${t("quality")}</legend>
          <div class="level-options">${qualityLevels.map(renderLevelChoice).join("")}</div>
        </fieldset>
        <div class="recommendation-card">
          <div class="recommendation-heading"><span class="recommendation-icon">${icons.check}</span><div><p class="eyebrow">${t("recommendedLevel")}</p><strong>${levelName(deviceAssessment.suggestedLevel)}</strong></div></div>
          <p class="recommendation-note">${t("recommendationNote")}</p>
          ${deviceSignalRows()}
        </div>
        <div class="form-actions"><button class="button-primary" type="submit">${icons.plus}<span>${t("createNow")}</span></button></div>
      </form>
    </main>`;
}

function formatFileSize(bytes: number): string {
  const units = ["B", "KiB", "MiB"];
  let amount = bytes;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(activeLocale === "ar" ? "ar-EG" : "en-US", { maximumFractionDigits: 1, numberingSystem: "latn" }).format(amount)} ${units[unit]}`;
}

function renderGlbImportDialog(project: Project): string {
  if (!glbImportDialogOpen) return "";
  const analysis = preparedGlb?.analysis;
  const summary = analysis ? `
    <section class="glb-analysis" aria-label="${t("glbAnalysis")}">
      <h3>${t("glbAnalysis")}</h3>
      <dl class="glb-analysis-grid">
        <div><dt>${t("originalTriangles")}</dt><dd>${numberFormat(analysis.originalTriangles)}</dd></div>
        <div><dt>${t("optimizedTriangles")}</dt><dd>${numberFormat(analysis.triangles)}</dd></div>
        <div><dt>${t("originalMeshes")}</dt><dd>${numberFormat(analysis.originalMeshes)}</dd></div>
        <div><dt>${t("originalFileSize")}</dt><dd>${formatFileSize(analysis.originalBytes)}</dd></div>
        <div><dt>${t("optimizedFileSize")}</dt><dd>${formatFileSize(analysis.optimizedBytes)}</dd></div>
        <div><dt>${t("missingMaterials")}</dt><dd>${numberFormat(analysis.missingMaterialCount)}</dd></div>
      </dl>
      <div class="glb-mesh-breakdown"><strong>${t("perMeshTriangles")}</strong><ul>${analysis.meshDetails.map((mesh) => `<li>${escapeHtml(mesh.name)}: ${numberFormat(mesh.originalTriangles)} → ${numberFormat(mesh.triangles)}</li>`).join("")}</ul></div>
      <div class="glb-texture-list"><strong>${t("textureDetails")}</strong>${analysis.textures.length
        ? `<ul>${analysis.textures.map((texture) => `<li>${escapeHtml(texture.name)}: ${numberFormat(texture.width)} × ${numberFormat(texture.height)}${texture.resized ? ` → ${numberFormat(texture.optimizedWidth)} × ${numberFormat(texture.optimizedHeight)}` : ""} px</li>`).join("")}</ul>`
        : `<p>0</p>`}</div>
      ${analysis.optimizationNotes.length ? `<div class="glb-optimization-notes"><strong>${t("optimizationNotes")}</strong><ul>${analysis.optimizationNotes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul></div>` : ""}
      ${preparedGlb?.rejectionReasons.length ? `<ul class="glb-rejections" role="alert">${preparedGlb.rejectionReasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>` : `<p class="glb-ready-note" role="status">${t("importReady")}</p>`}
    </section>` : "";
  const limit = LEVEL_LIMITS[project.level].glbFileBytes;
  return `<div class="glb-import-backdrop" data-action="glb-import-backdrop"><section class="glb-import-panel" role="dialog" aria-modal="true" aria-labelledby="glb-import-heading">
    <header class="command-console-heading"><h2 id="glb-import-heading">${t("importGlbTitle")}</h2><button class="icon-button" type="button" data-action="close-glb-import" aria-label="${t("close")}" ${glbImportPending ? "disabled" : ""}>${t("close")}</button></header>
    <form id="glb-import-form" novalidate>
      <label class="glb-drop-zone ${selectedGlbFile ? "has-file" : ""}" for="glb-file" data-glb-drop-zone><span>${selectedGlbFile ? escapeHtml(selectedGlbFile.name) : t("dropGlbFile")}</span><span class="button-secondary">${t("chooseGlbFile")}</span><input id="glb-file" type="file" accept=".glb,model/gltf-binary" aria-label="${t("chooseGlbFile")}" ${glbImportPending ? "disabled" : ""} /></label>
      <label class="field-label" for="glb-url">${t("remoteGlbUrl")}</label><div class="glb-url-row"><input class="text-input" id="glb-url" type="url" inputmode="url" dir="ltr" autocomplete="url" placeholder="https://example.com/model.glb" value="${escapeHtml(glbUrlDraft)}" ${glbImportPending ? "disabled" : ""} /><button class="button-secondary" type="button" data-action="load-glb-url" ${glbImportPending ? "disabled" : ""}>${t("loadRemoteGlb")}</button></div>
      <div class="glb-options"><label class="property-number-field"><span>${t("maxDimension")}</span><input id="glb-max-dimension" type="number" min="0.1" max="100" step="0.1" value="${glbMaxDimensionMeters}" inputmode="decimal" ${glbImportPending ? "disabled" : ""} /></label><label class="glb-optimization-field"><span>${t("optimization")}</span><select id="glb-optimize" ${glbImportPending ? "disabled" : ""}><option value="auto" ${glbOptimizeMode === "auto" ? "selected" : ""}>${t("optimizeAuto")}</option><option value="off" ${glbOptimizeMode === "off" ? "selected" : ""}>${t("optimizeOff")}</option></select></label></div>
      <p class="glb-limit-note">${t("originalFileSize")}: ${formatFileSize(limit)} ${activeLocale === "ar" ? "حد أقصى للمستوى" : "level file limit"} ${levelBadge(project.level)}</p>
      <p class="glb-import-status" role="status" aria-live="polite">${escapeHtml(glbImportStatus)}</p><p class="glb-import-error" role="alert">${escapeHtml(glbImportError)}</p>
      <div class="command-console-actions"><button class="button-primary" type="button" data-action="analyze-glb" ${glbImportPending ? "disabled" : ""}>${t("analyzeGlb")}</button>${analysis ? `<button class="button-primary" type="button" data-action="confirm-glb-import" ${!preparedGlb?.accepted || glbImportPending ? "disabled" : ""}>${t("confirmImport")}</button>` : ""}<button class="button-secondary" type="button" data-action="close-glb-import" ${glbImportPending ? "disabled" : ""}>${t("cancel")}</button></div>
    </form>${summary}
  </section></div>`;
}

function renderDesignScreen(project: Project): string {
  const limits = qualityLimits[project.level];
  const viewportMetrics = getViewportMetrics();
  const triangleUsage = limits.sceneTriangles > 0 ? viewportMetrics.triangles / limits.sceneTriangles : 0;
  const triangleUsageState = triangleUsage >= 0.9 ? "high" : triangleUsage >= 0.7 ? "medium" : "low";
  const sceneContent = renderSceneTree();
  const propertiesContent = `<div class="inspector-properties">${renderSelectedProperties(project)}<p class="eyebrow">${t("levelDetails")}</p>${levelBadge(project.level)}${levelInfo(project.level)}</div>`;
  const inspectorContent = activeInspectorTab === "scene"
    ? sceneContent
    : propertiesContent;
  return `
    <main class="screen screen-design">
      <section class="design-heading" aria-label="${t("design")}">
        <div class="design-title-row">${levelBadge(project.level)}<span class="triangle-counter" data-triangle-limit="${limits.sceneTriangles}" data-usage-state="${triangleUsageState}" aria-label="${t("triangleCounter")}"><strong data-render-stat="triangles">${numberFormat(viewportMetrics.triangles)}</strong><span>/ ${numberFormat(limits.sceneTriangles)}</span></span></div>
        <div class="cloud-sync-bar"><span data-cloud-status data-state="${cloudSyncState}">${escapeHtml(cloudStatusText(project.id))}</span>${activeCloudProject?.projectId === project.id ? `<button class="button-quiet cloud-delete-button" type="button" data-action="delete-cloud-copy">${bridgeT("cloudDelete")}</button>` : ""}</div>
      </section>
      <div class="design-workspace" data-inspector-state="${inspectorDrawerState}">
        <section class="design-viewport" aria-label="${t("viewportLabel")}">
          <div class="viewport-center">
            <div class="viewport-host" aria-label="${t("viewportLabel")}"></div>
            <p class="viewport-status" role="status" aria-live="polite" hidden></p>
            ${referenceObjectUrl && referenceOpen ? `<div class="reference-overlay" aria-hidden="true"><img src="${escapeHtml(referenceObjectUrl)}" alt="" style="opacity:${referenceOpacity}" /></div>` : ""}
            <div class="design-toolbar" role="toolbar" aria-label="${t("design")}">
              <button class="tool-button ${activeTool === "select" ? "is-active" : ""}" type="button" data-action="set-tool" data-tool="select" aria-label="${t("selectTool")}" title="${t("selectTool")}" aria-pressed="${activeTool === "select"}">${icons.toolSelect}</button>
              <button class="tool-button ${activeTool === "move" ? "is-active" : ""}" type="button" data-action="set-tool" data-tool="move" aria-label="${t("moveTool")}" title="${t("moveTool")}" aria-pressed="${activeTool === "move"}">${icons.toolMove}</button>
              <button class="tool-button ${activeTool === "rotate" ? "is-active" : ""}" type="button" data-action="set-tool" data-tool="rotate" aria-label="${t("rotateTool")}" title="${t("rotateTool")}" aria-pressed="${activeTool === "rotate"}">${icons.toolRotate}</button>
              <button class="tool-button ${activeTool === "scale" ? "is-active" : ""}" type="button" data-action="set-tool" data-tool="scale" aria-label="${t("scaleTool")}" title="${t("scaleTool")}" aria-pressed="${activeTool === "scale"}">${icons.toolScale}</button>
              <button class="tool-button toolbar-more-button" type="button" data-action="toggle-more-tools" aria-label="${t("openMoreTools")}" aria-expanded="${moreToolsOpen}" aria-controls="design-actions-menu">⋯</button>
            </div>
            <div class="design-actions-menu" id="design-actions-menu" role="group" aria-label="${t("moreTools")}" ${moreToolsOpen ? "" : "hidden"}>
              <button class="toolbar-action-button" type="button" data-action="export-glb">${t("exportGlb")}</button>
              <button class="toolbar-action-button" type="button" data-action="import-glb">${t("importGlb")}</button>
              <button class="toolbar-action-button" type="button" data-action="open-ai-bridge-settings">${bridgeT("bridgeAction")}</button>
              <button class="toolbar-action-button" type="button" data-action="open-command-console">${t("openCommandConsole")}</button>
              <button class="toolbar-action-button" type="button" data-action="open-reference-panel">${t("referenceAction")}</button>
            </div>
          </div>
          ${renderReferencePanel()}
        </section>
        <aside class="design-inspector" data-inspector-state="${inspectorDrawerState}" aria-label="${t("design")}">
          <div class="inspector-grabber" aria-hidden="true"><span></span></div>
          <div class="inspector-controls">
            <div class="inspector-tabs" role="tablist" aria-label="${t("design")}">
              <button id="inspector-tab-scene" class="inspector-tab ${activeInspectorTab === "scene" ? "is-active" : ""}" type="button" role="tab" aria-selected="${activeInspectorTab === "scene"}" aria-controls="inspector-content" data-action="select-inspector" data-tab="scene">${t("sceneTab")}</button>
              <button id="inspector-tab-properties" class="inspector-tab ${activeInspectorTab === "properties" ? "is-active" : ""}" type="button" role="tab" aria-selected="${activeInspectorTab === "properties"}" aria-controls="inspector-content" data-action="select-inspector" data-tab="properties">${t("propertiesTab")}</button>
            </div>
            <button class="inspector-state-toggle" type="button" data-action="cycle-inspector-state" aria-label="${t("cycleInspectorState")}" title="${t("cycleInspectorState")}">↕</button>
          </div>
          <div class="inspector-content" id="inspector-content" role="tabpanel" tabindex="0" aria-labelledby="inspector-tab-${activeInspectorTab}">${inspectorContent}</div>
          <div class="inspector-side-panels">
            <section class="inspector-side-panel" aria-labelledby="inspector-side-scene-heading"><h2 id="inspector-side-scene-heading">${t("sceneTab")}</h2><div class="inspector-side-content">${sceneContent}</div></section>
            <section class="inspector-side-panel" aria-labelledby="inspector-side-properties-heading"><h2 id="inspector-side-properties-heading">${t("propertiesTab")}</h2><div class="inspector-side-content">${propertiesContent}</div></section>
          </div>
        </aside>
      </div>
      ${renderCaptureControls(project)}
      ${renderCaptureResults()}
      ${renderGlbImportDialog(project)}
      ${renderCommandConsole()}
    </main>`;
}

function renderMissingProjectScreen(route: Route): string {
  const message = route.kind === "design" ? t("noProjectFound") : t("notFound");
  const description = route.kind === "design" ? t("projectMissingDescription") : t("projectMissingDescription");
  return `
    <main class="screen screen-missing">
      <div class="missing-card"><div class="empty-illustration" aria-hidden="true">${icons.polyhedron}</div><h1>${message}</h1><p>${description}</p><a class="button-primary" href="#/projects">${icons.arrow}<span>${t("backToProjects")}</span></a></div>
    </main>`;
}

function renderSettingsPanel(route: Route): string {
  if (!settingsOpen) return "";
  const selectedProject = route.kind === "design" ? getProject(route.id) : undefined;
  const selectedLevel = selectedProject?.level ?? null;
  const viewportMetrics = getViewportMetrics();
  return `
    <div class="settings-backdrop" id="settings-backdrop">
      <section class="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-heading">
        <div class="settings-grabber" aria-hidden="true"><span></span></div>
        <header class="settings-heading"><div><p class="eyebrow">NEXORA 3D</p><h2 id="settings-heading">${t("settings")}</h2></div><button class="icon-button" type="button" data-action="close-settings" aria-label="${t("closeSettings")}">${t("close")}</button></header>
        <div class="settings-content">
          <section class="settings-section" aria-labelledby="theme-heading"><h3 id="theme-heading">${t("theme")}</h3><div class="theme-options" role="group" aria-label="${t("theme")}">${themeIds.map((theme) => `<button class="theme-option ${activeTheme === theme ? "is-active" : ""}" type="button" data-action="set-theme" data-theme="${theme}" aria-pressed="${activeTheme === theme}"><span class="theme-swatch swatch-${theme}" aria-hidden="true"></span><span>${themeNames[activeLocale][theme]}</span>${activeTheme === theme ? `<span class="theme-check">${icons.check}</span>` : ""}</button>`).join("")}</div></section>
          <section class="settings-section" aria-labelledby="language-heading"><h3 id="language-heading">${t("language")}</h3><div class="segmented-options" role="group" aria-label="${t("language")}"><button type="button" data-action="set-locale" data-locale="ar" aria-pressed="${activeLocale === "ar"}">${t("arabic")}</button><button type="button" data-action="set-locale" data-locale="en" aria-pressed="${activeLocale === "en"}">${t("english")}</button></div></section>
          ${renderAiBridgeSettingsSection(route)}
          ${renderConverterServiceSection()}
          ${renderInstallSection()}
          ${renderFullscreenSection()}
          <section class="settings-section performance-section" aria-labelledby="performance-heading"><h3 id="performance-heading">${t("performance")}</h3><dl class="performance-list"><div><dt>${t("fps")}</dt><dd data-render-stat="fps">${numberFormat(viewportMetrics.fps)}</dd></div><div><dt>${t("drawCalls")}</dt><dd data-render-stat="draw-calls">${numberFormat(viewportMetrics.drawCalls)}</dd></div><div><dt>${t("renderTime")}</dt><dd><span data-render-stat="render-ms">${viewportMetrics.renderMs.toFixed(1)}</span> ms</dd></div><div><dt>${t("resolution")}</dt><dd data-render-stat="resolution">${viewportMetrics.width > 0 ? `${numberFormat(viewportMetrics.width)} × ${numberFormat(viewportMetrics.height)}` : "—"}</dd></div></dl></section>
          <section class="settings-section" aria-labelledby="level-heading"><h3 id="level-heading">${t("levelDetails")}</h3>${selectedLevel ? `<div class="readonly-level-heading">${levelBadge(selectedLevel)}</div>${levelInfo(selectedLevel)}` : `<p class="settings-note">${t("chooseLevelFirst")}</p>`}</section>
          <section class="settings-section license-section" aria-labelledby="license-heading"><h3 id="license-heading">${t("licenseLinks")}</h3><a href="https://github.com/aelm6068-source/mcp-nexora-ai-model3d/blob/main/LICENSE" target="_blank" rel="noreferrer">${t("license")}</a><a href="https://github.com/aelm6068-source/mcp-nexora-ai-model3d/blob/main/CONTRIBUTING.md" target="_blank" rel="noreferrer">${t("contributing")}</a></section>
          <footer class="settings-version"><button type="button" data-action="version-tap" aria-label="${t("debugVersion")}">${t("debugVersion")}</button><span class="build-id">${t("buildLabel")} ${escapeHtml(__BUILD_COMMIT__)} · ${escapeHtml(__BUILD_DATE__)}</span></footer>
        </div>
      </section>
    </div>`;
}

function formatAiBridgeExpiry(expiresAt: number): string {
  return new Intl.DateTimeFormat(activeLocale === "ar" ? "ar-EG" : "en-US", { dateStyle: "medium", timeStyle: "short", numberingSystem: "latn" }).format(new Date(expiresAt));
}

function renderAiBridgeActivity(): string {
  if (aiBridgeStatus.activity.length === 0) return `<p class="ai-bridge-empty">${bridgeT("bridgeNoActivity")}</p>`;
  return `<ol class="ai-bridge-activity-list">${aiBridgeStatus.activity.slice(0, 5).map((item) => {
    const time = new Date(Number.isFinite(item.at) ? item.at : 0);
    return `<li class="${item.success ? "is-success" : "is-error"}"><code>${escapeHtml(item.operation)}</code><time datetime="${time.toISOString()}">${escapeHtml(time.toLocaleTimeString(activeLocale === "ar" ? "ar-EG" : "en-US", { hour: "2-digit", minute: "2-digit", numberingSystem: "latn" }))}</time><span>${item.success ? bridgeT("bridgeSucceeded") : bridgeT("bridgeFailed")}</span></li>`;
  }).join("")}</ol>`;
}

function renderAiBridgeSettingsSection(route: Route): string {
  const hasActiveDesign = hasReadyAiBridgeDesign(route);
  const session = aiBridgeSession;
  const secretUrl = session ? aiBridgeClient.getMcpUrl(session) : "";
  const bearerEndpoint = session ? `${DEFAULT_BRIDGE_ORIGIN}/mcp/${session.id}` : "";
  const statusClass = aiBridgeConnectionState === "connected" ? "is-connected" : aiBridgeConnectionState === "connecting" ? "is-connecting" : "is-disconnected";
  const statusText = aiBridgeConnectionState === "connected"
    ? bridgeT("bridgeStatusConnected")
    : aiBridgeConnectionState === "connecting" ? bridgeT("bridgeStatusConnecting") : bridgeT("bridgeStatusDisconnected");
  const aiText = aiBridgeRequestCount > 0 || aiBridgeStatus.aiActive ? bridgeT("bridgeAiActive") : bridgeT("bridgeAiIdle");
  const notice = aiBridgeNotice ? bridgeT(aiBridgeNotice) : aiBridgeAutoRenewing ? bridgeT("bridgeAutoRenewing") : "";
  const controls = session
    ? `<div class="ai-bridge-session-controls">
        <dl class="ai-bridge-session-info"><div><dt>${bridgeT("bridgeExpires")}</dt><dd><time datetime="${new Date(session.expiresAt).toISOString()}">${escapeHtml(formatAiBridgeExpiry(session.expiresAt))}</time></dd></div></dl>
        <p class="ai-bridge-auto-renew">${bridgeT("bridgeAutoRenew")}</p>
        <div class="ai-bridge-secret-block"><p>${bridgeT("bridgeLinkLabel")}</p>${aiBridgeRevealLink ? `<code class="ai-bridge-secret-value" dir="ltr">${escapeHtml(secretUrl)}</code>` : `<p class="ai-bridge-secret-hidden" aria-live="polite">${bridgeT("bridgeShowLink")}</p>`}<div class="ai-bridge-button-row"><button class="button-secondary" type="button" data-action="toggle-ai-bridge-link">${aiBridgeRevealLink ? bridgeT("bridgeHideLink") : bridgeT("bridgeShowLink")}</button><button class="button-secondary" type="button" data-action="copy-ai-bridge-url">${bridgeT("bridgeCopyLink")}</button></div></div>
        <div class="ai-bridge-secret-block"><button class="button-secondary" type="button" data-action="toggle-ai-bridge-bearer">${aiBridgeRevealBearer ? bridgeT("bridgeHideHeader") : bridgeT("bridgeShowHeader")}</button>${aiBridgeRevealBearer ? `<p>${bridgeT("bridgeEndpointLabel")}</p><code class="ai-bridge-secret-value" dir="ltr">${escapeHtml(bearerEndpoint)}</code><button class="button-secondary" type="button" data-action="copy-ai-bridge-endpoint">${bridgeT("bridgeCopyEndpoint")}</button><p>${bridgeT("bridgeHeaderLabel")}</p><code class="ai-bridge-secret-value" dir="ltr">Authorization: Bearer ${escapeHtml(session.secret)}</code><button class="button-secondary" type="button" data-action="copy-ai-bridge-header">${bridgeT("bridgeCopyHeader")}</button>` : ""}</div>
        <p class="ai-bridge-warning" role="note">${bridgeT("bridgeWarning")}</p>
        <p class="ai-bridge-hint">${bridgeT("bridgeClientHint")}</p>
        <div class="ai-bridge-button-row"><button class="button-secondary" type="button" data-action="renew-ai-bridge-session" ${aiBridgeBusy ? "disabled" : ""}>${bridgeT("bridgeRenew")}</button><button class="button-danger" type="button" data-action="revoke-ai-bridge-session" ${aiBridgeBusy ? "disabled" : ""}>${bridgeT("bridgeRevoke")}</button></div>
        <h4>${bridgeT("bridgeActivity")}</h4><div id="ai-bridge-activity">${renderAiBridgeActivity()}</div>
      </div>`
    : `<p class="ai-bridge-hint">${bridgeT("bridgeDescription")}</p>${!hasActiveDesign ? `<p class="ai-bridge-open-design">${bridgeT("bridgeOpenDesign")}</p>` : ""}<button class="button-primary" type="button" data-action="create-ai-bridge-session" ${aiBridgeBusy || !hasActiveDesign ? "disabled" : ""}>${aiBridgeBusy ? bridgeT("bridgeBusy") : bridgeT("bridgeCreate")}</button>`;
  return `<section class="settings-section ai-bridge-section" aria-labelledby="ai-bridge-heading"><div class="ai-bridge-heading-row"><div><h3 id="ai-bridge-heading">${bridgeT("bridgeTitle")}</h3><p class="ai-bridge-status ${statusClass}" id="ai-bridge-connection-status" role="status">${statusText}</p><p class="ai-bridge-ai-status" id="ai-bridge-ai-status" role="status">${aiText}</p></div><button class="button-secondary" type="button" data-action="toggle-ai-bridge" aria-expanded="${aiBridgeExpanded}" aria-label="${aiBridgeExpanded ? bridgeT("bridgeCollapse") : bridgeT("bridgeExpand")}">${aiBridgeExpanded ? bridgeT("bridgeCollapse") : bridgeT("bridgeManage")}</button></div>${aiBridgeExpanded ? `<div class="ai-bridge-controls">${controls}<p class="ai-bridge-notice" id="ai-bridge-notice" role="status" aria-live="polite">${escapeHtml(notice)}</p><a class="ai-bridge-help" href="/ai/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${bridgeT("bridgeHelp")}</a></div>` : ""}</section>`;
}

function getElementSelector(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;
  while (current && current !== document.body && parts.length < 6) {
    const tagName = current.tagName.toLowerCase();
    const id = current.id ? `#${CSS.escape(current.id)}` : "";
    const classes = Array.from(current.classList).slice(0, 3).map((className) => `.${CSS.escape(className)}`).join("");
    const siblings = current.parentElement ? Array.from(current.parentElement.children).filter((sibling) => sibling.tagName === current?.tagName) : [];
    const position = siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(current) + 1})` : "";
    parts.unshift(`${tagName}${id}${classes}${position}`);
    if (id) break;
    current = current.parentElement;
  }
  return parts.join(" > ") || "body";
}

function getViewportDiagnostics(): string {
  const visual = window.visualViewport;
  const viewportMeta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const offenders = Array.from(document.querySelectorAll<HTMLElement>("body *"))
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter(({ element, rect }) => {
      const style = window.getComputedStyle(element);
      if (element.closest(".debug-panel-backdrop")) return false;
      return rect.width > 0 && style.display !== "none" && style.visibility !== "hidden"
        && (rect.right > window.innerWidth + 1 || rect.left < -1 || element.scrollWidth > element.clientWidth + 1);
    })
    .slice(0, 5)
    .map(({ element, rect }) => `- ${getElementSelector(element)} (left=${rect.left.toFixed(2)}, right=${rect.right.toFixed(2)}, client=${element.clientWidth}, scroll=${element.scrollWidth})`);

  return [
    `window.innerWidth: ${window.innerWidth}`,
    `window.innerHeight: ${window.innerHeight}`,
    `visualViewport.width: ${visual?.width ?? "unsupported"}`,
    `visualViewport.height: ${visual?.height ?? "unsupported"}`,
    `visualViewport.scale: ${visual?.scale ?? "unsupported"}`,
    `visualViewport.offsetLeft: ${visual?.offsetLeft ?? "unsupported"}`,
    `document.documentElement.scrollWidth: ${document.documentElement.scrollWidth}`,
    `document.documentElement.clientWidth: ${document.documentElement.clientWidth}`,
    `devicePixelRatio: ${window.devicePixelRatio}`,
    `screen.width: ${window.screen.width}`,
    `screen.height: ${window.screen.height}`,
    `meta[name=viewport].content: ${viewportMeta?.content ?? "missing"}`,
    "first 5 elements beyond the viewport or wider than their container:",
    ...(offenders.length > 0 ? offenders : [`- ${t("debugNoOverflow")}`]),
  ].join("\n");
}

function renderDebugPanel(): string {
  if (!debugPanelOpen) return "";
  const copyStatus = debugCopyStatus === "copied" ? t("debugCopied") : debugCopyStatus === "failed" ? t("debugCopyFailed") : "";
  return `<div class="debug-panel-backdrop"><section class="debug-panel" role="dialog" aria-modal="true" aria-labelledby="debug-heading"><header class="debug-panel-heading"><h2 id="debug-heading">${t("debugTitle")}</h2><button class="icon-button" type="button" data-action="close-debug" aria-label="${t("debugClose")}">${t("close")}</button></header><pre class="debug-report" id="debug-report">${escapeHtml(getViewportDiagnostics())}</pre><div class="debug-panel-actions"><button class="button-primary" type="button" data-action="copy-debug">${t("debugCopy")}</button><span class="debug-copy-status" role="status" aria-live="polite">${copyStatus}</span></div></section></div>`;
}

async function copyDebugReport(): Promise<void> {
  const report = getViewportDiagnostics();
  try {
    await navigator.clipboard.writeText(report);
    debugCopyStatus = "copied";
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = report;
    textarea.setAttribute("readonly", "");
    textarea.className = "debug-copy-fallback";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    debugCopyStatus = copied ? "copied" : "failed";
  }
  render();
  focusAfterRender('[data-action="copy-debug"]');
}

function render(force = false): void {
  const activeProjectNameInput = app?.querySelector<HTMLInputElement>("#project-name");
  if (!force && (projectNameCompositionActive || document.activeElement === activeProjectNameInput)) {
    renderAfterComposition = true;
    return;
  }
  renderAfterComposition = false;
  const appRoot = app;
  if (!appRoot) return;
  const route = getRoute();
  if (route.kind === "design") {
    const project = getProject(route.id);
    if (project) ensureDesignSession(project);
  }
  const shouldMountViewport = route.kind === "design" && getProject(route.id) !== undefined;
  if (!shouldMountViewport) disposeLoadedDesignViewport();
  document.documentElement.dataset.theme = activeTheme;
  document.documentElement.lang = activeLocale;
  document.documentElement.dir = activeLocale === "ar" ? "rtl" : "ltr";
  document.title = `${getRouteTitle(route)} — ${copy[activeLocale].documentTitle.split(" — ")[0]}`;

  let screen = "";
  if (route.kind === "projects") {
    screen = renderProjectsScreen();
  } else if (route.kind === "new") {
    screen = renderNewProjectScreen();
  } else if (route.kind === "docs") {
    screen = renderCommandDocumentationScreen();
  } else if (route.kind === "design") {
    const project = getProject(route.id);
    screen = project ? renderDesignScreen(project) : renderMissingProjectScreen(route);
  } else {
    screen = renderMissingProjectScreen(route);
  }

  const headerProjectName = route.kind === "design" ? getProject(route.id)?.name ?? t("design") : getRouteTitle(route);
  appRoot.innerHTML = `
    <div class="app-shell${route.kind === "design" ? " is-design" : ""}">
      ${renderUpdateBanner()}
      <header class="topbar">
        <a class="brand" href="#/projects" aria-label="${t("brandLabel")}"><span class="brand-mark" aria-hidden="true">${icons.facet}</span><span class="brand-wordmark"><strong>NEXORA</strong><span>3D</span></span></a>
        <div class="topbar-title" title="${escapeHtml(headerProjectName)}">${escapeHtml(headerProjectName)}</div>
        <div class="topbar-actions">
          <button class="icon-button settings-trigger" type="button" data-action="open-settings" aria-label="${t("settings")}" aria-haspopup="dialog">${icons.gear}</button>
        </div>
      </header>
      ${screen}
      ${renderSettingsPanel(route)}
      ${renderExportDialog()}
      ${renderDebugPanel()}
      <div class="visually-hidden" id="live-region" aria-live="polite" aria-atomic="true"></div>
    </div>`;
  const projectNameInput = appRoot.querySelector<HTMLInputElement>("#project-name");
  if (projectNameInput) projectNameInput.value = draftProjectName;
  const viewportHost = appRoot.querySelector<HTMLElement>(".viewport-host");
  if (shouldMountViewport && viewportHost) mountCurrentDesignViewport();
  if (route.kind === "docs") mountCommandDocumentation();
}

function setProjectNameError(input: HTMLInputElement, error: "required" | "tooLong" | null): void {
  projectNameError = error;
  const message = error === "required" ? t("projectNameRequired") : error === "tooLong" ? t("projectNameTooLong") : "";
  input.setCustomValidity(message);
  input.setAttribute("aria-invalid", String(error !== null));
  const errorElement = app?.querySelector<HTMLElement>("#project-name-error");
  if (errorElement) {
    errorElement.textContent = message;
    errorElement.hidden = error === null;
  }
}

function focusAfterRender(selector: string): void {
  window.requestAnimationFrame(() => app?.querySelector<HTMLElement>(selector)?.focus());
}

app.addEventListener("click", (event: MouseEvent) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (moreToolsOpen && !target.closest(".design-actions-menu") && !target.closest('[data-action="toggle-more-tools"]')) {
    moreToolsOpen = false;
    render();
  }
  const backdrop = target.closest<HTMLDivElement>("#settings-backdrop");
  if (backdrop && target === backdrop) {
    setSettingsOpen(false);
    render();
    focusAfterRender('[data-action="open-settings"]');
    return;
  }
  const glbBackdrop = target.closest<HTMLElement>(".glb-import-backdrop");
  if (glbBackdrop && target === glbBackdrop && !glbImportPending) {
    glbImportDialogOpen = false;
    selectedGlbFile = null;
    glbUrlDraft = "";
    glbImportStatus = "";
    glbImportError = "";
    void discardPreparedGlb();
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
    return;
  }
  const exportBackdrop = target.closest<HTMLElement>(".export-backdrop");
  if (exportBackdrop && target === exportBackdrop && !exportPending) {
    exportDialogOpen = false;
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
    return;
  }
  const commandBackdrop = target.closest<HTMLElement>(".command-console-backdrop");
  if (commandBackdrop && target === commandBackdrop) {
    commandConsoleOpen = false;
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
    return;
  }

  const control = target.closest<HTMLElement>("[data-action]");
  if (!control) return;
  const action = control.dataset.action;

  if (action === "open-settings") {
    moreToolsOpen = false;
    setSettingsOpen(true);
    render();
    focusAfterRender('[data-action="close-settings"]');
  } else if (action === "delete-cloud-copy") {
    void deleteCloudCopy();
  } else if (action === "open-ai-bridge-settings") {
    moreToolsOpen = false;
    aiBridgeExpanded = true;
    setSettingsOpen(true);
    render();
    focusAfterRender("#ai-bridge-heading");
  } else if (action === "toggle-ai-bridge") {
    aiBridgeExpanded = !aiBridgeExpanded;
    render();
    if (aiBridgeExpanded) void refreshAiBridgeStatus();
  } else if (action === "create-ai-bridge-session") {
    void createAiBridgeSession();
  } else if (action === "toggle-ai-bridge-link") {
    aiBridgeRevealLink = !aiBridgeRevealLink;
    render();
    focusAfterRender('[data-action="toggle-ai-bridge-link"]');
  } else if (action === "toggle-ai-bridge-bearer") {
    aiBridgeRevealBearer = !aiBridgeRevealBearer;
    render();
    focusAfterRender('[data-action="toggle-ai-bridge-bearer"]');
  } else if (action === "copy-ai-bridge-url" && aiBridgeSession) {
    void copyAiBridgeText(aiBridgeClient.getMcpUrl(aiBridgeSession));
  } else if (action === "copy-ai-bridge-endpoint" && aiBridgeSession) {
    void copyAiBridgeText(`${DEFAULT_BRIDGE_ORIGIN}/mcp/${aiBridgeSession.id}`);
  } else if (action === "copy-ai-bridge-header" && aiBridgeSession) {
    void copyAiBridgeText(`Authorization: Bearer ${aiBridgeSession.secret}`);
  } else if (action === "renew-ai-bridge-session") {
    void renewAiBridgeSession(false);
  } else if (action === "revoke-ai-bridge-session") {
    void revokeAiBridgeSession();
  } else if (action === "toggle-fullscreen") {
    void toggleFullscreen();
  } else if (action === "toggle-more-tools") {
    moreToolsOpen = !moreToolsOpen;
    render();
    focusAfterRender(moreToolsOpen ? "#design-actions-menu .toolbar-action-button" : '[data-action="toggle-more-tools"]');
  } else if (action === "install-app") {
    void promptToInstall();
  } else if (action === "apply-update") {
    applyAvailableUpdate();
  } else if (action === "version-tap") {
    versionTapCount += 1;
    if (versionTapCount >= 5) {
      debugPanelOpen = true;
      debugCopyStatus = null;
      render();
      focusAfterRender('[data-action="copy-debug"]');
    }
  } else if (action === "close-debug") {
    debugPanelOpen = false;
    debugCopyStatus = null;
    render();
    focusAfterRender('[data-action="version-tap"]');
  } else if (action === "copy-debug") {
    void copyDebugReport();
  } else if (action === "close-settings") {
    setSettingsOpen(false);
    render();
    focusAfterRender('[data-action="open-settings"]');
  } else if (action === "open-command-console") {
    moreToolsOpen = false;
    commandConsoleOpen = true;
    commandConsoleFeedback = "";
    render();
    focusAfterRender("#command-json");
  } else if (action === "close-command-console") {
    commandConsoleOpen = false;
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
  } else if (action === "import-glb") {
    moreToolsOpen = false;
    glbImportDialogOpen = true;
    selectedGlbFile = null;
    glbUrlDraft = "";
    glbImportStatus = "";
    glbImportError = "";
    void discardPreparedGlb();
    render();
    focusAfterRender("#glb-url");
  } else if (action === "close-glb-import") {
    if (glbImportPending) return;
    glbImportDialogOpen = false;
    selectedGlbFile = null;
    glbUrlDraft = "";
    glbImportStatus = "";
    glbImportError = "";
    void discardPreparedGlb();
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
  } else if (action === "close-export") {
    if (exportPending) return;
    exportDialogOpen = false;
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
  } else if (action === "retry-export") {
    void exportCurrentDesign();
  } else if (action === "save-converter-url") {
    const input = app.querySelector<HTMLInputElement>("#converter-service-url");
    const apiKeyInput = app.querySelector<HTMLInputElement>("#converter-api-key");
    const normalized = normalizeConverterServiceUrl(input?.value ?? "");
    const apiKey = apiKeyInput?.value.trim() ?? "";
    if (normalized === null) {
      converterSettingsStatus = t("converterServiceInvalid");
      const status = app.querySelector<HTMLElement>(".converter-settings-status");
      if (status) status.textContent = converterSettingsStatus;
      return;
    }
    if (!storeValue(converterApiKeyStorageKey, apiKey)) {
      converterSettingsStatus = t("localSaveFailed");
      const status = app.querySelector<HTMLElement>(".converter-settings-status");
      if (status) status.textContent = converterSettingsStatus;
      return;
    }
    if (!storeValue(converterUrlStorageKey, normalized)) {
      converterSettingsStatus = t("localSaveFailed");
      const status = app.querySelector<HTMLElement>(".converter-settings-status");
      if (status) status.textContent = converterSettingsStatus;
      return;
    }
    converterServiceUrl = normalized;
    converterApiKey = apiKey;
    converterSettingsStatus = t("converterServiceSaved");
    exportJobId = null;
    render();
    focusAfterRender('[data-action="save-converter-url"]');
  } else if (action === "analyze-glb" || action === "load-glb-url") {
    if (action === "load-glb-url") selectedGlbFile = null;
    void analyzeGlbSource();
  } else if (action === "confirm-glb-import") {
    void confirmGlbImport();
  } else if (action === "choose-reference") {
    moreToolsOpen = false;
    render();
    app.querySelector<HTMLInputElement>("#reference-file")?.click();
  } else if (action === "open-reference-panel") {
    moreToolsOpen = false;
    referencePanelOpen = true;
    render();
    focusAfterRender('[data-action="choose-reference"]');
  } else if (action === "toggle-reference") {
    if (storedReferenceImage) {
      referenceOpen = !referenceOpen;
      render();
    }
  } else if (action === "remove-reference") {
    void removeReferenceImage();
  } else if (action === "compare-reference") {
    runEditorCommand({
      command: "compare_to_reference",
      angle: referenceCompareAngle,
      search_best_view: referenceSearchBestView,
      background_tolerance: referenceBackgroundTolerance,
    }, "user");
  } else if (action === "capture-views") {
    startCaptureViews();
  } else if (action === "clear-capture") {
    captureResult = null;
    captureError = "";
    render();
  } else if (action === "download-capture-json") {
    downloadCaptureJson();
  } else if (action === "set-tool") {
    const tool = control.dataset.tool;
    if (tool === "select" || tool === "move" || tool === "rotate" || tool === "scale") {
      activeTool = tool;
      render();
      focusAfterRender(`[data-action="set-tool"][data-tool="${tool}"]`);
    }
  } else if (action === "select-object") {
    const id = control.dataset.objectId;
    if (id && activeEngine?.getScene().objects.some((object) => object.id === id)) {
      selectedObjectId = id;
      activeInspectorTab = "properties";
      render();
    }
  } else if (action === "toggle-object-visibility") {
    const id = control.dataset.objectId;
    if (id && activeEngine?.getScene().objects.some((object) => object.id === id)) {
      referenceComparisonRequestId += 1;
      referenceComparisonResult = null;
      referenceComparisonPending = false;
      referenceComparisonError = "";
      if (hiddenObjectIds.has(id)) hiddenObjectIds.delete(id);
      else hiddenObjectIds.add(id);
      if (hiddenObjectIds.has(selectedObjectId ?? "")) selectedObjectId = null;
      persistActiveDesign();
      render();
    }
  } else if (action === "delete-object") {
    const id = control.dataset.objectId;
    if (id) runEditorCommand({ command: "delete", id }, "user");
  } else if (action === "undo-command") {
    runHistoryAction("undo");
  } else if (action === "redo-command") {
    runHistoryAction("redo");
  } else if (action === "export-glb") {
    moreToolsOpen = false;
    openExportDialog();
  } else if (action === "cycle-inspector-state") {
    inspectorDrawerState = inspectorDrawerState === "half" ? "full" : inspectorDrawerState === "full" ? "collapsed" : "half";
    render();
    focusAfterRender('[data-action="cycle-inspector-state"]');
  } else if (action === "set-theme") {
    const theme = control.dataset.theme;
    if (themeIds.includes(theme as ThemeId)) {
      activeTheme = theme as ThemeId;
      storeValue("nexora-theme", activeTheme);
      render();
      focusAfterRender(`[data-action="set-theme"][data-theme="${activeTheme}"]`);
    }
  } else if (action === "set-locale") {
    const locale = control.dataset.locale;
    if (locale === "ar" || locale === "en") {
      activeLocale = locale;
      storeValue("nexora-locale", activeLocale);
      render();
      focusAfterRender(`[data-action="set-locale"][data-locale="${activeLocale}"]`);
    }
  } else if (action === "select-inspector") {
    const tab = control.dataset.tab;
    if (tab === "scene" || tab === "properties") {
      activeInspectorTab = tab;
      if (inspectorDrawerState === "collapsed") inspectorDrawerState = "half";
      render();
      focusAfterRender(`[data-action="select-inspector"][data-tab="${tab}"]`);
    }
  } else if (action === "request-delete") {
    pendingDeleteId = control.dataset.projectId ?? null;
    render();
    focusAfterRender('[data-action="confirm-delete"]');
  } else if (action === "cancel-delete") {
    pendingDeleteId = null;
    render();
    focusAfterRender('[data-action="request-delete"]');
  } else if (action === "confirm-delete") {
    const projectId = control.dataset.projectId;
    if (projectId) {
      projects = projects.filter((project) => project.id !== projectId);
      void deleteStoredDesign(projectId).catch(() => undefined);
      void deleteStoredAssets(projectId).catch(() => undefined);
      void deleteStoredReference(projectId).catch(() => undefined);
      if (activeDesignId === projectId) {
        revokeReferenceObjectUrl();
        storedReferenceImage = null;
        storedReferenceImages = [];
        referenceOpen = false;
      }
      pendingDeleteId = null;
      saveProjects();
      render();
      const liveRegion = app.querySelector<HTMLDivElement>("#live-region");
      if (liveRegion) liveRegion.textContent = activeLocale === "ar" ? "تم حذف المشروع." : "Project deleted.";
      focusAfterRender('[href="#/new"]');
    }
  }
});

app.addEventListener("input", (event: Event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === "reference-opacity") {
    referenceOpacity = target.valueAsNumber;
    const image = app.querySelector<HTMLImageElement>(".reference-overlay img");
    if (image) image.style.opacity = String(referenceOpacity);
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "reference-compare-tolerance") {
    referenceBackgroundTolerance = target.valueAsNumber;
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "capture-width") {
    captureWidth = target.valueAsNumber;
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "capture-height") {
    captureHeight = target.valueAsNumber;
    return;
  }
  if (target instanceof HTMLTextAreaElement && target.id === "command-json") {
    commandConsoleDraft = target.value;
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "glb-url") {
    glbUrlDraft = target.value;
    selectedGlbFile = null;
    const fileInput = app.querySelector<HTMLInputElement>("#glb-file");
    if (fileInput) fileInput.value = "";
    if (glbImportError || glbImportStatus || preparedGlb) {
      glbImportError = "";
      glbImportStatus = "";
      void discardPreparedGlb();
    }
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "glb-max-dimension") {
    glbMaxDimensionMeters = target.valueAsNumber;
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "project-name") {
    draftProjectName = target.value;
    if (event instanceof InputEvent && event.isComposing) {
      projectNameCompositionActive = true;
    } else if (projectNameCompositionActive) {
      projectNameCompositionActive = false;
      if (renderAfterComposition) {
        renderAfterComposition = false;
        window.requestAnimationFrame(() => render(true));
      }
    }
    if (!projectNameCompositionActive && projectNameError !== null) {
      const trimmed = target.value.trim();
      const error = trimmed.length === 0 ? "required" : Array.from(trimmed).length > 60 ? "tooLong" : null;
      setProjectNameError(target, error);
    }
  }
});

app.addEventListener("dragover", (event: DragEvent) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const zone = target.closest<HTMLElement>("[data-glb-drop-zone]");
  if (!zone || !event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  zone.classList.add("is-dragging");
});

app.addEventListener("dragleave", (event: DragEvent) => {
  const target = event.target;
  if (target instanceof Element) target.closest<HTMLElement>("[data-glb-drop-zone]")?.classList.remove("is-dragging");
});

app.addEventListener("drop", (event: DragEvent) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const zone = target.closest<HTMLElement>("[data-glb-drop-zone]");
  if (!zone) return;
  event.preventDefault();
  zone.classList.remove("is-dragging");
  const file = event.dataTransfer?.files[0];
  if (!file) return;
  selectedGlbFile = file;
  glbUrlDraft = "";
  glbImportStatus = "";
  glbImportError = file.name.toLowerCase().endsWith(".glb") ? "" : t("invalidGlbType");
  void discardPreparedGlb();
  render();
});

app.addEventListener("compositionstart", (event: CompositionEvent) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === "project-name") {
    projectNameCompositionActive = true;
  }
});

app.addEventListener("compositionend", (event: CompositionEvent) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.id !== "project-name") return;
  draftProjectName = target.value;
  projectNameCompositionActive = false;
  if (projectNameError !== null) {
    const trimmed = target.value.trim();
    const error = trimmed.length === 0 ? "required" : Array.from(trimmed).length > 60 ? "tooLong" : null;
    setProjectNameError(target, error);
  }
  if (renderAfterComposition) {
    renderAfterComposition = false;
    window.requestAnimationFrame(() => render(true));
  }
});

app.addEventListener("focusout", (event: FocusEvent) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === "project-name") {
    projectNameCompositionActive = false;
    if (renderAfterComposition) {
      renderAfterComposition = false;
      window.requestAnimationFrame(() => render(true));
    }
  }
});

app.addEventListener("change", (event: Event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === "reference-file") {
    const file = target.files?.[0];
    target.value = "";
    if (file) void saveReferenceImage(file, selectedReferenceView);
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === "reference-view") {
    if (captureViewAngles.includes(target.value as (typeof captureViewAngles)[number])) {
      selectReferenceView(target.value as (typeof captureViewAngles)[number]);
      referenceComparisonResult = null;
      referenceComparisonRequestId += 1;
      render();
    }
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === "reference-compare-angle") {
    if (captureViewAngles.includes(target.value as (typeof captureViewAngles)[number])) referenceCompareAngle = target.value as (typeof captureViewAngles)[number];
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "reference-compare-best") {
    referenceSearchBestView = target.checked;
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === "capture-target") {
    captureTarget = target.value === "selected" ? "selected" : "scene";
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === "capture-format") {
    captureFormat = target.value === "jpeg" ? "jpeg" : "png";
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "capture-contact-sheet") {
    captureContactSheet = target.checked;
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "capture-overlay-reference") {
    captureOverlayReference = target.checked;
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "capture-grid") {
    captureGrid = target.checked;
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.captureView) {
    if (target.checked) selectedCaptureViews.add(target.dataset.captureView);
    else selectedCaptureViews.delete(target.dataset.captureView);
    const button = app.querySelector<HTMLButtonElement>('[data-action="capture-views"]');
    if (button) button.disabled = capturePending || selectedCaptureViews.size === 0;
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "glb-file") {
    selectedGlbFile = target.files?.[0] ?? null;
    if (selectedGlbFile) {
      glbUrlDraft = "";
      glbImportError = "";
      glbImportStatus = "";
      void discardPreparedGlb();
    }
    render();
    return;
  }
  if (target instanceof HTMLSelectElement && target.id === "glb-optimize") {
    glbOptimizeMode = target.value === "off" ? "off" : "auto";
    return;
  }
  if (target instanceof HTMLInputElement && target.id === "glb-max-dimension") {
    const value = target.valueAsNumber;
    if (Number.isFinite(value) && value >= 0.1 && value <= 100) glbMaxDimensionMeters = value;
    return;
  }
  if (target instanceof HTMLInputElement && (target.dataset.objectNameId || target.dataset.transformField || target.dataset.materialField)) {
    commitObjectPropertyChange(target);
    return;
  }
  if (target instanceof HTMLInputElement && target.name === "project-level" && qualityLevels.includes(target.value as QualityLevel)) {
    draftProjectLevel = target.value as QualityLevel;
    render();
    focusAfterRender(`#level-${draftProjectLevel}`);
  }
});

app.addEventListener("submit", (event: SubmitEvent) => {
  const target = event.target;
  if (!(target instanceof HTMLFormElement)) return;
  if (target.id === "export-form") {
    event.preventDefault();
    void exportCurrentDesign();
    return;
  }
  if (target.id === "glb-import-form") {
    event.preventDefault();
    void analyzeGlbSource();
    return;
  }
  if (target.id === "command-console-form") {
    event.preventDefault();
    try {
      const input: unknown = JSON.parse(commandConsoleDraft);
      runEditorCommand(input, "console");
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      commandConsoleFeedback = detail ? `${t("invalidJson")}: ${detail}` : t("invalidJson");
      addActivity("invalid JSON", "console", false);
      render();
      focusAfterRender("#command-json");
    }
    return;
  }
  if (target.id !== "project-form") return;
  event.preventDefault();
  const input = target.querySelector<HTMLInputElement>("#project-name");
  const name = input?.value.trim() ?? "";
  const error = name.length === 0 ? "required" : Array.from(name).length > 60 ? "tooLong" : null;
  if (!input || error !== null) {
    if (input) setProjectNameError(input, error);
    input?.reportValidity();
    return;
  }
  input.value = name;
  setProjectNameError(input, null);
  const timestamp = new Date().toISOString();
  const id = typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const project: Project = { id, name, level: draftProjectLevel, createdAt: timestamp, updatedAt: timestamp };
  projects = [project, ...projects];
  saveProjects();
  activeDesignId = id;
  activeEngine = new CommandEngine(project.level);
  selectedObjectId = null;
  hiddenObjectIds = new Set();
  activityLog = [];
  activeTool = "select";
  persistenceWarning = false;
  designLoadInProgress = null;
  persistActiveDesign();
  draftProjectName = "";
  projectNameError = null;
  setSettingsOpen(false);
  window.location.hash = `/design/${encodeURIComponent(id)}`;
});

window.addEventListener("hashchange", () => {
  setSettingsOpen(false);
  exportDialogOpen = false;
  commandConsoleOpen = false;
  glbImportDialogOpen = false;
  selectedGlbFile = null;
  glbUrlDraft = "";
  glbImportStatus = "";
  glbImportError = "";
  void discardPreparedGlb();
  pendingDeleteId = null;
  render();
  const root = document.documentElement;
  const previousScrollBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    root.style.scrollBehavior = previousScrollBehavior;
  }));
});

document.addEventListener("keydown", (event: KeyboardEvent) => {
  if (moreToolsOpen && event.key === "Escape") {
    event.preventDefault();
    moreToolsOpen = false;
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
    return;
  }
  if (glbImportDialogOpen && event.key === "Escape" && !glbImportPending) {
    event.preventDefault();
    glbImportDialogOpen = false;
    selectedGlbFile = null;
    glbUrlDraft = "";
    glbImportStatus = "";
    glbImportError = "";
    void discardPreparedGlb();
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
    return;
  }
  if (glbImportDialogOpen && event.key === "Tab") {
    const panel = app?.querySelector<HTMLElement>(".glb-import-panel");
    const focusable = panel ? Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')) : [];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
    return;
  }
  if (debugPanelOpen && event.key === "Escape") {
    event.preventDefault();
    debugPanelOpen = false;
    debugCopyStatus = null;
    render();
    focusAfterRender('[data-action="version-tap"]');
    return;
  }
  if (debugPanelOpen && event.key === "Tab") {
    const panel = app?.querySelector<HTMLElement>(".debug-panel");
    const focusable = panel ? Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled])')) : [];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
    return;
  }
  if (exportDialogOpen && event.key === "Escape" && !exportPending) {
    event.preventDefault();
    exportDialogOpen = false;
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
    return;
  }
  if (exportDialogOpen && event.key === "Tab") {
    const panel = app?.querySelector<HTMLElement>(".export-panel");
    const focusable = panel ? Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled])')) : [];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
    return;
  }
  if (commandConsoleOpen && event.key === "Escape") {
    event.preventDefault();
    commandConsoleOpen = false;
    render();
    focusAfterRender('[data-action="toggle-more-tools"]');
    return;
  }
  if (commandConsoleOpen && event.key === "Tab") {
    const panel = app?.querySelector<HTMLElement>(".command-console-panel");
    const focusable = panel ? Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), input:not([disabled])')) : [];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
    return;
  }
  if (!settingsOpen) return;
  if (event.key === "Escape") {
    event.preventDefault();
    setSettingsOpen(false);
    render();
    focusAfterRender('[data-action="open-settings"]');
    return;
  }
  if (event.key !== "Tab") return;
  const panel = app?.querySelector<HTMLElement>(".settings-panel");
  const focusable = panel ? Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled])')) : [];
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
});

function aiBridgeConnectionText(): string {
  if (aiBridgeConnectionState === "connected") return bridgeT("bridgeStatusConnected");
  if (aiBridgeConnectionState === "connecting") return bridgeT("bridgeStatusConnecting");
  return bridgeT("bridgeStatusDisconnected");
}

function updateAiBridgeStatusDom(): void {
  const connection = app?.querySelector<HTMLElement>("#ai-bridge-connection-status");
  if (connection) {
    connection.textContent = aiBridgeConnectionText();
    connection.className = `ai-bridge-status ${aiBridgeConnectionState === "connected" ? "is-connected" : aiBridgeConnectionState === "connecting" ? "is-connecting" : "is-disconnected"}`;
  }
  const aiStatus = app?.querySelector<HTMLElement>("#ai-bridge-ai-status");
  if (aiStatus) aiStatus.textContent = aiBridgeRequestCount > 0 || aiBridgeStatus.aiActive ? bridgeT("bridgeAiActive") : bridgeT("bridgeAiIdle");
  const notice = app?.querySelector<HTMLElement>("#ai-bridge-notice");
  if (notice) notice.textContent = aiBridgeNotice ? bridgeT(aiBridgeNotice) : aiBridgeAutoRenewing ? bridgeT("bridgeAutoRenewing") : aiWebFillProgress ? `${activeLocale === "ar" ? "تكوين الشبكة" : "Web fill"}: ${Math.round(aiWebFillProgress.progress * 100)}%` : "";
  const activity = app?.querySelector<HTMLElement>("#ai-bridge-activity");
  if (activity) activity.innerHTML = renderAiBridgeActivity();
}

function hasReadyAiBridgeDesign(route = getRoute()): boolean {
  return aiBridgeViewportReady && route.kind === "design" && route.id === activeDesignId
    && activeEngine !== null && designLoadInProgress !== route.id && getProject(route.id) !== undefined;
}

function canConnectAiBridge(route = getRoute()): boolean {
  return aiBridgeSession !== null && hasReadyAiBridgeDesign(route);
}

function syncAiBridgeConnectionForRoute(route = getRoute()): void {
  if (!aiBridgeSession || !canConnectAiBridge(route)) {
    if (aiBridgeConnectionSessionId !== null) {
      aiBridgeClient.disconnect();
      aiBridgeConnectionSessionId = null;
    }
    aiBridgeStatus = { ...aiBridgeStatus, browserConnected: false };
    updateAiBridgeStatusDom();
    return;
  }
  if (aiBridgeConnectionSessionId === aiBridgeSession.id) return;
  aiBridgeConnectionSessionId = aiBridgeSession.id;
  aiBridgeClient.connect(aiBridgeSession, handleAiBridgeRequest, (state) => {
    aiBridgeConnectionState = state;
    aiBridgeStatus = { ...aiBridgeStatus, browserConnected: state === "connected" };
    updateAiBridgeStatusDom();
  });
}

function scheduleAiBridgeAutoRenew(): void {
  if (aiBridgeRenewTimer !== null) window.clearTimeout(aiBridgeRenewTimer);
  aiBridgeRenewTimer = null;
  if (!aiBridgeSession) return;
  const delay = Math.max(0, aiBridgeSession.expiresAt - Date.now() + 250);
  aiBridgeRenewTimer = window.setTimeout(() => {
    aiBridgeRenewTimer = null;
    void renewAiBridgeSession(true);
  }, delay);
}

async function refreshAiBridgeStatus(): Promise<void> {
  const session = aiBridgeSession;
  if (!session || aiBridgeBusy || aiBridgeAutoRenewing) return;
  try {
    const status = await aiBridgeClient.getStatus(session);
    if (aiBridgeSession?.id !== session.id) return;
    aiBridgeStatus = status;
    updateAiBridgeStatusDom();
  } catch {
    if (aiBridgeExpanded && !aiBridgeNotice) aiBridgeNotice = "bridgeStatusFailed";
    updateAiBridgeStatusDom();
  }
}

async function createAiBridgeSession(): Promise<void> {
  if (aiBridgeBusy || aiBridgeSession) return;
  if (!hasReadyAiBridgeDesign()) {
    aiBridgeNotice = "bridgeOpenDesign";
    updateAiBridgeStatusDom();
    return;
  }
  aiBridgeBusy = true;
  aiBridgeNotice = null;
  render();
  try {
    const projectId = activeDesignId;
    const project = projectId ? getProject(projectId) : undefined;
    if (!projectId || !project || !activeEngine) throw new Error("Design is not ready.");
    const storedLink = await readStoredCloudProject(projectId).catch(() => null);
    const cloudLink = storedLink ?? createCloudLink(projectId, createProjectAccessToken());
    await writeStoredCloudProject(cloudLink);
    const session = await aiBridgeClient.createSession(undefined, { projectId, projectToken: cloudLink.accessToken, scene: activeEngine.getScene() });
    if (session.projectId !== projectId) throw new Error("Cloud project identity did not match the design.");
    const { projectToken: _projectToken, ...safeSession } = session;
    activeCloudProject = cloudLink;
    cloudSyncState = "saving";
    const snapshot = await cloudProjectClient.load(cloudLink);
    activeEngine = CommandEngine.fromState(snapshot.scene);
    await saveCloudLinkSnapshot(snapshot);
    persistActiveDesign();
    connectCloudProject(activeCloudProject, projectId);
    aiBridgeSession = safeSession;
    aiBridgeStatus = { browserConnected: false, aiActive: false, activity: [] };
    if (!persistAiBridgeSession(safeSession)) aiBridgeNotice = "bridgeStorageWarning";
    scheduleAiBridgeAutoRenew();
    aiBridgeExpanded = true;
  } catch {
    aiBridgeNotice = "bridgeCreateFailed";
  } finally {
    aiBridgeBusy = false;
    render();
    void refreshAiBridgeStatus();
  }
}

async function deleteCloudCopy(): Promise<void> {
  const link = activeCloudProject;
  const projectId = activeDesignId;
  if (!link || !projectId || link.projectId !== projectId || !window.confirm(bridgeT("cloudDeleteConfirm"))) return;
  try {
    await cloudProjectClient.delete(link);
    cloudProjectClient.disconnect();
    await deleteStoredCloudProject(projectId);
    await deleteOfflineCommands(projectId);
    activeCloudProject = null;
    cloudConnectionState = "disconnected";
    cloudSyncState = "unlinked";
    cloudRevision = 0;
    cloudSavedAt = 0;
    cloudQueueCount = 0;
    cloudSkipNotice = false;
    referenceStatus = bridgeT("cloudDeleted");
  } catch {
    cloudSyncState = "failed";
    referenceStatus = bridgeT("cloudDeleteFailed");
  }
  render();
  updateCloudStatusDom();
}

async function renewAiBridgeSession(automatic = false): Promise<void> {
  const session = aiBridgeSession;
  if (!session) return;
  if (aiBridgeBusy || aiBridgeAutoRenewing) {
    if (automatic) aiBridgeRenewTimer = window.setTimeout(() => { aiBridgeRenewTimer = null; void renewAiBridgeSession(true); }, 1_000);
    return;
  }
  if (automatic) {
    aiBridgeAutoRenewing = true;
    aiBridgeNotice = null;
    updateAiBridgeStatusDom();
  } else {
    aiBridgeBusy = true;
    aiBridgeNotice = null;
    render();
  }
  try {
    const renewed = await aiBridgeClient.renew(session, session.ttlHours);
    if (aiBridgeSession?.id !== session.id) return;
    aiBridgeSession = renewed;
    if (!persistAiBridgeSession(renewed)) aiBridgeNotice = "bridgeStorageWarning";
    else if (automatic) aiBridgeNotice = "bridgeAutoRenewed";
    if (aiBridgeConnectionSessionId === renewed.id) {
      aiBridgeConnectionSessionId = null;
      syncAiBridgeConnectionForRoute();
    }
    scheduleAiBridgeAutoRenew();
  } catch {
    aiBridgeNotice = automatic ? "bridgeAutoRenewFailed" : "bridgeRenewFailed";
    if (automatic) aiBridgeRenewTimer = window.setTimeout(() => { aiBridgeRenewTimer = null; void renewAiBridgeSession(true); }, 60_000);
  } finally {
    aiBridgeBusy = false;
    aiBridgeAutoRenewing = false;
    if (aiBridgeExpanded) render();
    else updateAiBridgeStatusDom();
    void refreshAiBridgeStatus();
  }
}

async function revokeAiBridgeSession(): Promise<void> {
  const session = aiBridgeSession;
  if (!session || aiBridgeBusy || aiBridgeAutoRenewing) return;
  aiBridgeBusy = true;
  aiBridgeNotice = null;
  render();
  try {
    await aiBridgeClient.revoke(session);
    aiBridgeConnectionSessionId = null;
    aiBridgeSession = null;
    aiBridgeStatus = { browserConnected: false, aiActive: false, activity: [] };
    aiBridgeRevealLink = false;
    aiBridgeRevealBearer = false;
    if (aiBridgeRenewTimer !== null) window.clearTimeout(aiBridgeRenewTimer);
    aiBridgeRenewTimer = null;
    persistAiBridgeSession(null);
    aiBridgeNotice = "bridgeRevoked";
  } catch {
    aiBridgeNotice = "bridgeRevokeFailed";
  } finally {
    aiBridgeBusy = false;
    render();
  }
}

async function copyAiBridgeText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    aiBridgeNotice = "bridgeCopied";
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.className = "debug-copy-fallback";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    aiBridgeNotice = copied ? "bridgeCopied" : "bridgeCopyFailed";
  }
  updateAiBridgeStatusDom();
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")
    || host === "::" || host === "::1" || host.startsWith("::ffff:") || /^fe[89ab][0-9a-f]:/.test(host)
    || /^(?:fc|fd)[0-9a-f]{2}:/.test(host)) return true;
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  const [first, second] = parts.map(Number);
  return first === 0 || first === 10 || first === 127 || first >= 224 || first === 169 && second === 254
    || first === 192 && second === 168 || first === 172 && second >= 16 && second <= 31
    || first === 100 && second >= 64 && second <= 127;
}

async function importGlbForAi(input: unknown, projectId: string, requestId?: string): Promise<unknown> {
  const parsed = mcpImportGlbSchema.safeParse(input);
  if (!parsed.success) throw new Error("Invalid GLB request.");
  const project = getProject(projectId);
  if (!project || !activeEngine || activeDesignId !== projectId || designLoadInProgress === projectId) throw new Error("Active design is unavailable.");
  const deterministicObjectId = requestId ? `mcp-${requestId}` : undefined;
  const existing = deterministicObjectId ? activeEngine.getScene().objects.find((object) => object.id === deterministicObjectId) : undefined;
  if (existing?.primitive === "imported") return { imported: true, objectId: existing.id, name: existing.name, triangles: existing.triangles, meshes: existing.meshCount, optimizedBytes: existing.optimizedFileSizeBytes, summary: activeEngine.getSummary(), duplicate: true };
  const requestedUrl = new URL(parsed.data.url);
  if (requestedUrl.protocol !== "https:" || requestedUrl.username || requestedUrl.password || isPrivateOrLocalHost(requestedUrl.hostname)) throw new Error("GLB source is not allowed.");
  const response = await fetch(requestedUrl.href, { mode: "cors", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  if (requestedUrl.protocol !== "https:" || isPrivateOrLocalHost(requestedUrl.hostname)) throw new Error("GLB source is not allowed.");
  if (!response.ok) throw new Error("Remote GLB request failed.");
  const blob = await readBoundedRemoteGlb(response, project.level);
  const viewport = await loadViewportModule();
  const renderer = viewport.getDesignWebGLRenderer();
  if (!renderer) throw new Error("The local renderer is unavailable.");
  const importer = await import("./glb-import");
  let prepared: GlbPreparationResult | null = null;
  let assetId = "";
  let committed = false;
  try {
    prepared = await importer.prepareGlbImport(blob, {
      level: project.level,
      currentSceneTriangles: activeEngine.getSummary().sceneTriangles,
      maxDimensionMeters: parsed.data.maxDimensionMeters,
      optimize: parsed.data.optimize,
      renderer,
      resourceBaseUrl: new URL(".", requestedUrl.href).href,
    });
    if (!prepared.accepted || activeDesignId !== projectId) throw new Error("GLB failed the active design limits.");
    assetId = requestId ? `asset-${requestId}` : typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const safeSourceUrl = `${requestedUrl.origin}${requestedUrl.pathname}`;
    const source: ImportSource = { kind: "url", url: safeSourceUrl };
    const pathPart = requestedUrl.pathname.split("/").filter(Boolean).at(-1) ?? "Imported model";
    let fromUrl = pathPart;
    try { fromUrl = decodeURIComponent(pathPart); } catch { /* keep the encoded filename */ }
    fromUrl = fromUrl.replace(/\.glb$/i, "");
    const displayName = (parsed.data.name ?? fromUrl).replace(/[^\p{L}\p{N} _.-]+/gu, "_").trim().slice(0, 60) || "Imported model";
    const asset: StoredGlbAsset = {
      projectId,
      assetId,
      fileName: `${displayName}.glb`,
      sourceKind: "url",
      sourceLabel: safeSourceUrl,
      original: prepared.original,
      optimized: prepared.optimized,
      analysis: prepared.analysis,
      savedAt: new Date().toISOString(),
    };
    await writeStoredAsset(asset);
    const result = await runEditorCommand({
      command: "import_glb",
      ...(deterministicObjectId ? { id: deterministicObjectId } : {}),
      assetId,
      name: displayName,
      source,
      triangles: prepared.analysis.triangles,
      meshCount: prepared.analysis.meshes,
      fileSizeBytes: prepared.analysis.originalBytes,
      optimizedFileSizeBytes: prepared.analysis.optimizedBytes,
      imageCount: prepared.analysis.imageCount,
      missingMaterialCount: prepared.analysis.missingMaterialCount,
      optimize: parsed.data.optimize,
      maxDimensionMeters: parsed.data.maxDimensionMeters,
    }, "ai", projectId, requestId ? `mcp-${requestId}` : undefined);
    if (!result?.ok) throw new Error("The engine rejected the GLB import.");
    committed = true;
    if (activeDesignId === projectId) {
      storedGlbAssets = [...storedGlbAssets.filter((item) => item.assetId !== assetId), asset];
      render();
    }
    return {
      imported: true,
      objectId: result.steps[result.steps.length - 1]?.objectId ?? assetId,
      name: displayName,
      triangles: prepared.analysis.triangles,
      meshes: prepared.analysis.meshes,
      optimizedBytes: prepared.analysis.optimizedBytes,
      summary: result.summary,
    };
  } finally {
    if (prepared) importer.disposePreparedGlb(prepared);
    if (!committed && assetId) await deleteStoredAsset(projectId, assetId).catch(() => undefined);
  }
}

const AI_JOB_CACHE_MS = 7 * 24 * 60 * 60_000;
const AI_JOB_CACHE_LIMIT = 2;
const aiJobResults = new Map<string, { result: unknown; expiresAt: number }>();
const aiJobsInFlight = new Map<string, Promise<unknown>>();

async function handleAiBridgeRequest(request: BrowserRequest): Promise<unknown> {
  const cached = aiJobResults.get(request.requestId);
  if (cached && cached.expiresAt > Date.now()) return cached.result;
  if (cached) aiJobResults.delete(request.requestId);
  const inFlight = aiJobsInFlight.get(request.requestId);
  if (inFlight) return inFlight;
  const work = performAiBridgeRequest(request);
  aiJobsInFlight.set(request.requestId, work);
  try {
    const result = await work;
    aiJobResults.set(request.requestId, { result, expiresAt: Date.now() + AI_JOB_CACHE_MS });
    while (aiJobResults.size > AI_JOB_CACHE_LIMIT) {
      const oldest = aiJobResults.keys().next().value;
      if (oldest === undefined) break;
      aiJobResults.delete(oldest);
    }
    return result;
  } finally {
    if (aiJobsInFlight.get(request.requestId) === work) aiJobsInFlight.delete(request.requestId);
  }
}

async function fillWebForAi(input: unknown, projectId: string, requestId: string): Promise<unknown> {
  const parsed = mcpFillWebSchema.safeParse(input);
  if (!parsed.success) throw new Error("Invalid fill_web parameters.");
  const project = getProject(projectId);
  if (!project || !activeEngine || activeDesignId !== projectId || designLoadInProgress === projectId) throw new Error("Active design is unavailable.");
  const initialScene = activeEngine.getScene();
  const web = initialScene.webs.find((item) => item.id === parsed.data.web_id);
  if (!web) throw new Error(`Web "${parsed.data.web_id}" was not found.`);
  const references: WebSilhouetteInput[] = [];
  if (parsed.data.mode !== "skin") {
    const images = await readStoredReferences(projectId);
    const wanted = parsed.data.mode === "visual_hull" ? ["front", "left", "top"] : ["front"];
    const frames = new Map(initialScene.referenceFrames.map((frame) => [frame.view, frame]));
    for (const view of wanted) {
      const image = images.find((item) => (item.view ?? "front") === view);
      if (!image) continue;
      const pixels = await decodeReferencePixels(image);
      let width = pixels.width; let height = pixels.height; let rgba = pixels.data;
      const scale = Math.min(1, 512 / Math.max(width, height));
      if (scale < 1) {
        const nextWidth = Math.max(1, Math.round(width * scale)); const nextHeight = Math.max(1, Math.round(height * scale));
        const resized = new Uint8ClampedArray(nextWidth * nextHeight * 4);
        for (let y = 0; y < nextHeight; y += 1) for (let x = 0; x < nextWidth; x += 1) {
          const source = (Math.min(height - 1, Math.floor(y / scale)) * width + Math.min(width - 1, Math.floor(x / scale))) * 4;
          resized.set(rgba.subarray(source, source + 4), (y * nextWidth + x) * 4);
        }
        width = nextWidth; height = nextHeight; rgba = resized;
      }
      const frame = frames.get(view as typeof captureViewAngles[number]);
      references.push({ view: view as WebSilhouetteInput["view"], width, height, rgba, heightMeters: frame?.height_m ?? 2, anchor: frame?.anchor ?? "bottom" });
    }
  }
  aiWebFillProgress = { phase: "sampling", progress: 0 }; updateAiBridgeStatusDom();
  let prepared: GlbPreparationResult | null = null; let assetId = ""; let stored = false;
  try {
    const request: WebFillRequest = { web, mode: parsed.data.mode, resolution: parsed.data.resolution, smooth: parsed.data.smooth, level: project.level, references };
    const fillStartedAt = performance.now();
    const filled = await fillWebInWorker(request, (progress) => { aiWebFillProgress = progress; updateAiBridgeStatusDom(); });
    const fillDurationMs = Math.round(performance.now() - fillStartedAt);
    if (activeDesignId !== projectId || !activeEngine || JSON.stringify(activeEngine.getScene().webs.find((item) => item.id === web.id)) !== JSON.stringify(web)) throw new Error("The Web changed during fill; run fill_web again on the current graph.");
    const blob = new Blob([filled.glb], { type: "model/gltf-binary" });
    const viewport = await loadViewportModule(); const renderer = viewport.getDesignWebGLRenderer();
    if (!renderer) throw new Error("The local renderer is unavailable.");
    const importer = await import("./glb-import");
    prepared = await importer.prepareGlbImport(blob, { level: project.level, currentSceneTriangles: activeEngine.getSummary().sceneTriangles, maxDimensionMeters: 2, optimize: "auto", renderer });
    if (!prepared.accepted) throw new Error(prepared.rejectionReasons.join(" "));
    assetId = `web-${requestId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 72) || crypto.randomUUID()}`;
    const name = `${web.name} filled`.slice(0, 60); const fileName = `${name.replace(/[^\p{L}\p{N}_. -]+/gu, "_")}.glb`;
    const asset: StoredGlbAsset = { projectId, assetId, fileName, sourceKind: "local", sourceLabel: `Generated from Web ${web.id}`, original: prepared.original, optimized: prepared.optimized, analysis: prepared.analysis, savedAt: new Date().toISOString() };
    await writeStoredAsset(asset); stored = true;
    const result = await runEditorCommand({ command: "import_glb", assetId, name, source: { kind: "local", fileName }, triangles: prepared.analysis.triangles, meshCount: prepared.analysis.meshes, fileSizeBytes: prepared.analysis.originalBytes, optimizedFileSizeBytes: prepared.analysis.optimizedBytes, imageCount: prepared.analysis.imageCount, missingMaterialCount: prepared.analysis.missingMaterialCount, optimize: "auto", maxDimensionMeters: 2, source_web_id: web.id, fill_mode: parsed.data.mode, fill_resolution: parsed.data.resolution, fill_smooth: parsed.data.smooth }, "ai", projectId, `web-fill-${requestId}`);
    if (!result?.ok) throw new Error(result && "error" in result && result.error ? result.error.message : "The engine rejected the generated mesh.");
    if (activeDesignId === projectId) {
      storedGlbAssets = [...storedGlbAssets.filter((item) => item.assetId !== assetId), asset];
      render();
    }
    return { filled: true, objectId: result.steps.at(-1)?.objectId, source_web_id: web.id, mode: parsed.data.mode, requestedResolution: parsed.data.resolution, fillDurationMs, ...filled.summary, importedTriangles: prepared.analysis.triangles, summary: result.summary };
  } catch (error) {
    if (stored && assetId) {
      storedGlbAssets = storedGlbAssets.filter((item) => item.assetId !== assetId);
      await deleteStoredAsset(projectId, assetId).catch(() => undefined);
      if (activeDesignId === projectId) render();
    }
    throw error;
  } finally {
    if (prepared) (await import("./glb-import")).disposePreparedGlb(prepared);
    aiWebFillProgress = null; updateAiBridgeStatusDom();
  }
}

async function performAiBridgeRequest(request: BrowserRequest): Promise<unknown> {
  const route = getRoute();
  if (route.kind !== "design" || route.id !== activeDesignId || !activeEngine || !aiBridgeViewportReady || designLoadInProgress === activeDesignId || !activeDesignId) throw new Error("Open a fully loaded design first.");
  const projectId = activeDesignId;
  aiBridgeRequestCount += 1;
  updateAiBridgeStatusDom();
  try {
    if (request.operation === "get_environment") {
      return await enqueueEditorCommand(() => {
        if (!activeEngine || activeDesignId !== projectId) throw new Error("Design changed.");
        return activeEngine.getEnvironment("mcp");
      });
    }
    if (request.operation === "get_scene") {
      return await enqueueEditorCommand(() => {
        if (!activeEngine || activeDesignId !== projectId) throw new Error("Design changed.");
        return { scene: activeEngine.getScene(), summary: activeEngine.getSummary() };
      });
    }
    if (request.operation === "execute_commands") {
      const input = executeCommandsInputSchema.safeParse(request.input ?? {});
      if (!input.success) throw new Error("Invalid command batch.");
      const result = await runEditorCommand({ command: "batch", commands: input.data.commands }, "ai", projectId, request.requestId);
      if (!result?.ok) throw new Error("The engine rejected the command batch.");
      return result;
    }
    if (request.operation === "undo" || request.operation === "redo") {
      const result = await runHistoryAction(request.operation, "ai", projectId, request.requestId);
      if (!result?.ok) throw new Error("No history action is available.");
      return result;
    }
    if (request.operation === "capture_views") {
      const input = mcpCaptureViewsSchema.safeParse(request.input ?? {});
      if (!input.success) throw new Error("Invalid capture request.");
      const result = await runEditorCommand({ command: "capture_views", ...input.data }, "ai", projectId);
      if (!result?.ok || !captureResult) throw new Error("Capture failed.");
      return captureResult;
    }
    if (request.operation === "compare_to_reference") {
      const input = mcpCompareToReferenceSchema.safeParse(request.input ?? {});
      if (!input.success) throw new Error("Invalid comparison request.");
      const result = await runEditorCommand({ command: "compare_to_reference", ...input.data }, "ai", projectId);
      if (!result?.ok || !referenceComparisonResult) throw new Error("Comparison failed.");
      return referenceComparisonResult;
    }
    if (request.operation === "analyze_reference") {
      const input = mcpAnalyzeReferenceSchema.safeParse(request.input ?? {});
      if (!input.success) throw new Error("Invalid reference analysis request.");
      const references = await readStoredReferences(projectId);
      const reference = references.find((item) => (item.view ?? "front") === input.data.view);
      if (!reference) throw new Error(`No ${input.data.view} reference image is stored in this project.`);
      const pixels = await decodeReferencePixels(reference);
      const analysis = analyzeReferencePixels({
        width: pixels.width,
        height: pixels.height,
        data: pixels.data,
        horizontalSegments: input.data.horizontal_segments,
        verticalSegments: input.data.vertical_segments,
        includeGrid: input.data.include_grid,
      });
      return {
        view: input.data.view,
        ...analysis,
        summary: referenceAnalysisSummary(input.data.view, analysis),
        ...(input.data.include_grid ? { gridImageDataUrl: await makeReferenceGridImage(reference.blob) } : {}),
      };
    }
    if (request.operation === "fill_web") return await fillWebForAi(request.input, projectId, request.requestId);
    if (request.operation === "set_reference_frame") {
      const input = mcpSetReferenceFrameSchema.safeParse(request.input ?? {});
      if (!input.success) throw new Error("Invalid reference frame request.");
      const references = await readStoredReferences(projectId);
      const reference = references.find((item) => (item.view ?? "front") === input.data.view);
      if (!reference) throw new Error(`No ${input.data.view} reference image is stored in this project.`);
      const result = await runEditorCommand({
        command: "set_reference_frame",
        view: input.data.view,
        image_width_px: reference.width,
        image_height_px: reference.height,
        height_m: input.data.height_m,
        anchor: input.data.anchor,
        tolerance: input.data.tolerance,
      }, "ai", projectId, request.requestId);
      if (!result?.ok) throw new Error("The engine rejected the reference frame.");
      const calibratedViews = result.scene.referenceFrames.filter((frame) => ["front", "back", "left", "right"].includes(frame.view));
      const heights = calibratedViews.map((frame) => frame.height_m);
      const minHeight = Math.min(...heights);
      const maxHeight = Math.max(...heights);
      const tolerance = input.data.tolerance;
      const scaleDifference = maxHeight > 0 ? (maxHeight - minHeight) / maxHeight : 0;
      const warnings = scaleDifference > tolerance ? [{ code: "REFERENCE_SCALE_MISMATCH", message: `Calibrated front/side image heights differ by ${(scaleDifference * 100).toFixed(1)}%, above the ${(tolerance * 100).toFixed(1)}% tolerance.`, views: calibratedViews.map((frame) => frame.view), difference: scaleDifference, tolerance }] : [];
      return { view: input.data.view, image_width_px: reference.width, image_height_px: reference.height, height_m: input.data.height_m, anchor: input.data.anchor, frame: result.scene.referenceFrames.find((frame) => frame.view === input.data.view), warnings, result };
    }
    if (request.operation === "import_glb") return await importGlbForAi(request.input, projectId, request.requestId);
    throw new Error("Unsupported bridge operation.");
  } finally {
    aiBridgeRequestCount = Math.max(0, aiBridgeRequestCount - 1);
    updateAiBridgeStatusDom();
    window.setTimeout(() => { void refreshAiBridgeStatus(); }, 250);
  }
}

if (!window.location.hash || window.location.hash === "#") {
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/projects`);
}

render();
initializePwa();
if (aiBridgeSession) {
  scheduleAiBridgeAutoRenew();
  void refreshAiBridgeStatus();
}
if (aiBridgeStatusTimer !== null) window.clearInterval(aiBridgeStatusTimer);
aiBridgeStatusTimer = window.setInterval(() => { void refreshAiBridgeStatus(); }, 5_000);
window.addEventListener("online", () => {
  syncAiBridgeConnectionForRoute();
  void refreshAiBridgeStatus();
});
window.addEventListener("pagehide", () => {
  if (aiBridgeStatusTimer !== null) window.clearInterval(aiBridgeStatusTimer);
  aiBridgeStatusTimer = null;
  aiBridgeClient.disconnect();
  aiBridgeConnectionSessionId = null;
});
window.addEventListener("pageshow", () => {
  if (aiBridgeStatusTimer === null) aiBridgeStatusTimer = window.setInterval(() => { void refreshAiBridgeStatus(); }, 5_000);
  syncAiBridgeConnectionForRoute();
  if (aiBridgeSession) void refreshAiBridgeStatus();
});
