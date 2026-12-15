import { checkGlbFileSize, checkImageDimensions, checkObjectTriangleBudget, checkSceneTriangleBudget, LEVEL_LIMITS, PRIMITIVE_TRIANGLES, type LimitFailure, type QualityLevel, type PrimitiveType, type SceneObjectType } from "./limits";
import { commandSchema, sceneStateSchema, webGraphSchema, type Material, type ReferenceFrame, type ReferenceImage, type SceneObjectData, type SceneStateData, type SingleCommand, type Transform, type WebGraph } from "./schemas";
import { COMMAND_NAMES, formatValidationError } from "./validation";
import { WEB_FILL_LIMITS } from "./web-fill-limits";

export type ExecutionMode = "local" | "guest" | "mcp";
export const LOCAL_EXPORT_FORMATS = ["glb", "gltf", "obj", "stl", "ply"] as const;
export const REMOTE_EXPORT_FORMATS = ["fbx"] as const;

export interface ObjectSummary {
  id: string;
  name: string;
  primitive: SceneObjectType;
  triangles: number;
}

export interface SceneSummary {
  level: QualityLevel;
  objectCount: number;
  sceneTriangles: number;
  byPrimitive: Record<SceneObjectType, number>;
  limits: Readonly<{ objectTriangles: number; sceneTriangles: number; imageSize: number; glbFileBytes: number }>;
  objects: ObjectSummary[];
}

export interface EnvironmentSnapshot {
  mode: ExecutionMode;
  level: QualityLevel;
  limits: Readonly<{ objectTriangles: number; sceneTriangles: number; imageSize: number; glbFileBytes: number }>;
  counters: {
    objectCount: number;
    sceneTriangles: number;
    imageCount: number;
    importedFileBytes: number;
    webCount: number;
    webNodeCount: number;
    byPrimitive: Record<SceneObjectType, number>;
  };
  webFillLimits: typeof WEB_FILL_LIMITS[QualityLevel] & { maxTriangles: number };
  availableCommands: readonly string[];
  availableTools: readonly string[];
  exportCapabilities: { local: readonly string[]; remote: readonly string[] };
}

export interface EngineError {
  code: string;
  message: string;
  allowed?: number;
  current?: number;
  attempted?: number;
}

export interface CommandStepResult {
  command: string;
  summary: SceneSummary;
  objectId?: string;
}

export type OperationResult =
  | { ok: true; scene: SceneStateData; summary: SceneSummary; steps: CommandStepResult[] }
  | { ok: false; scene: SceneStateData; summary: SceneSummary; error: EngineError; steps: [] };

export interface EngineOptions {
  idFactory?: () => string;
}

type HistoryChange =
  | { kind: "insert"; index: number; object: SceneObjectData }
  | { kind: "remove"; index: number; object: SceneObjectData }
  | { kind: "replace"; index: number; before: SceneObjectData; after: SceneObjectData }
  | { kind: "referenceFrames"; before: ReferenceFrame[]; after: ReferenceFrame[] }
  | { kind: "referenceImages"; before: ReferenceImage[]; after: ReferenceImage[] }
  | { kind: "webs"; before: WebGraph[]; after: WebGraph[] };

const MAX_HISTORY_DEPTH = 100;
const PRIMITIVE_NAMES: Readonly<Record<PrimitiveType, string>> = Object.freeze({
  cube: "Cube",
  sphere: "Sphere",
  cylinder: "Cylinder",
  cone: "Cone",
  plane: "Plane",
  torus: "Torus",
});
const DEFAULT_TRANSFORM: Transform = {
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
};
const DEFAULT_MATERIAL: Material = {
  color: "#7C6FF5",
  metalness: 0,
  roughness: 0.5,
};

function cloneObject(object: SceneObjectData): SceneObjectData {
  return {
    ...object,
    transform: {
      position: [...object.transform.position],
      rotation: [...object.transform.rotation],
      scale: [...object.transform.scale],
    },
    material: { ...object.material },
  };
}

function cloneWeb(web: WebGraph): WebGraph {
  return { ...web, nodes: web.nodes.map((node) => ({ ...node, pos: [...node.pos] as [number, number, number] })), edges: web.edges.map((edge) => ({ ...edge })), mirror: { ...web.mirror } };
}

function cloneScene(scene: SceneStateData): SceneStateData {
  return { level: scene.level, objects: scene.objects.map(cloneObject), webs: (scene.webs ?? []).map(cloneWeb), referenceFrames: scene.referenceFrames.map((frame) => ({ ...frame })), referenceImages: scene.referenceImages.map((image) => ({ ...image })) };
}

function workingCopy(scene: SceneStateData): SceneStateData {
  return { level: scene.level, objects: [...scene.objects], webs: [...(scene.webs ?? [])], referenceFrames: [...scene.referenceFrames], referenceImages: [...scene.referenceImages] };
}

function objectTriangles(object: SceneObjectData): number {
  return object.primitive === "imported" ? object.triangles : PRIMITIVE_TRIANGLES[object.primitive];
}

function currentTriangles(scene: SceneStateData): number {
  return scene.objects.reduce((sum, object) => sum + objectTriangles(object), 0);
}

function summarize(scene: SceneStateData): SceneSummary {
  const byPrimitive: Record<SceneObjectType, number> = { cube: 0, sphere: 0, cylinder: 0, cone: 0, plane: 0, torus: 0, imported: 0 };
  const objects = scene.objects.map((object) => {
    byPrimitive[object.primitive] += 1;
    return { id: object.id, name: object.name, primitive: object.primitive, triangles: objectTriangles(object) };
  });
  return {
    level: scene.level,
    objectCount: scene.objects.length,
    sceneTriangles: currentTriangles(scene),
    byPrimitive,
    limits: { ...LEVEL_LIMITS[scene.level] },
    objects,
  };
}

function limitError(failure: LimitFailure): EngineError {
  return { code: failure.code, message: failure.message, allowed: failure.allowed, current: failure.current, attempted: failure.attempted };
}

function defaultIdFactory(): () => string {
  let sequence = 1;
  return () => `obj-${String(sequence++).padStart(6, "0")}`;
}

function copyName(name: string): string {
  const suffix = " copy";
  return `${name.slice(0, 60 - suffix.length)}${suffix}`;
}

function webEdgeKey(a: string, b: string): string { return [a, b].sort().join("\u0000"); }

function syncWebMirror(web: WebGraph, enabled: boolean, axis: "x" | "y" | "z", tolerance: number): string | undefined {
  const oldMirrorIds = new Set(web.nodes.filter((node) => node.mirrorOf).map((node) => node.id));
  const originalEdges = web.edges.filter((edge) => !oldMirrorIds.has(edge.a) && !oldMirrorIds.has(edge.b));
  web.nodes = web.nodes.filter((node) => !node.mirrorOf);
  web.edges = originalEdges;
  web.mirror = { enabled, axis, tolerance };
  if (!enabled) return;
  const component = axis === "x" ? 0 : axis === "y" ? 1 : 2;
  const originals = [...web.nodes];
  const mirrorIds = new Map<string, string>();
  for (const node of originals) {
    const pos = [...node.pos] as [number, number, number];
    pos[component] *= -1;
    const merged = originals.find((candidate) => Math.hypot(candidate.pos[0] - pos[0], candidate.pos[1] - pos[1], candidate.pos[2] - pos[2]) <= tolerance);
    if (merged) { mirrorIds.set(node.id, merged.id); continue; }
    let id = `mirror-${node.id}`;
    let suffix = 1;
    while (web.nodes.some((candidate) => candidate.id === id)) id = `mirror-${node.id}-${suffix++}`;
    web.nodes.push({ id, pos, radius: node.radius, tag: node.tag, mirrorOf: node.id });
    mirrorIds.set(node.id, id);
  }
  const existing = new Set(web.edges.map((edge) => webEdgeKey(edge.a, edge.b)));
  for (const edge of originalEdges) {
    const a = mirrorIds.get(edge.a) ?? edge.a;
    const b = mirrorIds.get(edge.b) ?? edge.b;
    if (a === b || existing.has(webEdgeKey(a, b))) continue;
    web.edges.push({ a, b });
    existing.add(webEdgeKey(a, b));
  }
  if (web.nodes.length > 128 || web.edges.length > 256) return "The mirrored Web would exceed 128 nodes or 256 edges.";
}

function applyWebOperation(web: WebGraph, operation: import("./schemas").WebEditOperation): string | undefined {
  switch (operation.op) {
    case "add_nodes": {
      const ids = new Set(web.nodes.map((node) => node.id));
      if (operation.nodes.some((node) => ids.has(node.id))) return "A Web node id already exists.";
      web.nodes.push(...operation.nodes.map((node) => ({ ...node, pos: [...node.pos] as [number, number, number] })));
      break;
    }
    case "move_nodes": {
      const ids = new Set(operation.nodes.map((node) => node.id));
      if (ids.size !== operation.nodes.length) return "move_nodes contains duplicate ids.";
      for (const move of operation.nodes) {
        const node = web.nodes.find((item) => item.id === move.id);
        if (!node) return `Web node "${move.id}" was not found.`;
        node.pos = [...move.pos];
      }
      break;
    }
    case "remove_nodes": {
      const ids = new Set(operation.ids);
      if (ids.size !== operation.ids.length) return "remove_nodes contains duplicate ids.";
      if (operation.ids.some((id) => !web.nodes.some((node) => node.id === id))) return "A Web node to remove was not found.";
      for (const node of web.nodes) if (node.mirrorOf && ids.has(node.mirrorOf)) ids.add(node.id);
      web.nodes = web.nodes.filter((node) => !ids.has(node.id));
      web.edges = web.edges.filter((edge) => !ids.has(edge.a) && !ids.has(edge.b));
      break;
    }
    case "connect": {
      if (operation.a === operation.b || !web.nodes.some((node) => node.id === operation.a) || !web.nodes.some((node) => node.id === operation.b)) return "connect requires two existing, different Web nodes.";
      if (web.edges.some((edge) => webEdgeKey(edge.a, edge.b) === webEdgeKey(operation.a, operation.b))) return "That Web edge already exists.";
      web.edges.push({ a: operation.a, b: operation.b });
      break;
    }
    case "disconnect": {
      const index = web.edges.findIndex((edge) => webEdgeKey(edge.a, edge.b) === webEdgeKey(operation.a, operation.b));
      if (index < 0) return "That Web edge was not found.";
      web.edges.splice(index, 1);
      break;
    }
    case "set_radius": {
      const node = web.nodes.find((item) => item.id === operation.id);
      if (!node) return `Web node "${operation.id}" was not found.`;
      node.radius = operation.radius;
      break;
    }
    case "mirror": return syncWebMirror(web, operation.enabled, operation.axis, operation.tolerance);
  }
  if (web.mirror.enabled) return syncWebMirror(web, true, web.mirror.axis, web.mirror.tolerance);
  if (web.nodes.length > 128 || web.edges.length > 256) return "A Web is limited to 128 nodes and 256 edges.";
}

export class CommandEngine {
  private current: SceneStateData;
  private readonly idFactory: () => string;
  private readonly undoStack: HistoryChange[][] = [];
  private readonly redoStack: HistoryChange[][] = [];

  constructor(level: QualityLevel = "weak", options: EngineOptions = {}) {
    this.current = { level, objects: [], webs: [], referenceFrames: [], referenceImages: [] };
    this.idFactory = options.idFactory ?? defaultIdFactory();
  }

  static fromState(input: unknown, options: EngineOptions = {}): CommandEngine {
    const parsed = sceneStateSchema.safeParse(input);
    if (!parsed.success) throw new TypeError(`Invalid scene state: ${formatValidationError(parsed.error, input)}`);
    const engine = new CommandEngine(parsed.data.level, options);
    const total = currentTriangles(parsed.data);
    for (const object of parsed.data.objects) {
      const objectCheck = checkObjectTriangleBudget(objectTriangles(object), parsed.data.level);
      if (!objectCheck.ok) throw new RangeError(objectCheck.failure.message);
    }
    const sceneCheck = checkSceneTriangleBudget(0, total, parsed.data.level);
    if (!sceneCheck.ok) throw new RangeError(sceneCheck.failure.message);
    const ids = new Set<string>();
    for (const object of parsed.data.objects) {
      if (ids.has(object.id)) throw new TypeError(`Invalid scene state: duplicate object id "${object.id}".`);
      ids.add(object.id);
    }
    engine.current = cloneScene(parsed.data);
    return engine;
  }

  getScene(): SceneStateData {
    return cloneScene(this.current);
  }

  getSummary(): SceneSummary {
    return summarize(this.current);
  }

  getEnvironment(mode: ExecutionMode = "local"): EnvironmentSnapshot {
    return get_environment(this, mode);
  }

  execute(input: unknown): OperationResult {
    const parsed = commandSchema.safeParse(input);
    if (!parsed.success) return this.failure({ code: "INVALID_COMMAND", message: formatValidationError(parsed.error, input) });

    const commands: readonly SingleCommand[] = parsed.data.command === "batch" ? parsed.data.commands : [parsed.data];
    const draft = workingCopy(this.current);
    const changes: HistoryChange[] = [];
    const steps: CommandStepResult[] = [];

    for (const command of commands) {
      const applied = this.applySingle(draft, command, changes);
      if (!applied.ok) return this.failure(applied.error);
      steps.push({ command: command.command, summary: summarize(draft), ...(applied.objectId ? { objectId: applied.objectId } : {}) });
    }

    this.current = draft;
    if (changes.length > 0) {
      this.pushHistory(this.undoStack, changes);
      this.redoStack.length = 0;
    }
    return { ok: true, scene: cloneScene(this.current), summary: summarize(this.current), steps };
  }

  undo(): OperationResult {
    const changes = this.undoStack.pop();
    if (!changes) return this.failure({ code: "NOTHING_TO_UNDO", message: "There is no command to undo." });
    const draft = workingCopy(this.current);
    for (let index = changes.length - 1; index >= 0; index -= 1) this.applyHistoryChange(draft, changes[index]!, "undo");
    this.current = draft;
    this.redoStack.push(changes);
    return { ok: true, scene: cloneScene(this.current), summary: summarize(this.current), steps: [{ command: "undo", summary: summarize(this.current) }] };
  }

  redo(): OperationResult {
    const changes = this.redoStack.pop();
    if (!changes) return this.failure({ code: "NOTHING_TO_REDO", message: "There is no command to redo." });
    const draft = workingCopy(this.current);
    for (const change of changes) this.applyHistoryChange(draft, change, "redo");
    this.current = draft;
    this.undoStack.push(changes);
    return { ok: true, scene: cloneScene(this.current), summary: summarize(this.current), steps: [{ command: "redo", summary: summarize(this.current) }] };
  }

  private applySingle(scene: SceneStateData, command: SingleCommand, changes: HistoryChange[]): { ok: true; objectId?: string } | { ok: false; error: EngineError } {
    switch (command.command) {
      case "add_primitive": {
        const id = command.id ?? this.nextAvailableId(scene);
        if (scene.objects.some((object) => object.id === id)) return { ok: false, error: { code: "DUPLICATE_ID", message: `Object id "${id}" already exists.` } };
        const triangles = PRIMITIVE_TRIANGLES[command.primitive];
        const objectCheck = checkObjectTriangleBudget(triangles, scene.level);
        if (!objectCheck.ok) return { ok: false, error: limitError(objectCheck.failure) };
        const sceneCheck = checkSceneTriangleBudget(currentTriangles(scene), triangles, scene.level);
        if (!sceneCheck.ok) return { ok: false, error: limitError(sceneCheck.failure) };
        const object: SceneObjectData = {
          id,
          primitive: command.primitive,
          name: (command.name ?? PRIMITIVE_NAMES[command.primitive]).trim(),
          transform: command.transform ? { position: [...command.transform.position], rotation: [...command.transform.rotation], scale: [...command.transform.scale] } : cloneObject({ id, primitive: command.primitive, name: PRIMITIVE_NAMES[command.primitive], transform: DEFAULT_TRANSFORM, material: DEFAULT_MATERIAL }).transform,
          material: command.material ? { ...command.material } : { ...DEFAULT_MATERIAL },
        };
        const index = scene.objects.length;
        scene.objects.push(object);
        changes.push({ kind: "insert", index, object });
        return { ok: true, objectId: id };
      }
      case "set_transform": {
        const index = scene.objects.findIndex((object) => object.id === command.id);
        if (index < 0) return { ok: false, error: this.missingObject(command.id) };
        const before = scene.objects[index]!;
        const after: SceneObjectData = { ...before, transform: { position: [...command.transform.position], rotation: [...command.transform.rotation], scale: [...command.transform.scale] } };
        scene.objects[index] = after;
        changes.push({ kind: "replace", index, before, after });
        return { ok: true, objectId: command.id };
      }
      case "set_material": {
        const index = scene.objects.findIndex((object) => object.id === command.id);
        if (index < 0) return { ok: false, error: this.missingObject(command.id) };
        const before = scene.objects[index]!;
        const after: SceneObjectData = { ...before, material: { ...command.material } };
        scene.objects[index] = after;
        changes.push({ kind: "replace", index, before, after });
        return { ok: true, objectId: command.id };
      }
      case "rename": {
        const index = scene.objects.findIndex((object) => object.id === command.id);
        if (index < 0) return { ok: false, error: this.missingObject(command.id) };
        const before = scene.objects[index]!;
        const after: SceneObjectData = { ...before, name: command.name.trim() };
        scene.objects[index] = after;
        changes.push({ kind: "replace", index, before, after });
        return { ok: true, objectId: command.id };
      }
      case "duplicate": {
        const sourceIndex = scene.objects.findIndex((object) => object.id === command.id);
        if (sourceIndex < 0) return { ok: false, error: this.missingObject(command.id) };
        const source = scene.objects[sourceIndex]!;
        const triangles = objectTriangles(source);
        const objectCheck = checkObjectTriangleBudget(triangles, scene.level);
        if (!objectCheck.ok) return { ok: false, error: limitError(objectCheck.failure) };
        const sceneCheck = checkSceneTriangleBudget(currentTriangles(scene), triangles, scene.level);
        if (!sceneCheck.ok) return { ok: false, error: limitError(sceneCheck.failure) };
        const id = command.new_id ?? this.nextAvailableId(scene);
        if (scene.objects.some((object) => object.id === id)) return { ok: false, error: { code: "DUPLICATE_ID", message: `Object id "${id}" already exists.` } };
        const duplicate: SceneObjectData = { ...cloneObject(source), id, name: (command.name ?? copyName(source.name)).trim() };
        const index = scene.objects.length;
        scene.objects.push(duplicate);
        changes.push({ kind: "insert", index, object: duplicate });
        return { ok: true, objectId: id };
      }
      case "import_glb": {
        if (command.source_web_id && !scene.webs.some((web) => web.id === command.source_web_id)) return { ok: false, error: { code: "WEB_NOT_FOUND", message: `Source Web "${command.source_web_id}" was not found.` } };
        const replacementIndex = command.source_web_id ? scene.objects.findIndex((object) => object.primitive === "imported" && object.source_web_id === command.source_web_id) : -1;
        const previous = replacementIndex >= 0 ? scene.objects[replacementIndex]! : undefined;
        const fileCheck = checkGlbFileSize(command.fileSizeBytes, scene.level);
        if (!fileCheck.ok) return { ok: false, error: limitError(fileCheck.failure) };
        const optimizedFileCheck = checkGlbFileSize(command.optimizedFileSizeBytes, scene.level);
        if (!optimizedFileCheck.ok) return { ok: false, error: { ...limitError(optimizedFileCheck.failure), message: `Optimized GLB still exceeds the level file limit: ${command.optimizedFileSizeBytes.toLocaleString("en-US")} bytes; ${optimizedFileCheck.failure.allowed.toLocaleString("en-US")} allowed for level ${scene.level}.` } };
        const objectCheck = checkObjectTriangleBudget(command.triangles, scene.level);
        if (!objectCheck.ok) return { ok: false, error: limitError(objectCheck.failure) };
        const sceneCheck = checkSceneTriangleBudget(currentTriangles(scene) - (previous ? objectTriangles(previous) : 0), command.triangles, scene.level);
        if (!sceneCheck.ok) return { ok: false, error: limitError(sceneCheck.failure) };
        const id = previous?.id ?? command.id ?? this.nextAvailableId(scene);
        if (!previous && scene.objects.some((object) => object.id === id)) return { ok: false, error: { code: "DUPLICATE_ID", message: `Object id "${id}" already exists.` } };
        const object: SceneObjectData = {
          id,
          primitive: "imported",
          name: command.name.trim(),
          transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          material: { ...DEFAULT_MATERIAL },
          assetId: command.assetId,
          triangles: command.triangles,
          meshCount: command.meshCount,
          fileSizeBytes: command.fileSizeBytes,
          optimizedFileSizeBytes: command.optimizedFileSizeBytes,
          imageCount: command.imageCount,
          missingMaterialCount: command.missingMaterialCount,
          ...(command.source_web_id ? { source_web_id: command.source_web_id } : {}),
          ...(command.fill_mode ? { fill_mode: command.fill_mode } : {}),
          ...(command.fill_resolution !== undefined ? { fill_resolution: command.fill_resolution } : {}),
          ...(command.fill_smooth !== undefined ? { fill_smooth: command.fill_smooth } : {}),
        };
        if (previous && replacementIndex >= 0) {
          scene.objects[replacementIndex] = object;
          changes.push({ kind: "replace", index: replacementIndex, before: previous, after: object });
        } else {
          const index = scene.objects.length;
          scene.objects.push(object);
          changes.push({ kind: "insert", index, object });
        }
        return { ok: true, objectId: id };
      }
      case "capture_views": {
        if (command.object_id && !scene.objects.some((object) => object.id === command.object_id)) {
          return { ok: false, error: this.missingObject(command.object_id) };
        }
        const imageCheck = validateImageSize(command.width, command.height, scene.level);
        if (!imageCheck.ok) return { ok: false, error: limitError(imageCheck.failure) };
        return { ok: true, ...(command.object_id ? { objectId: command.object_id } : {}) };
      }
      case "set_reference_frame": {
        const before = scene.referenceFrames.map((frame) => ({ ...frame }));
        const { command: _command, ...frameData } = command;
        const frame: ReferenceFrame = frameData;
        const index = scene.referenceFrames.findIndex((existing) => existing.view === frame.view);
        if (index < 0 && scene.referenceFrames.length >= 4) return { ok: false, error: { code: "REFERENCE_FRAME_LIMIT", message: "At most four reference frames may be stored." } };
        if (index >= 0) scene.referenceFrames[index] = frame;
        else scene.referenceFrames.push(frame);
        changes.push({ kind: "referenceFrames", before, after: scene.referenceFrames.map((item) => ({ ...item })) });
        return { ok: true };
      }
      case "set_reference_image": {
        const before = scene.referenceImages.map((image) => ({ ...image }));
        const index = scene.referenceImages.findIndex((existing) => existing.view === command.view);
        if (command.remove) {
          if (index >= 0) scene.referenceImages.splice(index, 1);
        } else {
          if (index < 0 && scene.referenceImages.length >= 4) return { ok: false, error: { code: "REFERENCE_IMAGE_LIMIT", message: "At most four reference images may be stored." } };
          const image: ReferenceImage = { view: command.view, file_name: command.file_name!, width: command.width!, height: command.height!, saved_at: command.saved_at! };
          if (index >= 0) scene.referenceImages[index] = image;
          else scene.referenceImages.push(image);
        }
        changes.push({ kind: "referenceImages", before, after: scene.referenceImages.map((item) => ({ ...item })) });
        return { ok: true };
      }
      case "web_create": {
        if (scene.webs.length >= 16) return { ok: false, error: { code: "WEB_LIMIT", message: "A scene can contain at most 16 Web graphs." } };
        let id = command.id ?? `web-${this.idFactory()}`;
        let suffix = 1;
        while (scene.webs.some((web) => web.id === id)) {
          if (command.id) return { ok: false, error: { code: "DUPLICATE_WEB_ID", message: `Web id "${id}" already exists.` } };
          id = `web-${this.idFactory()}-${suffix++}`;
        }
        const web = webGraphSchema.parse({ id, name: command.name.trim(), nodes: [], edges: [], mirror: { enabled: false, axis: "x", tolerance: 0.05 } });
        const before = scene.webs.map(cloneWeb);
        scene.webs.push(web);
        changes.push({ kind: "webs", before, after: scene.webs.map(cloneWeb) });
        return { ok: true, objectId: id };
      }
      case "web_edit": {
        const index = scene.webs.findIndex((web) => web.id === command.web_id);
        if (index < 0) return { ok: false, error: { code: "WEB_NOT_FOUND", message: `Web "${command.web_id}" was not found.` } };
        const before = scene.webs.map(cloneWeb);
        const edited = cloneWeb(scene.webs[index]!);
        for (const operation of command.operations) {
          const error = applyWebOperation(edited, operation);
          if (error) return { ok: false, error: { code: "INVALID_WEB_EDIT", message: error } };
        }
        const parsedWeb = webGraphSchema.safeParse(edited);
        if (!parsedWeb.success) return { ok: false, error: { code: "INVALID_WEB_EDIT", message: formatValidationError(parsedWeb.error, edited) } };
        scene.webs[index] = parsedWeb.data;
        changes.push({ kind: "webs", before, after: scene.webs.map(cloneWeb) });
        return { ok: true, objectId: command.web_id };
      }
      case "compare_to_reference": {
        if (command.object_id && !scene.objects.some((object) => object.id === command.object_id)) {
          return { ok: false, error: this.missingObject(command.object_id) };
        }
        return { ok: true, ...(command.object_id ? { objectId: command.object_id } : {}) };
      }
      case "export": {
        return { ok: true };
      }
      case "delete": {
        const index = scene.objects.findIndex((object) => object.id === command.id);
        if (index < 0) return { ok: false, error: this.missingObject(command.id) };
        const [object] = scene.objects.splice(index, 1);
        changes.push({ kind: "remove", index, object: object! });
        return { ok: true, objectId: command.id };
      }
    }
  }

  private applyHistoryChange(scene: SceneStateData, change: HistoryChange, direction: "undo" | "redo"): void {
    if (direction === "undo") {
      if (change.kind === "insert") {
        const index = scene.objects.findIndex((object) => object.id === change.object.id);
        if (index >= 0) scene.objects.splice(index, 1);
      } else if (change.kind === "remove") {
        scene.objects.splice(Math.min(change.index, scene.objects.length), 0, change.object);
      } else if (change.kind === "replace") {
        scene.objects[change.index] = change.before;
      } else if (change.kind === "referenceFrames") {
        scene.referenceFrames = change.before.map((frame) => ({ ...frame }));
      } else if (change.kind === "referenceImages") {
        scene.referenceImages = change.before.map((image) => ({ ...image }));
      } else {
        scene.webs = change.before.map(cloneWeb);
      }
      return;
    }
    if (change.kind === "insert") {
      scene.objects.splice(Math.min(change.index, scene.objects.length), 0, change.object);
    } else if (change.kind === "remove") {
      const index = scene.objects.findIndex((object) => object.id === change.object.id);
      if (index >= 0) scene.objects.splice(index, 1);
    } else if (change.kind === "replace") {
      scene.objects[change.index] = change.after;
    } else if (change.kind === "referenceFrames") {
      scene.referenceFrames = change.after.map((frame) => ({ ...frame }));
    } else if (change.kind === "referenceImages") {
      scene.referenceImages = change.after.map((image) => ({ ...image }));
    } else {
      scene.webs = change.after.map(cloneWeb);
    }
  }

  private nextAvailableId(scene: SceneStateData): string {
    let candidate = this.idFactory();
    while (scene.objects.some((object) => object.id === candidate)) candidate = this.idFactory();
    return candidate;
  }

  private missingObject(id: string): EngineError {
    return { code: "OBJECT_NOT_FOUND", message: `Object "${id}" was not found in the current scene.` };
  }

  private pushHistory(stack: HistoryChange[][], changes: HistoryChange[]): void {
    stack.push(changes);
    if (stack.length > MAX_HISTORY_DEPTH) stack.shift();
  }

  private failure(error: EngineError): OperationResult {
    return { ok: false, scene: cloneScene(this.current), summary: summarize(this.current), error, steps: [] };
  }
}

export function get_environment(source: CommandEngine | SceneStateData, mode: ExecutionMode = "local"): EnvironmentSnapshot {
  const scene = source instanceof CommandEngine ? source.getScene() : cloneScene(source);
  const summary = summarize(scene);
  return {
    mode,
    level: scene.level,
      limits: { ...summary.limits },
      counters: {
        objectCount: summary.objectCount,
        sceneTriangles: summary.sceneTriangles,
        imageCount: scene.objects.reduce((sum, object) => sum + (object.primitive === "imported" ? object.imageCount : 0), 0),
        importedFileBytes: scene.objects.reduce((sum, object) => sum + (object.primitive === "imported" ? object.fileSizeBytes : 0), 0),
        webCount: scene.webs.length,
        webNodeCount: scene.webs.reduce((sum, web) => sum + web.nodes.length, 0),
        byPrimitive: { ...summary.byPrimitive },
    },
    availableCommands: [...COMMAND_NAMES],
    availableTools: ["analyze_reference", "set_reference_frame", "fill_web"],
    webFillLimits: { ...WEB_FILL_LIMITS[scene.level], maxTriangles: LEVEL_LIMITS[scene.level].objectTriangles },
    exportCapabilities: { local: [...LOCAL_EXPORT_FORMATS], remote: [...REMOTE_EXPORT_FORMATS] },
  };
}

export function validateImageSize(width: number, height: number, level: QualityLevel): LimitCheckResult {
  return checkImageDimensions(width, height, level);
}

export type LimitCheckResult = ReturnType<typeof checkImageDimensions>;
