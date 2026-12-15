import * as z from "zod";
import { PRIMITIVE_TYPES, QUALITY_LEVELS, SCENE_OBJECT_TYPES } from "./limits";

const finiteCoordinate = z.number().finite().min(-100_000).max(100_000);
const positiveScale = z.number().finite().min(0.001).max(1_000);
const vector3Schema = z.tuple([finiteCoordinate, finiteCoordinate, finiteCoordinate]);
const scale3Schema = z.tuple([positiveScale, positiveScale, positiveScale]);
const objectIdSchema = z.string().min(1).max(80);
const objectNameSchema = z.string().min(1).max(60).regex(/\S/, "Name must contain a non-whitespace character");

export const qualityLevelSchema = z.enum(QUALITY_LEVELS);
export const primitiveSchema = z.enum(PRIMITIVE_TYPES);
export const sceneObjectTypeSchema = z.enum(SCENE_OBJECT_TYPES);

export const transformSchema = z.strictObject({
  position: vector3Schema,
  rotation: vector3Schema,
  scale: scale3Schema,
});

export const materialSchema = z.strictObject({
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must be a six-digit hex value such as #7C6FF5"),
  metalness: z.number().finite().min(0).max(1),
  roughness: z.number().finite().min(0).max(1),
});

const sceneObjectBaseShape = {
  id: objectIdSchema,
  name: objectNameSchema,
  transform: transformSchema,
  material: materialSchema,
};

export const primitiveObjectSchema = z.strictObject({
  ...sceneObjectBaseShape,
  primitive: primitiveSchema,
});

export const importedObjectSchema = z.strictObject({
  ...sceneObjectBaseShape,
  primitive: z.literal("imported"),
  assetId: objectIdSchema,
  triangles: z.number().int().positive().max(10_000_000),
  meshCount: z.number().int().positive().max(100_000),
  fileSizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  optimizedFileSizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  imageCount: z.number().int().nonnegative().max(100_000),
  missingMaterialCount: z.number().int().nonnegative().max(100_000),
});

export const sceneObjectSchema = z.discriminatedUnion("primitive", [primitiveObjectSchema, importedObjectSchema]);

export const addPrimitiveSchema = z.strictObject({
  command: z.literal("add_primitive"),
  primitive: primitiveSchema,
  id: objectIdSchema.optional(),
  name: objectNameSchema.optional(),
  transform: transformSchema.optional(),
  material: materialSchema.optional(),
});

export const setTransformSchema = z.strictObject({
  command: z.literal("set_transform"),
  id: objectIdSchema,
  transform: transformSchema,
});

export const setMaterialSchema = z.strictObject({
  command: z.literal("set_material"),
  id: objectIdSchema,
  material: materialSchema,
});

export const renameSchema = z.strictObject({
  command: z.literal("rename"),
  id: objectIdSchema,
  name: objectNameSchema,
});

export const duplicateSchema = z.strictObject({
  command: z.literal("duplicate"),
  id: objectIdSchema,
  new_id: objectIdSchema.optional(),
  name: objectNameSchema.optional(),
});

export const deleteSchema = z.strictObject({
  command: z.literal("delete"),
  id: objectIdSchema,
});

const localImportSourceSchema = z.strictObject({
  kind: z.literal("local"),
  fileName: z.string().min(1).max(255),
});
const urlImportSourceSchema = z.strictObject({
  kind: z.literal("url"),
  url: z.url().refine((value) => /^https?:\/\//i.test(value), "URL source must use HTTP or HTTPS"),
});
export const importSourceSchema = z.discriminatedUnion("kind", [localImportSourceSchema, urlImportSourceSchema]);

export const importGlbSchema = z.strictObject({
  command: z.literal("import_glb"),
  id: objectIdSchema.optional(),
  assetId: objectIdSchema,
  name: objectNameSchema,
  source: importSourceSchema,
  triangles: z.number().int().positive().max(10_000_000),
  meshCount: z.number().int().positive().max(100_000),
  fileSizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  optimizedFileSizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  imageCount: z.number().int().nonnegative().max(100_000),
  missingMaterialCount: z.number().int().nonnegative().max(100_000),
  optimize: z.enum(["auto", "off"]),
  maxDimensionMeters: z.number().finite().min(0.1).max(100),
});

export const captureViewAngles = ["front", "back", "left", "right", "top", "three_quarter"] as const;
export const referenceFrameSchema = z.strictObject({
  view: z.enum(captureViewAngles),
  image_width_px: z.number().int().min(1).max(4_096),
  image_height_px: z.number().int().min(1).max(4_096),
  height_m: z.number().finite().positive().max(100),
  anchor: z.enum(["bottom", "center"]),
  tolerance: z.number().finite().min(0.01).max(0.5).default(0.15),
});
export const referenceImageSchema = z.strictObject({
  view: z.enum(captureViewAngles),
  file_name: z.string().min(1).max(255),
  width: z.number().int().min(1).max(4_096),
  height: z.number().int().min(1).max(4_096),
  saved_at: z.string().min(1).max(100),
});
export const sceneStateSchema = z.strictObject({
  level: qualityLevelSchema,
  objects: z.array(sceneObjectSchema),
  referenceFrames: z.array(referenceFrameSchema).max(4).default([]).superRefine((frames, context) => {
    const seen = new Set<string>();
    frames.forEach((frame, index) => {
      if (seen.has(frame.view)) context.addIssue({ code: "custom", path: [index, "view"], message: "Reference frame views must be unique." });
      seen.add(frame.view);
    });
  }),
  referenceImages: z.array(referenceImageSchema).max(4).default([]).superRefine((images, context) => {
    const seen = new Set<string>();
    images.forEach((image, index) => {
      if (seen.has(image.view)) context.addIssue({ code: "custom", path: [index, "view"], message: "Reference image views must be unique." });
      seen.add(image.view);
    });
  }),
});
const captureViewsListSchema = z.array(z.enum(captureViewAngles)).min(1).max(captureViewAngles.length).default([...captureViewAngles]).superRefine((views, context) => {
  const seen = new Set<string>();
  views.forEach((view, index) => {
    if (seen.has(view)) context.addIssue({ code: "custom", path: [index], message: "View angles must be unique." });
    seen.add(view);
  });
});

export const captureViewsSchema = z.strictObject({
  command: z.literal("capture_views"),
  object_id: objectIdSchema.optional(),
  views: captureViewsListSchema,
  width: z.number().int().min(1).max(4_096).default(512),
  height: z.number().int().min(1).max(4_096).default(512),
  format: z.enum(["png", "jpeg"]).default("png"),
  contact_sheet: z.boolean().default(false),
  overlay_reference: z.boolean().default(false),
  grid: z.boolean().default(false),
});
export const setReferenceFrameSchema = z.strictObject({
  command: z.literal("set_reference_frame"),
  ...referenceFrameSchema.shape,
});
export const setReferenceImageSchema = z.strictObject({
  command: z.literal("set_reference_image"),
  view: z.enum(captureViewAngles),
  file_name: z.string().min(1).max(255).optional(),
  width: z.number().int().min(1).max(4_096).optional(),
  height: z.number().int().min(1).max(4_096).optional(),
  saved_at: z.string().min(1).max(100).optional(),
  remove: z.boolean().default(false),
}).superRefine((command, context) => {
  if (!command.remove && (!command.file_name || command.width === undefined || command.height === undefined || !command.saved_at)) {
    context.addIssue({ code: "custom", message: "file_name, width, height, and saved_at are required unless remove is true." });
  }
  if (command.remove && (command.file_name !== undefined || command.width !== undefined || command.height !== undefined || command.saved_at !== undefined)) {
    context.addIssue({ code: "custom", message: "remove commands must not include image metadata." });
  }
});

export const compareToReferenceSchema = z.strictObject({
  command: z.literal("compare_to_reference"),
  object_id: objectIdSchema.optional(),
  angle: z.enum(captureViewAngles).default("front"),
  search_best_view: z.boolean().default(false),
  background_tolerance: z.number().int().min(0).max(128).default(24),
});

export const exportSchema = z.strictObject({
  command: z.literal("export"),
  format: z.enum(["glb", "gltf", "obj", "stl", "ply", "fbx"]).default("glb"),
  name: z.string().min(1).max(80).regex(/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u, "Export name must be a simple filename without a path." ).optional(),
  axes: z.enum(["Y-up", "Z-up"]).default("Y-up"),
  unit: z.enum(["m", "cm", "mm"]).default("m"),
  include_materials: z.boolean().default(true),
});

export const batchableCommandSchema = z.discriminatedUnion("command", [
  addPrimitiveSchema,
  setTransformSchema,
  setMaterialSchema,
  renameSchema,
  duplicateSchema,
  deleteSchema,
  importGlbSchema,
  setReferenceImageSchema,
]);

export const singleCommandSchema = z.discriminatedUnion("command", [
  addPrimitiveSchema,
  setTransformSchema,
  setMaterialSchema,
  renameSchema,
  duplicateSchema,
  deleteSchema,
  importGlbSchema,
  captureViewsSchema,
  compareToReferenceSchema,
  exportSchema,
  setReferenceFrameSchema,
  setReferenceImageSchema,
]);

export const batchCommandSchema = z.strictObject({
  command: z.literal("batch"),
  commands: z.array(batchableCommandSchema).min(1).max(100),
});

export const commandSchema = z.union([singleCommandSchema, batchCommandSchema]);

export const executeCommandsInputSchema = z.strictObject({
  commands: batchCommandSchema.shape.commands,
});

export const mcpCaptureViewsSchema = captureViewsSchema
  .omit({ command: true, views: true, width: true, height: true, format: true, contact_sheet: true })
  .extend({
    views: z.array(z.enum(captureViewAngles)).min(1).max(3).default(["three_quarter"]),
    width: z.number().int().min(1).max(512).default(512),
    height: z.number().int().min(1).max(512).default(512),
    format: z.literal("jpeg").default("jpeg"),
    contact_sheet: z.boolean().default(false),
    overlay_reference: z.boolean().default(false),
    grid: z.boolean().default(false),
  })
  .strict();
export const mcpSetReferenceFrameSchema = referenceFrameSchema.omit({ image_width_px: true, image_height_px: true }).strict();
export const mcpAnalyzeReferenceSchema = z.strictObject({
  view: z.enum(captureViewAngles),
  horizontal_segments: z.number().int().min(2).max(64).default(16),
  vertical_segments: z.number().int().min(2).max(64).default(16),
  include_grid: z.boolean().default(false),
});

export const mcpCompareToReferenceSchema = compareToReferenceSchema.omit({ command: true }).strict();

export const mcpImportGlbSchema = z.strictObject({
  url: z.url().refine((value) => /^https:\/\//i.test(value), "GLB source URL must use HTTPS."),
  name: objectNameSchema.optional(),
  optimize: z.enum(["auto", "off"]).default("auto"),
  maxDimensionMeters: z.number().finite().min(0.1).max(100).default(2),
});

export type Transform = z.infer<typeof transformSchema>;
export type Material = z.infer<typeof materialSchema>;
export type PrimitiveObjectData = z.infer<typeof primitiveObjectSchema>;
export type ImportedObjectData = z.infer<typeof importedObjectSchema>;
export type SceneObjectData = z.infer<typeof sceneObjectSchema>;
export type SceneStateData = z.infer<typeof sceneStateSchema>;
export type ImportGlbCommand = z.infer<typeof importGlbSchema>;
export type CaptureViewsCommand = z.infer<typeof captureViewsSchema>;
export type CompareToReferenceCommand = z.infer<typeof compareToReferenceSchema>;
export type ExportCommand = z.infer<typeof exportSchema>;
export type CaptureViewAngle = (typeof captureViewAngles)[number];
export type ImportSource = z.infer<typeof importSourceSchema>;
export type SingleCommand = z.infer<typeof singleCommandSchema>;
export type BatchCommand = z.infer<typeof batchCommandSchema>;
export type EngineCommand = z.infer<typeof commandSchema>;
export type ReferenceFrame = z.infer<typeof referenceFrameSchema>;
export type ReferenceImage = z.infer<typeof referenceImageSchema>;
export type SetReferenceFrameCommand = z.infer<typeof setReferenceFrameSchema>;
export type SetReferenceImageCommand = z.infer<typeof setReferenceImageSchema>;
