import { PRIMITIVE_TYPES } from "./limits";
import { addPrimitiveSchema, batchCommandSchema, captureViewsSchema, commandSchema, compareToReferenceSchema, deleteSchema, duplicateSchema, exportSchema, importGlbSchema, renameSchema, setMaterialSchema, setReferenceFrameSchema, setReferenceImageSchema, setTransformSchema, webCreateSchema, webEditSchema } from "./schemas";

export const COMMAND_NAMES = [
  "add_primitive",
  "set_transform",
  "set_material",
  "rename",
  "duplicate",
  "delete",
  "import_glb",
  "set_reference_frame",
  "set_reference_image",
  "web_create",
  "web_edit",
  "capture_views",
  "compare_to_reference",
  "export",
  "batch",
] as const;

const schemaByCommand = {
  add_primitive: addPrimitiveSchema,
  set_transform: setTransformSchema,
  set_material: setMaterialSchema,
  rename: renameSchema,
  duplicate: duplicateSchema,
  delete: deleteSchema,
  import_glb: importGlbSchema,
  set_reference_frame: setReferenceFrameSchema,
  set_reference_image: setReferenceImageSchema,
  web_create: webCreateSchema,
  web_edit: webEditSchema,
  capture_views: captureViewsSchema,
  compare_to_reference: compareToReferenceSchema,
  export: exportSchema,
  batch: batchCommandSchema,
} as const;

export function formatValidationError(error: import("zod").ZodError, input?: unknown): string {
  let validationError = error;
  if (input && typeof input === "object" && "command" in input) {
    const command = (input as { command?: unknown }).command;
    if (typeof command === "string" && !COMMAND_NAMES.includes(command as (typeof COMMAND_NAMES)[number])) {
      return `Unknown command "${command}". Allowed commands: ${COMMAND_NAMES.join(", ")}.`;
    }
    if (typeof command === "string" && command in schemaByCommand) {
      const parsed = schemaByCommand[command as keyof typeof schemaByCommand].safeParse(input);
      if (!parsed.success) validationError = parsed.error;
    }
  }
  const issues = validationError.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join(".") : "command";
    if (issue.code === "unrecognized_keys") {
      const allowed = issue.path.length === 0 ? COMMAND_NAMES.join(", ") : "only the documented fields for this command";
      return `${path}: unknown field(s) ${issue.keys.join(", ")}; allowed: ${allowed}.`;
    }
    if (issue.code === "invalid_value" && "values" in issue) {
      const values = issue.values.map((value) => JSON.stringify(value)).join(", ");
      const hint = path === "primitive" ? ` Allowed primitives: ${PRIMITIVE_TYPES.join(", ")}.` : "";
      return `${path}: must be one of ${values}.${hint}`;
    }
    return `${path}: ${issue.message}`;
  });
  return issues.join("; ") || "The command does not match the command schema.";
}

export function isValidSingleCommand(input: unknown): boolean {
  return !batchCommandSchema.safeParse(input).success && commandSchema.safeParse(input).success;
}
