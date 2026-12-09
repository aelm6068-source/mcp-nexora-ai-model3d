import * as z from "zod";
import { PRIMITIVE_TYPES, QUALITY_LEVELS } from "./limits";

const finiteCoordinate = z.number().finite().min(-100_000).max(100_000);
const positiveScale = z.number().finite().min(0.001).max(1_000);
const vector3Schema = z.tuple([finiteCoordinate, finiteCoordinate, finiteCoordinate]);
const scale3Schema = z.tuple([positiveScale, positiveScale, positiveScale]);
const objectIdSchema = z.string().min(1).max(80);
const objectNameSchema = z.string().min(1).max(60).regex(/\S/, "Name must contain a non-whitespace character");

export const qualityLevelSchema = z.enum(QUALITY_LEVELS);
export const primitiveSchema = z.enum(PRIMITIVE_TYPES);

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

export const sceneObjectSchema = z.strictObject({
  id: objectIdSchema,
  primitive: primitiveSchema,
  name: objectNameSchema,
  transform: transformSchema,
  material: materialSchema,
});

export const sceneStateSchema = z.strictObject({
  level: qualityLevelSchema,
  objects: z.array(sceneObjectSchema),
});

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

export const singleCommandSchema = z.discriminatedUnion("command", [
  addPrimitiveSchema,
  setTransformSchema,
  setMaterialSchema,
  renameSchema,
  duplicateSchema,
  deleteSchema,
]);

export const batchCommandSchema = z.strictObject({
  command: z.literal("batch"),
  commands: z.array(singleCommandSchema).min(1).max(100),
});

export const commandSchema = z.union([singleCommandSchema, batchCommandSchema]);

export type Transform = z.infer<typeof transformSchema>;
export type Material = z.infer<typeof materialSchema>;
export type SceneObjectData = z.infer<typeof sceneObjectSchema>;
export type SceneStateData = z.infer<typeof sceneStateSchema>;
export type SingleCommand = z.infer<typeof singleCommandSchema>;
export type BatchCommand = z.infer<typeof batchCommandSchema>;
export type EngineCommand = z.infer<typeof commandSchema>;
