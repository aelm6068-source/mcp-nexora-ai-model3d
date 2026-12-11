import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import { checkGlbFileSize, LEVEL_LIMITS, checkSceneTriangleBudget, checkObjectTriangleBudget, type QualityLevel } from "./engine/limits";
import { readGlbDocument, glbUsesExtension } from "./engine/glb-format";
import type { StoredAssetAnalysis, StoredTextureAnalysis } from "./design-storage";

export interface GlbPreparationOptions {
  level: QualityLevel;
  currentSceneTriangles: number;
  maxDimensionMeters: number;
  optimize: "auto" | "off";
  renderer: THREE.WebGLRenderer;
  resourceBaseUrl?: string;
}

export interface GlbPreparationResult {
  original: Blob;
  optimized: Blob;
  scene: THREE.Group;
  analysis: StoredAssetAnalysis;
  accepted: boolean;
  rejectionReasons: string[];
  sourceJson: Record<string, unknown>;
}

export class GlbImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GlbImportError";
  }
}

const MAX_SIMPLIFICATION_ERROR = 0.025;
const MAX_ANALYZED_MESHES = 100_000;

function extensionDecoderPath(name: "draco" | "basis"): string {
  const base = import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
  return new URL(`${base}decoders/${name}/`, window.location.origin).href;
}

export async function parseGlbBlob(blob: Blob, renderer: THREE.WebGLRenderer, resourceBaseUrl = ""): Promise<THREE.Group> {
  const bytes = await blob.arrayBuffer();
  const document = readGlbDocument(bytes);
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const loader = new GLTFLoader();
  let dracoLoader: InstanceType<(typeof import("three/addons/loaders/DRACOLoader.js"))["DRACOLoader"]> | null = null;
  let ktx2Loader: InstanceType<(typeof import("three/addons/loaders/KTX2Loader.js"))["KTX2Loader"]> | null = null;

  if (glbUsesExtension(document, "KHR_draco_mesh_compression")) {
    const { DRACOLoader } = await import("three/addons/loaders/DRACOLoader.js");
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(extensionDecoderPath("draco"));
    dracoLoader.setWorkerLimit(1);
    loader.setDRACOLoader(dracoLoader);
  }
  if (glbUsesExtension(document, "KHR_meshopt_compression") || glbUsesExtension(document, "EXT_meshopt_compression")) {
    const { MeshoptDecoder } = await import("meshoptimizer/decoder");
    await MeshoptDecoder.ready;
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  if (glbUsesExtension(document, "KHR_texture_basisu")) {
    const { KTX2Loader } = await import("three/addons/loaders/KTX2Loader.js");
    ktx2Loader = new KTX2Loader();
    ktx2Loader.setTranscoderPath(extensionDecoderPath("basis"));
    ktx2Loader.setWorkerLimit(1);
    ktx2Loader.detectSupport(renderer);
    loader.setKTX2Loader(ktx2Loader);
  }

  try {
    const gltf = await loader.parseAsync(bytes, resourceBaseUrl);
    return gltf.scene;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown GLB parse error.";
    if (/fetch|cors|cross-origin|network/i.test(message)) {
      throw new GlbImportError(`Could not load a GLB resource. The remote server may block CORS or an external resource; use a self-contained GLB or a CORS-enabled URL. ${message}`);
    }
    throw new GlbImportError(`Could not parse GLB: ${message}`);
  } finally {
    dracoLoader?.dispose();
    ktx2Loader?.dispose();
  }
}

function meshTriangleCount(mesh: THREE.Mesh): number {
  const geometry = mesh.geometry;
  const count = geometry.index?.count ?? geometry.getAttribute("position")?.count ?? 0;
  const drawCount = Number.isFinite(geometry.drawRange.count) ? Math.min(count, geometry.drawRange.count) : count;
  return Math.floor(drawCount / 3);
}

function visitMeshes(scene: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
}

function getTextureDimensions(texture: THREE.Texture): { width: number; height: number; source: CanvasImageSource | null } {
  const image = texture.image as (CanvasImageSource & { width?: number; height?: number; videoWidth?: number; videoHeight?: number }) | undefined;
  if (!image) return { width: 0, height: 0, source: null };
  const width = image.videoWidth || image.width || 0;
  const height = image.videoHeight || image.height || 0;
  return { width, height, source: image as CanvasImageSource };
}

function collectTextures(scene: THREE.Object3D): Array<{ texture: THREE.Texture; name: string; width: number; height: number }> {
  const seen = new Set<string>();
  const result: Array<{ texture: THREE.Texture; name: string; width: number; height: number }> = [];
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (!(value as THREE.Texture | undefined)?.isTexture) continue;
        const texture = value as THREE.Texture;
        if (seen.has(texture.uuid)) continue;
        seen.add(texture.uuid);
        const dimensions = getTextureDimensions(texture);
        result.push({ texture, name: texture.name || `Texture ${result.length + 1}`, width: dimensions.width, height: dimensions.height });
      }
    }
  });
  return result;
}

function missingMaterialCount(sourceJson: Record<string, unknown>): number {
  let count = 0;
  const meshes = sourceJson["meshes"];
  if (!Array.isArray(meshes)) return 0;
  for (const mesh of meshes) {
    if (!mesh || typeof mesh !== "object" || !Array.isArray((mesh as Record<string, unknown>)["primitives"])) continue;
    for (const primitive of (mesh as { primitives: unknown[] }).primitives) {
      if (primitive && typeof primitive === "object" && !Number.isInteger((primitive as Record<string, unknown>)["material"])) count += 1;
    }
  }
  return count;
}

function normalizeModel(scene: THREE.Group, maxDimensionMeters: number): void {
  scene.updateMatrixWorld(true);
  let bounds = new THREE.Box3().setFromObject(scene);
  if (bounds.isEmpty()) throw new GlbImportError("The GLB contains no renderable mesh geometry.");
  const initialSize = bounds.getSize(new THREE.Vector3());
  const largest = Math.max(initialSize.x, initialSize.y, initialSize.z);
  if (!Number.isFinite(largest) || largest <= 1e-9) throw new GlbImportError("The GLB has zero or invalid dimensions and cannot be normalized.");
  scene.scale.multiplyScalar(maxDimensionMeters / largest);
  scene.updateMatrixWorld(true);
  bounds = new THREE.Box3().setFromObject(scene);
  const center = bounds.getCenter(new THREE.Vector3());
  scene.position.x -= center.x;
  scene.position.z -= center.z;
  scene.position.y -= bounds.min.y;
  scene.updateMatrixWorld(true);
}

function toFloatAttribute(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, components: number): Float32Array {
  const result = new Float32Array(attribute.count * components);
  for (let index = 0; index < attribute.count; index += 1) {
    for (let component = 0; component < components; component += 1) {
      result[index * components + component] = component < attribute.itemSize ? attribute.getComponent(index, component) : 0;
    }
  }
  return result;
}

function simplifyGroup(
  indices: Uint32Array,
  positions: Float32Array,
  packedAttributes: Float32Array,
  attributeStride: number,
  attributeWeights: number[],
  targetIndexCount: number,
): Uint32Array {
  if (indices.length <= targetIndexCount || indices.length < 6 || targetIndexCount < 3) return indices;
  const result = attributeStride > 0
    ? MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, packedAttributes, attributeStride, attributeWeights, null, targetIndexCount, MAX_SIMPLIFICATION_ERROR)
    : MeshoptSimplifier.simplify(indices, positions, 3, targetIndexCount, MAX_SIMPLIFICATION_ERROR);
  const simplified = result[0];
  return simplified.length >= 3 && simplified.length < indices.length ? simplified : indices;
}

async function simplifyScene(scene: THREE.Object3D, targetTriangles: number): Promise<{ triangles: number; changed: boolean }> {
  if (!MeshoptSimplifier.supported) return { triangles: visitMeshes(scene).reduce((sum, mesh) => sum + meshTriangleCount(mesh), 0), changed: false };
  await MeshoptSimplifier.ready;
  const meshes = visitMeshes(scene);
  const before = meshes.reduce((sum, mesh) => sum + meshTriangleCount(mesh), 0);
  if (before <= targetTriangles || before === 0) return { triangles: before, changed: false };
  let changed = false;
  let remainingTriangles = targetTriangles;
  let remainingSourceTriangles = before;
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    const positionAttribute = geometry.getAttribute("position");
    if (!positionAttribute || positionAttribute.count < 3) continue;
    const sourceIndices = geometry.index
      ? Uint32Array.from({ length: geometry.index.count }, (_, index) => geometry.index!.getX(index))
      : Uint32Array.from({ length: positionAttribute.count }, (_, index) => index);
    const sourceTriangles = Math.floor(sourceIndices.length / 3);
    const proportionTarget = remainingSourceTriangles > 0 ? Math.floor(remainingTriangles * sourceTriangles / remainingSourceTriangles) : 0;
    const targetIndicesPerMesh = Math.max(3, Math.min(sourceIndices.length, Math.floor(proportionTarget) * 3));
    const positions = toFloatAttribute(positionAttribute, 3);
    const normalAttribute = geometry.getAttribute("normal");
    const uvAttribute = geometry.getAttribute("uv");
    const normalData = normalAttribute ? toFloatAttribute(normalAttribute, 3) : new Float32Array();
    const uvData = uvAttribute ? toFloatAttribute(uvAttribute, 2) : new Float32Array();
    const attributeStride = (normalAttribute ? 3 : 0) + (uvAttribute ? 2 : 0);
    const packedAttributes = attributeStride > 0 ? new Float32Array(positionAttribute.count * attributeStride) : new Float32Array();
    const weights: number[] = [];
    let componentOffset = 0;
    if (normalAttribute) {
      weights.push(0.25, 0.25, 0.25);
      for (let vertex = 0; vertex < positionAttribute.count; vertex += 1) packedAttributes.set(normalData.subarray(vertex * 3, vertex * 3 + 3), vertex * attributeStride + componentOffset);
      componentOffset += 3;
    }
    if (uvAttribute) {
      weights.push(2, 2);
      for (let vertex = 0; vertex < positionAttribute.count; vertex += 1) packedAttributes.set(uvData.subarray(vertex * 2, vertex * 2 + 2), vertex * attributeStride + componentOffset);
    }

    const originalGroups = geometry.groups.length > 0
      ? geometry.groups.map((group) => ({ start: group.start, count: group.count, materialIndex: group.materialIndex }))
      : [{ start: 0, count: sourceIndices.length, materialIndex: 0 }];
    const outputIndices: number[] = [];
    const outputGroups: Array<{ start: number; count: number; materialIndex: number }> = [];
    for (const group of originalGroups) {
      const start = Math.max(0, group.start);
      const end = Math.min(sourceIndices.length, start + group.count);
      const groupIndices = sourceIndices.slice(start, end - ((end - start) % 3));
      const groupTarget = Math.max(3, Math.min(groupIndices.length, Math.floor(groupIndices.length / 3 * targetIndicesPerMesh / Math.max(1, sourceIndices.length)) * 3));
      const simplified = simplifyGroup(groupIndices, positions, packedAttributes, attributeStride, weights, groupTarget);
      const outputStart = outputIndices.length;
      outputIndices.push(...simplified);
      outputGroups.push({ start: outputStart, count: simplified.length, materialIndex: group.materialIndex ?? 0 });
      if (simplified.length < groupIndices.length) changed = true;
    }
    if (outputIndices.length >= 3 && outputIndices.length < sourceIndices.length) {
      geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(outputIndices), 1));
      geometry.clearGroups();
      for (const group of outputGroups) geometry.addGroup(group.start, group.count, group.materialIndex);
    }
    remainingTriangles = Math.max(0, remainingTriangles - Math.floor(outputIndices.length / 3));
    remainingSourceTriangles = Math.max(0, remainingSourceTriangles - sourceTriangles);
  }
  return { triangles: visitMeshes(scene).reduce((sum, mesh) => sum + meshTriangleCount(mesh), 0), changed };
}

function downsizeTextures(scene: THREE.Object3D, maxSide: number): { textures: StoredTextureAnalysis[]; unresizable: string[] } {
  const textures = collectTextures(scene);
  const report: StoredTextureAnalysis[] = [];
  const unresizable: string[] = [];
  for (const item of textures) {
    const { texture, width, height, name } = item;
    if (width < 1 || height < 1) {
      report.push({ name, width, height, optimizedWidth: width, optimizedHeight: height, resized: false });
      continue;
    }
    if (Math.max(width, height) <= maxSide) {
      report.push({ name, width, height, optimizedWidth: width, optimizedHeight: height, resized: false });
      continue;
    }
    const source = getTextureDimensions(texture).source;
    if (!source || (texture as THREE.CompressedTexture).isCompressedTexture) {
      unresizable.push(`${name} (${width} × ${height})`);
      report.push({ name, width, height, optimizedWidth: width, optimizedHeight: height, resized: false });
      continue;
    }
    const scale = maxSide / Math.max(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) {
      unresizable.push(`${name} (${width} × ${height})`);
      report.push({ name, width, height, optimizedWidth: width, optimizedHeight: height, resized: false });
      continue;
    }
    try {
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      texture.image = canvas;
      texture.needsUpdate = true;
      report.push({ name, width, height, optimizedWidth: canvas.width, optimizedHeight: canvas.height, resized: true });
    } catch {
      unresizable.push(`${name} (${width} × ${height})`);
      report.push({ name, width, height, optimizedWidth: width, optimizedHeight: height, resized: false });
    }
  }
  return { textures: report, unresizable };
}

function exportGltfBinary(scene: THREE.Group): Promise<ArrayBuffer> {
  const exportScene = new THREE.Scene();
  exportScene.add(scene.clone(true));
  return new GLTFExporter().parseAsync(exportScene, { binary: true, onlyVisible: true }).then((result) => {
    if (!(result instanceof ArrayBuffer)) throw new GlbImportError("The GLB optimizer did not produce a binary file.");
    return result;
  });
}

function getAnalysis(scene: THREE.Group, sourceJson: Record<string, unknown>, original: Blob, optimizedBytes: number, textureReport: StoredTextureAnalysis[], notes: string[]): StoredAssetAnalysis {
  const meshes = visitMeshes(scene);
  return {
    originalTriangles: 0,
    triangles: meshes.reduce((sum, mesh) => sum + meshTriangleCount(mesh), 0),
    originalMeshes: 0,
    meshes: meshes.length,
    originalBytes: original.size,
    optimizedBytes,
    imageCount: textureReport.length,
    missingMaterialCount: missingMaterialCount(sourceJson),
    meshDetails: meshes.map((mesh) => ({ name: mesh.name || `Mesh ${mesh.id}`, originalTriangles: meshTriangleCount(mesh), triangles: meshTriangleCount(mesh) })),
    textures: textureReport,
    optimizationNotes: notes,
  };
}

export async function prepareGlbImport(original: Blob, options: GlbPreparationOptions): Promise<GlbPreparationResult> {
  const fileLimit = checkGlbFileSize(original.size, options.level);
  if (!fileLimit.ok) throw new GlbImportError(fileLimit.failure.message);
  const bytes = await original.arrayBuffer();
  const document = readGlbDocument(bytes);
  if (options.maxDimensionMeters < 0.1 || options.maxDimensionMeters > 100) throw new GlbImportError("Maximum model dimension must be from 0.1 to 100 metres.");
  const scene = await parseGlbBlob(original, options.renderer, options.resourceBaseUrl);
  const originalMeshes = visitMeshes(scene);
  if (originalMeshes.length === 0) throw new GlbImportError("The GLB contains no renderable mesh geometry.");
  if (originalMeshes.length > MAX_ANALYZED_MESHES) throw new GlbImportError(`GLB contains ${originalMeshes.length.toLocaleString("en-US")} meshes; the safe analysis cap is ${MAX_ANALYZED_MESHES.toLocaleString("en-US")}.`);
  const originalTriangles = originalMeshes.reduce((sum, mesh) => sum + meshTriangleCount(mesh), 0);
  if (originalTriangles < 1) throw new GlbImportError("The GLB contains no triangle geometry to import.");
  const originalTextures = collectTextures(scene).map(({ texture, name, width, height }) => ({ texture, name, width, height }));
  const beforeImageCount = originalTextures.length;
  const beforeMissingMaterials = missingMaterialCount(document.json);
  const originalMeshDetails = originalMeshes.map((mesh, index) => ({ name: mesh.name || `Mesh ${index + 1}`, originalTriangles: meshTriangleCount(mesh), triangles: meshTriangleCount(mesh) }));
  normalizeModel(scene, options.maxDimensionMeters);

  const limits = LEVEL_LIMITS[options.level];
  let optimizationNotes: string[] = [];
  let triangles = originalTriangles;
  const objectCheck = checkObjectTriangleBudget(triangles, options.level);
  const sceneCheck = checkSceneTriangleBudget(options.currentSceneTriangles, triangles, options.level);
  if (options.optimize === "auto" && (!objectCheck.ok || !sceneCheck.ok)) {
    const allowed = Math.max(0, Math.min(limits.objectTriangles, limits.sceneTriangles - options.currentSceneTriangles));
    const result = await simplifyScene(scene, allowed);
    triangles = result.triangles;
    if (result.changed) optimizationNotes.push(`Simplified with meshoptimizer (maximum normalized error ${MAX_SIMPLIFICATION_ERROR}); UVs were included as weighted attributes, so preservation is approximate.`);
    else optimizationNotes.push("meshoptimizer could not reduce the mesh enough to meet the active triangle budget.");
  }

  let textureResult: ReturnType<typeof downsizeTextures> = { textures: [], unresizable: [] };
  if (options.optimize === "auto") {
    textureResult = downsizeTextures(scene, limits.imageSize);
    if (textureResult.textures.some((texture) => texture.resized)) optimizationNotes.push(`Resized ${textureResult.textures.filter((texture) => texture.resized).length} oversized texture(s) to a maximum ${limits.imageSize}px side.`);
    if (textureResult.unresizable.length > 0) optimizationNotes.push(`Compressed or unreadable textures could not be resized locally: ${textureResult.unresizable.join(", ")}.`);
  } else {
    textureResult.textures = originalTextures.map(({ name, width, height }) => ({ name, width, height, optimizedWidth: width, optimizedHeight: height, resized: false }));
  }

  const optimizedBytes = await exportGltfBinary(scene);
  const optimizedBlob = new Blob([optimizedBytes], { type: "model/gltf-binary" });
  const analysis = getAnalysis(scene, document.json, original, optimizedBlob.size, textureResult.textures, optimizationNotes);
  analysis.originalTriangles = originalTriangles;
  analysis.originalMeshes = originalMeshes.length;
  analysis.imageCount = beforeImageCount;
  analysis.missingMaterialCount = beforeMissingMaterials;
  analysis.meshDetails = visitMeshes(scene).map((mesh, index) => ({
    name: mesh.name || originalMeshDetails[index]?.name || `Mesh ${index + 1}`,
    originalTriangles: originalMeshDetails[index]?.originalTriangles ?? meshTriangleCount(mesh),
    triangles: meshTriangleCount(mesh),
  }));

  const rejectionReasons: string[] = [];
  const finalObjectCheck = checkObjectTriangleBudget(analysis.triangles, options.level);
  if (!finalObjectCheck.ok) rejectionReasons.push(finalObjectCheck.failure.message);
  const finalSceneCheck = checkSceneTriangleBudget(options.currentSceneTriangles, analysis.triangles, options.level);
  if (!finalSceneCheck.ok) rejectionReasons.push(finalSceneCheck.failure.message);
  const oversizedTexture = analysis.textures.find((texture) => Math.max(texture.optimizedWidth, texture.optimizedHeight) > limits.imageSize);
  if (oversizedTexture) rejectionReasons.push(`Texture limit remains exceeded: ${oversizedTexture.name} is ${oversizedTexture.optimizedWidth} × ${oversizedTexture.optimizedHeight}px; maximum side is ${limits.imageSize}px for level ${options.level}.`);
  const optimizedFileCheck = checkGlbFileSize(optimizedBlob.size, options.level);
  if (!optimizedFileCheck.ok) rejectionReasons.push(`Optimized GLB still exceeds the level file limit: ${optimizedBlob.size.toLocaleString("en-US")} bytes; ${optimizedFileCheck.failure.allowed.toLocaleString("en-US")} allowed for level ${options.level}.`);
  if (options.optimize === "off" && (originalTriangles > limits.objectTriangles || options.currentSceneTriangles + originalTriangles > limits.sceneTriangles || originalTextures.some((texture) => Math.max(texture.width, texture.height) > limits.imageSize))) {
    rejectionReasons.push("Optimization is off; one or more triangle or image limits are exceeded. Select automatic optimization to try a local reduction.");
  }
  return { original, optimized: optimizedBlob, scene, analysis, accepted: rejectionReasons.length === 0, rejectionReasons, sourceJson: document.json };
}

export function disposePreparedGlb(result: GlbPreparationResult): void {
  result.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if ((value as THREE.Texture | undefined)?.isTexture) (value as THREE.Texture).dispose();
      }
      material.dispose();
    }
  });
}
