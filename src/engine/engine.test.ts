import { describe, expect, it } from "vitest";
import { CommandEngine, get_environment, validateImageSize } from "./engine";
import { checkGlbFileSize, checkObjectTriangleBudget, checkSceneTriangleBudget, LEVEL_LIMITS, PRIMITIVE_TRIANGLES } from "./limits";
import { getCommandDocumentation, getToolDocumentation } from "./documentation";
import { captureViewsSchema, compareToReferenceSchema, mcpAnalyzeReferenceSchema, mcpCaptureViewsSchema, mcpSetReferenceFrameSchema, sceneStateSchema } from "./schemas";

function fixedIds(): () => string {
  let next = 1;
  return () => `test-${next++}`;
}

function addCube(id = "cube-1") {
  return { command: "add_primitive", primitive: "cube", id } as const;
}

function defaultTransform() {
  return { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
}

function defaultMaterial() {
  return { color: "#7C6FF5", metalness: 0, roughness: 0.5 };
}

describe("CommandEngine", () => {
  it("adds supported primitives with stable ids and a summary after each command", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    const result = engine.execute({ command: "add_primitive", primitive: "sphere", id: "sphere-stable" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toMatchObject({ objectCount: 1, sceneTriangles: PRIMITIVE_TRIANGLES.sphere, level: "weak" });
    expect(result.steps[0]?.summary.objectCount).toBe(1);
    expect(result.scene.objects[0]?.id).toBe("sphere-stable");
    const changed = engine.execute({ command: "set_transform", id: "sphere-stable", transform: { position: [1, 2, 3], rotation: [0, 90, 0], scale: [2, 2, 2] } });
    expect(changed.ok && changed.scene.objects[0]?.id).toBe("sphere-stable");
  });

  it("supports all six primitive types with their declared triangle counts", () => {
    const engine = new CommandEngine("medium", { idFactory: fixedIds() });
    const primitives = ["cube", "sphere", "cylinder", "cone", "plane", "torus"] as const;
    const result = engine.execute({ command: "batch", commands: primitives.map((primitive, index) => ({ command: "add_primitive", primitive, id: `shape-${index}` })) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.objectCount).toBe(6);
    expect(result.summary.sceneTriangles).toBe(Object.values(PRIMITIVE_TRIANGLES).reduce((sum, count) => sum + count, 0));
  });

  it("sets transform and complete PBR material, then renames the object", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    expect(engine.execute(addCube()).ok).toBe(true);
    const transform = { position: [1, -2, 3], rotation: [10, 20, 30], scale: [1.5, 1.5, 1.5] };
    expect(engine.execute({ command: "set_transform", id: "cube-1", transform }).ok).toBe(true);
    expect(engine.execute({ command: "set_material", id: "cube-1", material: { color: "#123ABC", metalness: 0.7, roughness: 0.2 } }).ok).toBe(true);
    expect(engine.execute({ command: "rename", id: "cube-1", name: "  Blue cube  " }).ok).toBe(true);
    expect(engine.getScene().objects[0]).toMatchObject({ name: "Blue cube", transform, material: { color: "#123ABC", metalness: 0.7, roughness: 0.2 } });
  });

  it("duplicates with a fresh id and deletes without changing the source object", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    expect(engine.execute(addCube()).ok).toBe(true);
    const duplicate = engine.execute({ command: "duplicate", id: "cube-1", new_id: "cube-copy" });
    expect(duplicate.ok && duplicate.scene.objects).toHaveLength(2);
    expect(engine.getScene().objects[1]).toMatchObject({ id: "cube-copy", name: "Cube copy", primitive: "cube" });
    expect(engine.execute({ command: "delete", id: "cube-copy" }).summary.objectCount).toBe(1);
    expect(engine.getScene().objects[0]?.id).toBe("cube-1");
  });

  it("rejects unknown commands, unknown fields, malformed transforms, and invalid PBR values", () => {
    const engine = new CommandEngine("weak");
    const unknown = engine.execute({ command: "merge_mesh" });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.message).toContain("Allowed commands");
    const extra = engine.execute({ ...addCube(), unexpected: true });
    expect(extra.ok).toBe(false);
    if (!extra.ok) expect(extra.error.message).toContain("unexpected");
    const bad = engine.execute({ command: "add_primitive", primitive: "pyramid" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.message).toContain("cube, sphere, cylinder, cone, plane, torus");
    const invalidMaterial = engine.execute({ command: "set_material", id: "missing", material: { color: "red", metalness: 2, roughness: -1 } });
    expect(invalidMaterial.ok).toBe(false);
    if (!invalidMaterial.ok) expect(invalidMaterial.error.message).toMatch(/material\.(color|metalness|roughness)/);
  });

  it("enforces per-object, scene, and image budgets with current and allowed values", () => {
    const objectCheck = checkObjectTriangleBudget(10_001, "weak");
    expect(objectCheck.ok).toBe(false);
    if (!objectCheck.ok) expect(objectCheck.failure).toMatchObject({ code: "OBJECT_TRIANGLE_LIMIT", allowed: 10_000, current: 0, attempted: 10_001 });
    const sceneCheck = checkSceneTriangleBudget(49_920, 960, "weak");
    expect(sceneCheck.ok).toBe(false);
    if (!sceneCheck.ok) expect(sceneCheck.failure).toMatchObject({ code: "SCENE_TRIANGLE_LIMIT", allowed: 50_000, current: 49_920, attempted: 50_880 });
    expect(validateImageSize(1_024, 512, "weak").ok).toBe(true);
    const imageCheck = validateImageSize(1_025, 512, "weak");
    expect(imageCheck.ok).toBe(false);
    if (!imageCheck.ok) expect(imageCheck.failure).toMatchObject({ code: "IMAGE_SIZE_LIMIT", allowed: 1_024, attempted: 1_025 });
  });

  it("validates capture_views defaults, object targets, image limits, and non-mutating history", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    expect(engine.execute(addCube()).ok).toBe(true);
    const defaults = captureViewsSchema.parse({ command: "capture_views" });
    expect(defaults).toMatchObject({ views: ["front", "back", "left", "right", "top", "three_quarter"], width: 512, height: 512, format: "png", contact_sheet: false });

    const captured = engine.execute({ command: "capture_views", object_id: "cube-1", views: ["front", "top"], contact_sheet: true });
    expect(captured.ok).toBe(true);
    expect(captured.steps[0]?.objectId).toBe("cube-1");
    expect(engine.getSummary().objectCount).toBe(1);
    expect(engine.undo().summary.objectCount).toBe(0);

    const tooLarge = engine.execute({ command: "capture_views", width: 1_025, height: 512 });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.error).toMatchObject({ code: "IMAGE_SIZE_LIMIT", allowed: 1_024, attempted: 1_025 });
    const duplicateAngle = engine.execute({ command: "capture_views", views: ["front", "front"] });
    expect(duplicateAngle.ok).toBe(false);
    const invalidTarget = engine.execute({ command: "capture_views", object_id: "missing" });
    expect(invalidTarget.ok).toBe(false);
    if (!invalidTarget.ok) expect(invalidTarget.error.code).toBe("OBJECT_NOT_FOUND");
    expect(engine.execute({ command: "batch", commands: [{ command: "capture_views" }] }).ok).toBe(false);
  });

  it("validates compare_to_reference options and keeps scene state and history unchanged", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    expect(engine.execute(addCube()).ok).toBe(true);
    const before = engine.getScene();
    expect(compareToReferenceSchema.parse({ command: "compare_to_reference" })).toMatchObject({
      angle: "front",
      search_best_view: false,
      background_tolerance: 24,
    });
    const compared = engine.execute({ command: "compare_to_reference", object_id: "cube-1", search_best_view: true, background_tolerance: 32 });
    expect(compared.ok).toBe(true);
    expect(engine.getScene()).toEqual(before);
    expect(engine.execute({ command: "compare_to_reference", background_tolerance: 129 }).ok).toBe(false);
    expect(engine.execute({ command: "compare_to_reference", object_id: "missing" }).ok).toBe(false);
    expect(engine.execute({ command: "batch", commands: [{ command: "compare_to_reference" }] }).ok).toBe(false);
    expect(engine.undo().summary.objectCount).toBe(0);
  });

  it("rolls an over-limit batch back atomically and reports the allowed/current scene totals", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    const result = engine.execute({
      command: "batch",
      commands: Array.from({ length: 53 }, (_, index) => ({ command: "add_primitive", primitive: "sphere", id: `sphere-${index}` })),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "SCENE_TRIANGLE_LIMIT", allowed: 50_000, current: 49_920, attempted: 50_880 });
    expect(engine.getSummary()).toMatchObject({ objectCount: 0, sceneTriangles: 0 });
  });

  it("rolls back a semantically invalid batch and returns no partial command results", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    const result = engine.execute({ command: "batch", commands: [addCube("temporary"), { command: "delete", id: "missing" }] });
    expect(result.ok).toBe(false);
    expect(result.steps).toEqual([]);
    expect(engine.getScene().objects).toEqual([]);
  });

  it("undoes and redoes single commands and whole batches", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    expect(engine.execute({ command: "batch", commands: [addCube("a"), addCube("b")] }).summary.objectCount).toBe(2);
    expect(engine.undo().summary.objectCount).toBe(0);
    expect(engine.redo().summary.objectCount).toBe(2);
    expect(engine.execute({ command: "rename", id: "a", name: "Renamed" }).summary.objects[0]?.name).toBe("Renamed");
    expect(engine.undo().summary.objects[0]?.name).toBe("Cube");
    expect(engine.redo().summary.objects[0]?.name).toBe("Renamed");
  });

  it("reports level, limits, counters, commands, and local/guest/mcp modes", () => {
    const engine = new CommandEngine("medium", { idFactory: fixedIds() });
    expect(engine.execute(addCube()).ok).toBe(true);
    const environment = get_environment(engine, "mcp");
    expect(environment).toMatchObject({
      mode: "mcp",
      level: "medium",
      limits: { objectTriangles: 50_000, sceneTriangles: 250_000, imageSize: 2_048 },
      counters: { objectCount: 1, sceneTriangles: 12, imageCount: 0, byPrimitive: { cube: 1 } },
    });
    expect(environment.availableCommands).toContain("batch");
    expect(environment.availableCommands).toContain("export");
    expect(environment.exportCapabilities).toEqual({ local: ["glb", "gltf", "obj", "stl", "ply"], remote: ["fbx"] });
    expect(engine.getEnvironment("guest").mode).toBe("guest");
  });

  it("validates export options without mutating the scene or allowing it in a batch", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    expect(engine.execute(addCube()).ok).toBe(true);
    const before = engine.getScene();
    const exported = engine.execute({ command: "export", format: "obj", name: "مجسم", axes: "Z-up", unit: "cm", include_materials: true });
    expect(exported.ok).toBe(true);
    expect(engine.getScene()).toEqual(before);
    expect(engine.execute({ command: "export", format: "usd", unexpected: true }).ok).toBe(false);
    expect(engine.execute({ command: "batch", commands: [{ command: "export", format: "glb" }] }).ok).toBe(false);
  });

  it("generates strict JSON Schema directly from the validated command schemas", () => {
    const docs = getCommandDocumentation();
    expect(docs.map((item) => item.name)).toEqual(["add_primitive", "set_transform", "set_material", "rename", "duplicate", "delete", "import_glb", "capture_views", "set_reference_frame", "set_reference_image", "web_create", "web_edit", "compare_to_reference", "export", "batch"]);
    const addSchema = docs[0]?.schema;
    expect(addSchema?.type).toBe("object");
    expect(addSchema?.additionalProperties).toBe(false);
    expect(addSchema?.properties).toHaveProperty("primitive");
    const captureDocs = docs.find((item) => item.name === "capture_views");
    expect(captureDocs?.description.en).toContain("camera metadata for every view");
    expect(captureDocs?.description.ar).toContain("بيانات الكاميرا دائمًا");
    const exportDocs = docs.find((item) => item.name === "export");
    expect(exportDocs?.schema.properties).toHaveProperty("format");
    expect(exportDocs?.description.en).toContain("remote FBX conversion");
    const compareDocs = docs.find((item) => item.name === "compare_to_reference");
    expect(compareDocs?.schema.properties).toHaveProperty("search_best_view");
    expect(compareDocs?.description.en).toContain("does not measure color or internal detail");
  });

  it("rejects invalid persisted states and accepts a valid scene document", () => {
    const scene = { level: "weak", objects: [{ id: "persisted", primitive: "cube", name: "Persisted", transform: defaultTransform(), material: defaultMaterial() }] };
    const restored = CommandEngine.fromState(scene, { idFactory: fixedIds() });
    expect(restored.getSummary()).toMatchObject({ objectCount: 1, sceneTriangles: 12 });
    expect(() => CommandEngine.fromState({ level: "unknown", objects: [] })).toThrow("Invalid scene state");
  });

  it("imports GLB analysis metadata atomically and includes imported limits in get_environment", () => {
    const engine = new CommandEngine("weak", { idFactory: fixedIds() });
    const result = engine.execute({
      command: "import_glb",
      assetId: "asset-1",
      name: "Imported triangle",
      source: { kind: "local", fileName: "triangle.glb" },
      triangles: 1,
      meshCount: 1,
      fileSizeBytes: 128,
      optimizedFileSizeBytes: 128,
      imageCount: 1,
      missingMaterialCount: 0,
      optimize: "auto",
      maxDimensionMeters: 2,
    });
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ objectCount: 1, sceneTriangles: 1, byPrimitive: { imported: 1 } });
    expect(result.scene.objects[0]).toMatchObject({ primitive: "imported", assetId: "asset-1", triangles: 1, meshCount: 1 });
    expect(get_environment(engine).counters).toMatchObject({ imageCount: 1, importedFileBytes: 128, byPrimitive: { imported: 1 } });
  });

  it("rejects GLB imports exceeding original or optimized file-size limits with exact values", () => {
    expect(LEVEL_LIMITS.weak.glbFileBytes).toBe(8 * 1024 * 1024);
    expect(checkGlbFileSize(LEVEL_LIMITS.weak.glbFileBytes + 1, "weak")).toMatchObject({
      ok: false,
      failure: { code: "GLB_FILE_SIZE_LIMIT", allowed: 8 * 1024 * 1024, attempted: 8 * 1024 * 1024 + 1 },
    });
    const engine = new CommandEngine("weak");
    const rejected = engine.execute({
      command: "import_glb",
      assetId: "too-large",
      name: "Too large",
      source: { kind: "local", fileName: "large.glb" },
      triangles: 1,
      meshCount: 1,
      fileSizeBytes: 100,
      optimizedFileSizeBytes: LEVEL_LIMITS.weak.glbFileBytes + 1,
      imageCount: 0,
      missingMaterialCount: 0,
      optimize: "auto",
      maxDimensionMeters: 2,
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.message).toContain("8,388,609 bytes; 8,388,608 allowed");
    expect(engine.getScene().objects).toHaveLength(0);
  });
  it("normalizes legacy scenes and persists reference metadata with atomic undo/redo", () => {
    const engine = CommandEngine.fromState({ level: "weak", objects: [] }, { idFactory: fixedIds() });
    expect(engine.getScene()).toMatchObject({ referenceFrames: [], referenceImages: [] });
    const frame = { command: "set_reference_frame", view: "front", image_width_px: 1024, image_height_px: 768, height_m: 1.8, anchor: "bottom", tolerance: 0.15 } as const;
    expect(engine.execute(frame).scene.referenceFrames).toEqual([{ view: "front", image_width_px: 1024, image_height_px: 768, height_m: 1.8, anchor: "bottom", tolerance: 0.15 }]);
    expect(engine.execute({ ...frame, height_m: 2, tolerance: 0.2 }).scene.referenceFrames[0]).toMatchObject({ height_m: 2, tolerance: 0.2 });
    expect(engine.execute({ command: "set_reference_image", view: "front", file_name: "front.png", width: 1024, height: 768, saved_at: "2026-12-15T00:00:00.000Z" }).ok).toBe(true);
    expect(engine.undo().scene.referenceImages).toEqual([]);
    expect(engine.redo().scene.referenceImages[0]).toMatchObject({ file_name: "front.png" });
    expect(engine.undo().scene.referenceImages).toEqual([]);
    expect(engine.undo().scene.referenceFrames[0]).toMatchObject({ height_m: 1.8, tolerance: 0.15 });
    expect(engine.redo().scene.referenceFrames[0]).toMatchObject({ height_m: 2, tolerance: 0.2 });
    for (const view of ["back", "left", "right"] as const) expect(engine.execute({ ...frame, view }).ok).toBe(true);
    expect(engine.execute({ ...frame, view: "top" }).ok).toBe(false);
    expect(engine.execute({ ...frame, view: "back", tolerance: 0.001 }).ok).toBe(false);
    expect(sceneStateSchema.parse({ level: "weak", objects: [] }).referenceFrames).toEqual([]);
  });
  it("validates Phase V MCP schemas, capture flags, environment tools, and generated bilingual docs", () => {
    expect(captureViewsSchema.parse({ command: "capture_views" })).toMatchObject({ overlay_reference: false, grid: false });
    expect(mcpCaptureViewsSchema.parse({}).overlay_reference).toBe(false);
    expect(mcpSetReferenceFrameSchema.parse({ view: "front", height_m: 1.8, anchor: "center" })).toMatchObject({ tolerance: 0.15 });
    expect(mcpAnalyzeReferenceSchema.parse({ view: "front" })).toMatchObject({ horizontal_segments: 16, vertical_segments: 16, include_grid: false });
    expect(mcpAnalyzeReferenceSchema.safeParse({ view: "front", horizontal_segments: 65 }).success).toBe(false);
    const engine = new CommandEngine();
    expect(engine.getEnvironment().availableCommands).toContain("set_reference_frame");
    expect(engine.getEnvironment().availableTools).toEqual(["analyze_reference", "set_reference_frame", "fill_web"]);
    expect(getToolDocumentation().map((tool) => tool.name)).toEqual(["set_reference_frame", "fill_web", "analyze_reference"]);
    expect(getToolDocumentation().every((tool) => Boolean(tool.description.ar && tool.description.en && tool.example))).toBe(true);
  });
});
