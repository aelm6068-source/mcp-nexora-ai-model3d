import * as z from "zod";
import { addPrimitiveSchema, batchCommandSchema, captureViewsSchema, compareToReferenceSchema, deleteSchema, duplicateSchema, exportSchema, importGlbSchema, renameSchema, setMaterialSchema, setTransformSchema } from "./schemas";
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
    description: { ar: "التقاط زوايا أمامية وخلفية وجانبية وعلوية وثلاثية الأرباع لمجسم أو للمشهد، ضمن حد الصورة للمستوى؛ يعيد صور data URL وبيانات الكاميرا دائمًا، مع contact sheet اختيارية، دون تغيير كاميرا العرض.", en: "Capture front, back, side, top, and three-quarter views of one object or the scene within the level image limit; return image data URLs with camera metadata for every view, optionally include a contact sheet, and leave the viewer camera unchanged." },
    schema: captureViewsSchema,
    example: { command: "capture_views", object_id: "main-cube", views: ["front", "back", "three_quarter"], width: 512, height: 512, format: "png", contact_sheet: true },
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
    returns: ["level", "limits", "counters", "availableCommands", "exportCapabilities", "mode"],
  };
}
