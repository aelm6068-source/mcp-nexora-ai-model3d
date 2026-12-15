import * as z from "zod";
import { addPrimitiveSchema, batchCommandSchema, captureViewsSchema, compareToReferenceSchema, deleteSchema, duplicateSchema, exportSchema, importGlbSchema, mcpAnalyzeReferenceSchema, mcpFillWebSchema, mcpSetReferenceFrameSchema, renameSchema, setMaterialSchema, setReferenceFrameSchema, setReferenceImageSchema, setTransformSchema, webCreateSchema, webEditSchema } from "./schemas";
import type { ExecutionMode } from "./engine";

interface CommandDefinition {
  name: string;
  description: { ar: string; en: string };
  schema: z.ZodType;
  example: unknown;
}

const definitions: readonly CommandDefinition[] = [
  {
    name: "add_primitive",
    description: { ar: "إضافة شكل أساسي بمعرّف ثابت اختياري وتحويل وخامة PBR.", en: "Add a primitive with an optional stable id, transform, and PBR material." },
    schema: addPrimitiveSchema,
    example: { command: "add_primitive", primitive: "cube", id: "main-cube", name: "Main Cube" },
  },
  {
    name: "set_transform",
    description: { ar: "تعيين موضع المجسم ودورانه ومقياسه بقيم رقمية محدودة.", en: "Set an object's position, rotation, and scale using bounded numeric values." },
    schema: setTransformSchema,
    example: { command: "set_transform", id: "main-cube", transform: { position: [0, 1, 0], rotation: [0, 45, 0], scale: [1, 1, 1] } },
  },
  {
    name: "set_material",
    description: { ar: "تعيين اللون وmetalness وroughness ضمن المجال من 0 إلى 1.", en: "Set color, metalness, and roughness; the PBR factors are constrained to 0–1." },
    schema: setMaterialSchema,
    example: { command: "set_material", id: "main-cube", material: { color: "#7C6FF5", metalness: 0.15, roughness: 0.6 } },
  },
  {
    name: "rename",
    description: { ar: "تغيير اسم مجسم إلى نص غير فارغ لا يتجاوز 60 حرفًا.", en: "Rename an object to a non-blank string of at most 60 characters." },
    schema: renameSchema,
    example: { command: "rename", id: "main-cube", name: "Purple Cube" },
  },
  {
    name: "duplicate",
    description: { ar: "نسخ مجسم مع إنشاء معرّف جديد أو تمرير new_id صراحةً.", en: "Duplicate an object with a generated id or an explicit new_id." },
    schema: duplicateSchema,
    example: { command: "duplicate", id: "main-cube", new_id: "main-cube-copy" },
  },
  {
    name: "delete",
    description: { ar: "حذف المجسم المحدد؛ يمكن استعادة العملية عبر Undo.", en: "Delete the selected object; the operation can be restored with Undo." },
    schema: deleteSchema,
    example: { command: "delete", id: "main-cube" },
  },
  {
    name: "import_glb",
    description: { ar: "تسجيل أصل GLB سبق تحليله محليًا بعد فرض حدود الحجم والمثلثات؛ تحليل الملف نفسه غير متزامن ويتم في واجهة الاستيراد.", en: "Register a locally analyzed GLB after file-size and triangle limits are enforced; parsing the binary asset is asynchronous in the import UI." },
    schema: importGlbSchema,
    example: { command: "import_glb", assetId: "asset-001", name: "Imported model", source: { kind: "local", fileName: "model.glb" }, triangles: 4_800, meshCount: 2, fileSizeBytes: 184_320, optimizedFileSizeBytes: 132_480, imageCount: 1, missingMaterialCount: 0, optimize: "auto", maxDimensionMeters: 2 },
  },
  {
    name: "capture_views",
    description: { ar: "التقاط زوايا أمامية وخلفية وجانبية وعلوية وثلاثية الأرباع لمجسم أو للمشهد، مع بيانات الكاميرا دائمًا وخيار إظهار المرجع والشبكة، ودون تغيير كاميرا العرض.", en: "Capture front, back, side, top, and three-quarter views of one object or the scene, returning camera metadata for every view and optionally overlaying the reference and grid without changing the viewer camera." },
    schema: captureViewsSchema,
    example: { command: "capture_views", object_id: "main-cube", views: ["front", "back", "three_quarter"], width: 512, height: 512, format: "png", contact_sheet: true, overlay_reference: true, grid: false },
  },
  {
    name: "set_reference_frame",
    description: { ar: "حفظ أو استبدال metadata لإطار مرجعي بصري لزاوية واحدة؛ لا يخزن بيانات الصورة الثنائية، ولا يقبل التكرار ويتسع لأربعة أدوار كحد أقصى.", en: "Store or replace metadata for one visual reference frame; no image bytes are stored, views are unique, and at most four roles are retained." },
    schema: setReferenceFrameSchema,
    example: { command: "set_reference_frame", view: "front", image_width_px: 1024, image_height_px: 768, height_m: 1.8, anchor: "bottom", tolerance: 0.15 },
  },
  {
    name: "set_reference_image",
    description: { ar: "تسجيل metadata لصورة مرجعية محفوظة محليًا أو حذفها عبر remove؛ تبقى bytes/blob في IndexedDB ولا تدخل في المشهد.", en: "Record metadata for a locally stored reference image or remove it; image bytes/blobs remain in IndexedDB and never enter the scene state." },
    schema: setReferenceImageSchema,
    example: { command: "set_reference_image", view: "front", file_name: "front.png", width: 1024, height: 768, saved_at: "2026-12-15T00:00:00.000Z" },
  },
  {
    name: "web_create",
    description: { ar: "إنشاء رسم Web فارغ يحفظ العقد والروابط وإعداد المرآة داخل المشهد.", en: "Create an empty Web graph stored in the scene with nodes, edges, and mirror settings." },
    schema: webCreateSchema,
    example: { command: "web_create", id: "vase-web", name: "Vase Web" },
  },
  {
    name: "web_edit",
    description: { ar: "تطبيق عمليات عقد وروابط ومرآة Web كوحدة ذرية قابلة للتراجع والإعادة.", en: "Apply node, edge, and mirror edits to a Web graph atomically with undo and redo." },
    schema: webEditSchema,
    example: { command: "web_edit", web_id: "vase-web", operations: [{ op: "add_nodes", nodes: [{ id: "base", pos: [0, 0, 0], radius: 0.25, tag: "base" }] }, { op: "mirror", axis: "x", enabled: true, tolerance: 0.03 }] },
  },
  {
    name: "compare_to_reference",
    description: { ar: "يقارن silhouette المشهد أو مجسم محدد بصورة المرجع المحلية المخزنة؛ يستخدم alpha أو يفصل خلفية لون الحواف بحد RGB من 0 إلى 128، ويعيد IoU من 0 إلى 1 ونسب الأبعاد وصورة فرق (أحمر للناقص وأزرق للزائد). لا يقيس الألوان أو التفاصيل الداخلية، ويمكنه البحث عن أفضل زاوية من الست.", en: "Compare a scene or selected object's silhouette with the locally stored reference image; use alpha or edge-color background separation with an RGB tolerance from 0 to 128, and return IoU from 0 to 1, aspect ratios, and a difference image (red missing, blue extra). It does not measure color or internal detail and can search all six views." },
    schema: compareToReferenceSchema,
    example: { command: "compare_to_reference", object_id: "main-cube", angle: "front", search_best_view: false, background_tolerance: 24 },
  },
  {
    name: "export",
    description: { ar: "تحديد تصدير محلي إلى GLB أو glTF أو OBJ/MTL أو STL أو PLY، أو تحويل بعيد إلى FBX عند إعداد خدمة التحويل.", en: "Request a local GLB, glTF, OBJ/MTL, STL, or PLY export, or a remote FBX conversion when a converter service is configured." },
    schema: exportSchema,
    example: { command: "export", format: "glb", name: "model", axes: "Y-up", unit: "m", include_materials: true },
  },
  {
    name: "batch",
    description: { ar: "تنفيذ من 1 إلى 100 أمر متتابعًا كمعاملة ذرية؛ يُلغى الجميع عند فشل أي أمر.", en: "Run 1–100 sequential commands atomically; all changes roll back if any command fails." },
    schema: batchCommandSchema,
    example: { command: "batch", commands: [{ command: "add_primitive", primitive: "cube", id: "atomic-cube" }, { command: "rename", id: "atomic-cube", name: "Atomic Cube" }] },
  },
];

export interface GeneratedCommandDocumentation {
  name: string;
  description: { ar: string; en: string };
  schema: Record<string, unknown>;
  example: unknown;
}

export function getCommandDocumentation(): GeneratedCommandDocumentation[] {
  return definitions.map((definition) => ({
    name: definition.name,
    description: { ...definition.description },
    schema: z.toJSONSchema(definition.schema, { target: "draft-2020-12" }) as Record<string, unknown>,
    example: definition.example,
  }));
}

export interface GeneratedToolDocumentation extends GeneratedCommandDocumentation {}

export function getToolDocumentation(): GeneratedToolDocumentation[] {
  return [
    {
      name: "set_reference_frame",
      description: { ar: "تسجيل metadata لإطار مرجعي دون image bytes؛ يملأ العميل أبعاد الصورة قبل إرسال أمر المحرك.", en: "Register reference-frame metadata without image bytes; the client supplies image dimensions before sending the engine command." },
      schema: z.toJSONSchema(mcpSetReferenceFrameSchema, { target: "draft-2020-12" }) as Record<string, unknown>,
      example: { view: "front", height_m: 1.8, anchor: "bottom", tolerance: 0.15 },
    },
    {
      name: "fill_web",
      description: { ar: "إنشاء سطح محكم من Web عبر Worker محلي؛ يفرض حدود الدقة والمثلثات ويعيد ربط الناتج بـsource_web_id.", en: "Generate a watertight surface from a Web graph in a local Worker; enforce resolution and triangle limits and link the result to source_web_id." },
      schema: z.toJSONSchema(mcpFillWebSchema, { target: "draft-2020-12" }) as Record<string, unknown>,
      example: { web_id: "vase-web", mode: "skin", resolution: 24, smooth: 0.15 },
    },
    {
      name: "analyze_reference",
      description: { ar: "تحليل صورة المرجع للزاوية المحددة مع عدد مقاطع أفقي ورأسي محدود، وإرجاع شبكة اختيارية؛ لا يرفع image bytes إلى حالة المشهد.", en: "Analyze the reference for a selected view with bounded horizontal and vertical segments, optionally returning a grid; image bytes are not persisted in scene state." },
      schema: z.toJSONSchema(mcpAnalyzeReferenceSchema, { target: "draft-2020-12" }) as Record<string, unknown>,
      example: { view: "front", horizontal_segments: 16, vertical_segments: 16, include_grid: true },
    },
  ];
}

export interface EnvironmentFunctionDocumentation {
  name: "get_environment";
  signature: string;
  modes: readonly ExecutionMode[];
  returns: readonly string[];
}

export function getEnvironmentFunctionDocumentation(): EnvironmentFunctionDocumentation {
  return {
    name: "get_environment",
    signature: "get_environment(engineOrScene, mode = \"local\")",
    modes: ["local", "guest", "mcp"],
        returns: ["level", "limits", "counters", "availableCommands", "availableTools", "exportCapabilities", "webFillLimits", "mode"],
  };
}
