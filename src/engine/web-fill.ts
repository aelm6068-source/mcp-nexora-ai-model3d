import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import { LEVEL_LIMITS, type QualityLevel } from "./limits";
import { WEB_FILL_LIMITS } from "./web-fill-limits";
import { extractReferenceSilhouette, type BinarySilhouette } from "./reference-comparison";
import type { WebGraph } from "./schemas";
export { WEB_FILL_LIMITS } from "./web-fill-limits";

export type WebFillMode = "skin" | "revolve" | "visual_hull";
export interface WebSilhouetteInput {
  view: "front" | "back" | "left" | "right" | "top";
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  heightMeters: number;
  anchor: "bottom" | "center";
}
export interface WebFillRequest {
  web: WebGraph;
  mode: WebFillMode;
  resolution: number;
  smooth: number;
  level: QualityLevel;
  references?: WebSilhouetteInput[];
}
export interface WebFillProgress { phase: "sampling" | "surface" | "simplifying" | "complete"; progress: number }
export interface WebFillMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  triangles: number;
  resolution: number;
  maxResolution: number;
  maxTriangles: number;
  watertight: boolean;
  bounds: { min: [number, number, number]; max: [number, number, number] };
}
type V3 = [number, number, number];
interface Bounds { min: V3; max: V3 }
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const distance = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function getBounds(web: WebGraph, references: WebSilhouetteInput[] = []): Bounds {
  let min: V3 = [-0.5, 0, -0.5], max: V3 = [0.5, 1, 0.5];
  if (web.nodes.length) {
    min = [Infinity, Infinity, Infinity]; max = [-Infinity, -Infinity, -Infinity];
    for (const node of web.nodes) for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], node.pos[axis] - node.radius);
      max[axis] = Math.max(max[axis], node.pos[axis] + node.radius);
    }
  }
  for (const reference of references) {
    const h = reference.heightMeters;
    const w = h * reference.width / reference.height;
    if (reference.view === "front" || reference.view === "back") {
      min[0] = Math.min(min[0], -w / 2); max[0] = Math.max(max[0], w / 2);
      min[1] = Math.min(min[1], reference.anchor === "bottom" ? 0 : -h / 2);
      max[1] = Math.max(max[1], reference.anchor === "bottom" ? h : h / 2);
    } else if (reference.view === "left" || reference.view === "right") {
      min[2] = Math.min(min[2], -w / 2); max[2] = Math.max(max[2], w / 2);
      min[1] = Math.min(min[1], reference.anchor === "bottom" ? 0 : -h / 2);
      max[1] = Math.max(max[1], reference.anchor === "bottom" ? h : h / 2);
    } else {
      min[0] = Math.min(min[0], -w / 2); max[0] = Math.max(max[0], w / 2);
      min[2] = Math.min(min[2], -h / 2); max[2] = Math.max(max[2], h / 2);
    }
  }
  const span = Math.max(...max.map((v, i) => v - min[i]));
  const pad = Math.max(span / 64, 0.01);
  min = min.map((v) => v - pad) as V3;
  max = max.map((v) => v + pad) as V3;
  return { min, max };
}

function capsuleSdf(point: V3, a: V3, b: V3, radiusA: number, radiusB: number): number {
  const ab: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap: V3 = [point[0] - a[0], point[1] - a[1], point[2] - a[2]];
  const denominator = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = denominator > 1e-12 ? clamp((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / denominator, 0, 1) : 0;
  const closest: V3 = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
  return distance(point, closest) - (radiusA + (radiusB - radiusA) * t);
}
function smoothMin(a: number, b: number, k: number): number {
  if (k <= 1e-6) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function skinSdf(point: V3, web: WebGraph, smooth: number): number {
  let result = Infinity;
  const k = smooth * (web.nodes.length ? Math.min(...web.nodes.map((node) => node.radius)) : 0.1) * 1.5;
  for (const node of web.nodes) result = smoothMin(result, distance(point, node.pos) - node.radius, k);
  const byId = new Map(web.nodes.map((node) => [node.id, node]));
  for (const edge of web.edges) {
    const a = byId.get(edge.a); const b = byId.get(edge.b);
    if (a && b) result = smoothMin(result, capsuleSdf(point, a.pos, b.pos, a.radius, b.radius), k);
  }
  return result;
}

function prepareMasks(references: WebSilhouetteInput[]): Array<{ input: WebSilhouetteInput; mask: BinarySilhouette }> {
  return references.map((input) => ({ input, mask: extractReferenceSilhouette(input.rgba, input.width, input.height, 24).silhouette }));
}
function projectedPixel(point: V3, input: WebSilhouetteInput): [number, number] {
  const w = input.heightMeters * input.width / input.height;
  let u = 0.5; let v = 0.5;
  if (input.view === "front" || input.view === "back") { u = point[0] / w + 0.5; v = input.anchor === "bottom" ? 1 - point[1] / input.heightMeters : 0.5 - point[1] / input.heightMeters; }
  else if (input.view === "left" || input.view === "right") { u = point[2] / w + 0.5; v = input.anchor === "bottom" ? 1 - point[1] / input.heightMeters : 0.5 - point[1] / input.heightMeters; }
  else { u = point[0] / w + 0.5; v = point[2] / input.heightMeters + 0.5; }
  return [u * input.width, v * input.height];
}
function visualHullSdf(point: V3, masks: ReturnType<typeof prepareMasks>, step: number): number {
  let value = -Infinity;
  for (const { input, mask } of masks) {
    const [px, py] = projectedPixel(point, input);
    const x = Math.floor(px); const y = Math.floor(py);
    const inside = x >= 0 && y >= 0 && x < mask.width && y < mask.height && mask.data[y * mask.width + x] === 1;
    value = Math.max(value, inside ? -step : step);
  }
  return value;
}

function generateProfileFromWeb(web: WebGraph, maxSamples: number): Array<{ y: number; radius: number }> {
  const sorted = [...web.nodes].sort((a, b) => a.pos[1] - b.pos[1]);
  if (sorted.length < 2) throw new Error("revolve requires at least two Web nodes or a front reference silhouette.");
  const stride = Math.max(1, Math.ceil(sorted.length / maxSamples));
  const profile = sorted.filter((_node, index) => index % stride === 0 || index === sorted.length - 1).map((node) => ({ y: node.pos[1], radius: Math.hypot(node.pos[0], node.pos[2]) + node.radius }));
  return profile;
}
function generateProfileFromReference(reference: WebSilhouetteInput, maxSamples: number): Array<{ y: number; radius: number }> {
  const silhouette = extractReferenceSilhouette(reference.rgba, reference.width, reference.height, 24).silhouette;
  let top = reference.height; let bottom = -1;
  for (let y = 0; y < reference.height; y += 1) for (let x = 0; x < reference.width; x += 1) if (silhouette.data[y * reference.width + x]) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
  if (bottom < top) throw new Error("The front reference contains no foreground silhouette.");
  const count = Math.min(maxSamples, bottom - top + 1);
  const centerX = (() => { let total = 0; let amount = 0; for (let y = top; y <= bottom; y += 1) for (let x = 0; x < reference.width; x += 1) if (silhouette.data[y * reference.width + x]) { total += x; amount += 1; } return amount ? total / amount : reference.width / 2; })();
  const widthMeters = reference.heightMeters * reference.width / reference.height;
  const result: Array<{ y: number; radius: number }> = [];
  for (let i = 0; i < count; i += 1) {
    const y = Math.round(top + i * (bottom - top) / Math.max(1, count - 1));
    let left = reference.width; let right = -1;
    for (let x = 0; x < reference.width; x += 1) if (silhouette.data[y * reference.width + x]) { left = Math.min(left, x); right = Math.max(right, x); }
    if (right < left) continue;
    const center = (left + right) / 2;
    result.push({ y: (reference.height - y) / reference.height * reference.heightMeters, radius: Math.max((right - left + 1) * widthMeters / reference.width / 2, 0.005) });
    void centerX; void center;
  }
  if (result.length < 2) throw new Error("The front reference silhouette is too small to revolve.");
  return result.sort((a, b) => a.y - b.y);
}
function smoothProfile(profile: Array<{ y: number; radius: number }>, smooth: number): Array<{ y: number; radius: number }> {
  if (smooth <= 0 || profile.length < 3) return profile;
  const radius = Math.max(1, Math.round(smooth * 4));
  return profile.map((point, index) => {
    let sum = 0; let weight = 0;
    for (let offset = -radius; offset <= radius; offset += 1) { const sample = profile[clamp(index + offset, 0, profile.length - 1)]!; const w = radius + 1 - Math.abs(offset); sum += sample.radius * w; weight += w; }
    return { y: point.y, radius: sum / weight };
  });
}
function revolve(profile: Array<{ y: number; radius: number }>, segments: number): { positions: Float32Array; indices: Uint32Array } {
  const rings = profile.filter((point) => point.radius > 1e-5);
  if (rings.length < 2) throw new Error("The revolve profile needs at least two non-zero radius samples.");
  const positions: number[] = [];
  for (const ring of rings) for (let i = 0; i < segments; i += 1) { const angle = (i / segments) * Math.PI * 2; positions.push(Math.cos(angle) * ring.radius, ring.y, Math.sin(angle) * ring.radius); }
  const indices: number[] = [];
  for (let r = 0; r < rings.length - 1; r += 1) for (let i = 0; i < segments; i += 1) {
    const next = (i + 1) % segments; const a = r * segments + i; const b = r * segments + next; const c = (r + 1) * segments + next; const d = (r + 1) * segments + i;
    indices.push(a, d, b, b, d, c);
  }
  const bottom = positions.length / 3; positions.push(0, rings[0]!.y, 0);
  const top = positions.length / 3; positions.push(0, rings[rings.length - 1]!.y, 0);
  for (let i = 0; i < segments; i += 1) { const next = (i + 1) % segments; indices.push(bottom, i, next); const offset = (rings.length - 1) * segments; indices.push(top, offset + next, offset + i); }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

const cornerOffsets: V3[] = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const cubeEdges: Array<[number, number]> = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
function index3(x: number, y: number, z: number, n: number): number { return (z * n + y) * n + x; }
function cellIndex(x: number, y: number, z: number, n: number): number { return (z * (n - 1) + y) * (n - 1) + x; }
function surfaceNets(values: Float32Array, n: number, bounds: Bounds, report: (p: WebFillProgress) => void): { positions: Float32Array; indices: Uint32Array } {
  const step: V3 = [(bounds.max[0] - bounds.min[0]) / (n - 1), (bounds.max[1] - bounds.min[1]) / (n - 1), (bounds.max[2] - bounds.min[2]) / (n - 1)];
  const cellVertices = new Int32Array((n - 1) ** 3); cellVertices.fill(-1);
  const positions: number[] = [];
  for (let z = 0; z < n - 1; z += 1) {
    for (let y = 0; y < n - 1; y += 1) for (let x = 0; x < n - 1; x += 1) {
      const valuesAt = cornerOffsets.map(([dx,dy,dz]) => values[index3(x+dx,y+dy,z+dz,n)]!);
      const negative = valuesAt.some((v) => v < 0); const positive = valuesAt.some((v) => v >= 0);
      if (!negative || !positive) continue;
      let sx = 0; let sy = 0; let sz = 0; let count = 0;
      for (const [ca,cb] of cubeEdges) {
        const va = valuesAt[ca]!; const vb = valuesAt[cb]!;
        if ((va < 0) === (vb < 0)) continue;
        const oa = cornerOffsets[ca]!; const ob = cornerOffsets[cb]!;
        const t = clamp(va / (va - vb), 0, 1);
        sx += bounds.min[0] + (x + oa[0] + (ob[0]-oa[0])*t) * step[0];
        sy += bounds.min[1] + (y + oa[1] + (ob[1]-oa[1])*t) * step[1];
        sz += bounds.min[2] + (z + oa[2] + (ob[2]-oa[2])*t) * step[2];
        count += 1;
      }
      if (count) { cellVertices[cellIndex(x,y,z,n)] = positions.length / 3; positions.push(sx/count, sy/count, sz/count); }
    }
    if ((z & 3) === 0) report({ phase: "surface", progress: 0.55 + 0.25 * z / (n - 1) });
  }
  const indices: number[] = [];
  const face = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a,c,b,a,d,c); else indices.push(a,b,c,a,c,d);
  };
  for (let z = 1; z < n - 1; z += 1) for (let y = 1; y < n - 1; y += 1) for (let x = 0; x < n - 1; x += 1) {
    const a = values[index3(x,y,z,n)]!; const b = values[index3(x+1,y,z,n)]!; if ((a < 0) === (b < 0)) continue;
    face(cellVertices[cellIndex(x,y-1,z-1,n)]!,cellVertices[cellIndex(x,y,z-1,n)]!,cellVertices[cellIndex(x,y,z,n)]!,cellVertices[cellIndex(x,y-1,z,n)]!,a >= 0);
  }
  for (let z = 1; z < n - 1; z += 1) for (let y = 0; y < n - 1; y += 1) for (let x = 1; x < n - 1; x += 1) {
    const a = values[index3(x,y,z,n)]!; const b = values[index3(x,y+1,z,n)]!; if ((a < 0) === (b < 0)) continue;
    face(cellVertices[cellIndex(x-1,y,z-1,n)]!,cellVertices[cellIndex(x-1,y,z,n)]!,cellVertices[cellIndex(x,y,z,n)]!,cellVertices[cellIndex(x,y,z-1,n)]!,a >= 0);
  }
  for (let z = 0; z < n - 1; z += 1) for (let y = 1; y < n - 1; y += 1) for (let x = 1; x < n - 1; x += 1) {
    const a = values[index3(x,y,z,n)]!; const b = values[index3(x,y,z+1,n)]!; if ((a < 0) === (b < 0)) continue;
    face(cellVertices[cellIndex(x-1,y-1,z,n)]!,cellVertices[cellIndex(x,y-1,z,n)]!,cellVertices[cellIndex(x,y,z,n)]!,cellVertices[cellIndex(x-1,y,z,n)]!,a >= 0);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}
function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3; const b = indices[i+1]! * 3; const c = indices[i+2]! * 3;
    const abx = positions[b]! - positions[a]!; const aby = positions[b+1]! - positions[a+1]!; const abz = positions[b+2]! - positions[a+2]!;
    const acx = positions[c]! - positions[a]!; const acy = positions[c+1]! - positions[a+1]!; const acz = positions[c+2]! - positions[a+2]!;
    const nx = aby*acz-abz*acy; const ny = abz*acx-abx*acz; const nz = abx*acy-aby*acx;
    for (const offset of [a,b,c]) { normals[offset] += nx; normals[offset+1] += ny; normals[offset+2] += nz; }
  }
  for (let i = 0; i < normals.length; i += 3) { const length = Math.hypot(normals[i]!,normals[i+1]!,normals[i+2]!) || 1; normals[i] /= length; normals[i+1] /= length; normals[i+2] /= length; }
  return normals;
}
function isWatertight(indices: Uint32Array): boolean {
  if (indices.length < 3) return false;
  const edges = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) for (const [a,b] of [[indices[i]!,indices[i+1]!],[indices[i+1]!,indices[i+2]!],[indices[i+2]!,indices[i]!]]) {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`; edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  return [...edges.values()].every((count) => count === 2);
}
function simplifyMesh(positions: Float32Array, indices: Uint32Array, targetTriangles: number): Uint32Array {
  if (indices.length / 3 <= targetTriangles) return indices;
  const result = MeshoptSimplifier.simplify(indices, positions, 3, targetTriangles * 3, 0.02)[0];
  if (result.length < 3 || result.length / 3 > targetTriangles) return indices;
  return Uint32Array.from(result);
}

export async function fillWebMesh(request: WebFillRequest, onProgress: (progress: WebFillProgress) => void = () => {}): Promise<WebFillMesh> {
  const limits = WEB_FILL_LIMITS[request.level];
  const maxTriangles = LEVEL_LIMITS[request.level].objectTriangles;
  if (request.web.nodes.length > limits.maxNodes || request.web.edges.length > limits.maxEdges) throw new Error(`Web limits exceeded: ${request.web.nodes.length}/${limits.maxNodes} nodes, ${request.web.edges.length}/${limits.maxEdges} edges.`);
  if (request.resolution > limits.maxResolution) throw new Error(`Fill resolution limit for ${request.level}: ${request.resolution} requested; ${limits.maxResolution} allowed. Triangle budget: ${maxTriangles}.`);
  if (request.web.nodes.length === 0 && request.mode !== "revolve") throw new Error("Add at least one Web node before filling.");
  const references = request.references ?? [];
  if (request.mode === "visual_hull" && (references.length < 2 || references.length > 3)) throw new Error(`visual_hull requires 2–3 reference silhouettes; received ${references.length}.`);
  const bounds = getBounds(request.web, request.mode === "visual_hull" ? references : []);
  let positions: Float32Array; let indices: Uint32Array;
  if (request.mode === "revolve") {
    const front = references.find((item) => item.view === "front");
    const profile = smoothProfile(front ? generateProfileFromReference(front, request.resolution * 2) : generateProfileFromWeb(request.web, request.resolution * 2), request.smooth);
    ({ positions, indices } = revolve(profile, clamp(request.resolution * 2, 16, 128)));
    onProgress({ phase: "surface", progress: 0.8 });
  } else {
    const n = Math.max(8, request.resolution);
    if (n ** 3 > limits.maxVoxels) throw new Error(`Voxel budget exceeded: ${n ** 3} requested; ${limits.maxVoxels} allowed for ${request.level}.`);
    const step = Math.max(...bounds.max.map((v,i)=>v-bounds.min[i])) / (n - 1);
    const masks = request.mode === "visual_hull" ? prepareMasks(references) : [];
    const values = new Float32Array(n ** 3);
    for (let z = 0; z < n; z += 1) {
      for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
        const point: V3 = [bounds.min[0]+(bounds.max[0]-bounds.min[0])*x/(n-1),bounds.min[1]+(bounds.max[1]-bounds.min[1])*y/(n-1),bounds.min[2]+(bounds.max[2]-bounds.min[2])*z/(n-1)];
        values[index3(x,y,z,n)] = request.mode === "skin" ? skinSdf(point, request.web, request.smooth) : visualHullSdf(point, masks, step);
      }
      if ((z & 1) === 0) onProgress({ phase: "sampling", progress: 0.55*z/n });
    }
    ({ positions, indices } = surfaceNets(values,n,bounds,onProgress));
  }
  if (indices.length < 3) throw new Error("Web fill produced no closed surface; add connected nodes or improve the reference silhouette.");
  onProgress({ phase: "simplifying", progress: 0.84 });
  await MeshoptSimplifier.ready;
  if (indices.length / 3 > maxTriangles) indices = simplifyMesh(positions, indices, maxTriangles);
  const watertight = isWatertight(indices);
  if (!watertight) throw new Error(`Generated surface is not watertight (${indices.length / 3} triangles); refine the Web or use a higher allowed resolution.`);
  if (indices.length / 3 > maxTriangles) throw new Error(`Triangle budget exceeded: ${indices.length / 3} generated; ${maxTriangles} allowed for level ${request.level}.`);
  const normals = computeNormals(positions, indices);
  onProgress({ phase: "complete", progress: 1 });
  return { positions, normals, indices, triangles: indices.length / 3, resolution: request.mode === "revolve" ? clamp(request.resolution * 2,16,128) : request.resolution, maxResolution: limits.maxResolution, maxTriangles, watertight, bounds };
}

export function encodeGlb(mesh: Pick<WebFillMesh, "positions" | "normals" | "indices">): ArrayBuffer {
  const useU16 = mesh.positions.length / 3 <= 65_535;
  const indexArray = useU16 ? Uint16Array.from(mesh.indices) : mesh.indices;
  const positionBytes = new Uint8Array(mesh.positions.buffer,mesh.positions.byteOffset,mesh.positions.byteLength);
  const normalBytes = new Uint8Array(mesh.normals.buffer,mesh.normals.byteOffset,mesh.normals.byteLength);
  const indexBytes = new Uint8Array(indexArray.buffer,indexArray.byteOffset,indexArray.byteLength);
  const align4 = (size:number) => (size+3)&~3;
  const posOffset=0; const normalOffset=align4(positionBytes.length); const indexOffset=align4(normalOffset+normalBytes.length); const binaryLength=align4(indexOffset+indexBytes.length);
  const binary=new Uint8Array(binaryLength); binary.set(positionBytes,posOffset); binary.set(normalBytes,normalOffset); binary.set(indexBytes,indexOffset);
  let min: V3=[Infinity,Infinity,Infinity]; let max: V3=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<mesh.positions.length;i+=3) for(let axis=0;axis<3;axis+=1){min[axis]=Math.min(min[axis],mesh.positions[i+axis]!);max[axis]=Math.max(max[axis],mesh.positions[i+axis]!);}
  const json={asset:{version:"2.0",generator:"Nexora Web Fill"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1},indices:2,material:0}]}],materials:[{pbrMetallicRoughness:{baseColorFactor:[0.486,0.435,0.961,1],metallicFactor:0,roughnessFactor:0.5},doubleSided:false}],buffers:[{byteLength:binaryLength}],bufferViews:[{buffer:0,byteOffset:posOffset,byteLength:positionBytes.length,target:34962},{buffer:0,byteOffset:normalOffset,byteLength:normalBytes.length,target:34962},{buffer:0,byteOffset:indexOffset,byteLength:indexBytes.length,target:34963}],accessors:[{bufferView:0,componentType:5126,count:mesh.positions.length/3,type:"VEC3",min,max},{bufferView:1,componentType:5126,count:mesh.normals.length/3,type:"VEC3"},{bufferView:2,componentType:useU16?5123:5125,count:indexArray.length,type:"SCALAR"}]};
  const jsonBytes=Uint8Array.from(JSON.stringify(json), (character) => character.charCodeAt(0)); const jsonLength=align4(jsonBytes.length); const padded=new Uint8Array(jsonLength); padded.fill(0x20); padded.set(jsonBytes);
  const total=12+8+jsonLength+8+binaryLength; const output=new ArrayBuffer(total); const view=new DataView(output); let offset=0;
  view.setUint32(offset,0x46546c67,true); offset+=4; view.setUint32(offset,2,true); offset+=4; view.setUint32(offset,total,true); offset+=4;
  view.setUint32(offset,jsonLength,true); offset+=4; view.setUint32(offset,0x4e4f534a,true); offset+=4; new Uint8Array(output,offset,jsonLength).set(padded); offset+=jsonLength;
  view.setUint32(offset,binaryLength,true); offset+=4; view.setUint32(offset,0x004e4942,true); offset+=4; new Uint8Array(output,offset,binaryLength).set(binary);
  return output;
}
