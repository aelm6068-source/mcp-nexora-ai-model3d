import { afterEach, beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { prepareGlbImport, disposePreparedGlb, GlbImportError } from "./glb-import";
import { glbUsesExtension, readGlbDocument } from "./engine/glb-format";
import { LEVEL_LIMITS } from "./engine/limits";

class TestFileReader {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;

  readAsArrayBuffer(blob: Blob): void {
    void blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onloadend?.();
    });
  }
}

beforeAll(() => {
  (globalThis as unknown as { FileReader: unknown }).FileReader = TestFileReader;
});

function makeTriangleGlb(): Blob {
  const positions = new Float32Array([
    2, 0, 0,
    4, 0, 0,
    2, 2, 0,
  ]);
  const positionBytes = new Uint8Array(positions.buffer);
  const json = {
    asset: { version: "2.0", generator: "Nexora programmatic GLB test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [2, 0, 0], max: [4, 2, 0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positionBytes.byteLength }],
    buffers: [{ byteLength: positionBytes.byteLength }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedJsonLength = Math.ceil(jsonBytes.byteLength / 4) * 4;
  const paddedBinLength = Math.ceil(positionBytes.byteLength / 4) * 4;
  const totalLength = 12 + 8 + paddedJsonLength + 8 + paddedBinLength;
  const buffer = new ArrayBuffer(totalLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);
  view.setUint32(12, paddedJsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytes, 20);
  bytes.fill(0x20, 20 + jsonBytes.byteLength, 20 + paddedJsonLength);
  const binHeader = 20 + paddedJsonLength;
  view.setUint32(binHeader, paddedBinLength, true);
  view.setUint32(binHeader + 4, 0x004e4942, true);
  bytes.set(positionBytes, binHeader + 8);
  return new Blob([buffer], { type: "model/gltf-binary" });
}

function makeOversizedGridGlb(): Blob {
  const columns = 100;
  const rows = 51;
  const positions = new Float32Array((columns + 1) * (rows + 1) * 3);
  for (let y = 0; y <= rows; y += 1) {
    for (let x = 0; x <= columns; x += 1) {
      const offset = (y * (columns + 1) + x) * 3;
      positions[offset] = x;
      positions[offset + 1] = y;
      positions[offset + 2] = 0;
    }
  }
  const indices = new Uint32Array(columns * rows * 6);
  let cursor = 0;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const topLeft = y * (columns + 1) + x;
      const topRight = topLeft + 1;
      const bottomLeft = topLeft + columns + 1;
      const bottomRight = bottomLeft + 1;
      indices[cursor++] = topLeft;
      indices[cursor++] = bottomLeft;
      indices[cursor++] = topRight;
      indices[cursor++] = topRight;
      indices[cursor++] = bottomLeft;
      indices[cursor++] = bottomRight;
    }
  }
  const positionBytes = new Uint8Array(positions.buffer);
  const indexBytes = new Uint8Array(indices.buffer);
  const binaryBytes = new Uint8Array(positionBytes.length + indexBytes.length);
  binaryBytes.set(positionBytes, 0);
  binaryBytes.set(indexBytes, positionBytes.length);
  const json = {
    asset: { version: "2.0", generator: "Nexora generated simplifier test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: "VEC3", min: [0, 0, 0], max: [columns, rows, 0] },
      { bufferView: 1, componentType: 5125, count: indices.length, type: "SCALAR", min: [0], max: [(columns + 1) * (rows + 1) - 1] },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.length },
      { buffer: 0, byteOffset: positionBytes.length, byteLength: indexBytes.length },
    ],
    buffers: [{ byteLength: binaryBytes.length }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedJsonLength = Math.ceil(jsonBytes.byteLength / 4) * 4;
  const paddedBinLength = Math.ceil(binaryBytes.byteLength / 4) * 4;
  const totalLength = 12 + 8 + paddedJsonLength + 8 + paddedBinLength;
  const buffer = new ArrayBuffer(totalLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);
  view.setUint32(12, paddedJsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytes, 20);
  bytes.fill(0x20, 20 + jsonBytes.byteLength, 20 + paddedJsonLength);
  const binHeader = 20 + paddedJsonLength;
  view.setUint32(binHeader, paddedBinLength, true);
  view.setUint32(binHeader + 4, 0x004e4942, true);
  bytes.set(binaryBytes, binHeader + 8);
  return new Blob([buffer], { type: "model/gltf-binary" });
}

const preparedResults: Array<Awaited<ReturnType<typeof prepareGlbImport>>> = [];
afterEach(() => {
  for (const result of preparedResults.splice(0)) disposePreparedGlb(result);
});

describe("GLB container and import preparation", () => {
  it("reads generated GLB JSON and detects compression extensions", () => {
    const bytes = makeTriangleGlb();
    return bytes.arrayBuffer().then((buffer) => {
      const document = readGlbDocument(buffer);
      expect(document.json).toMatchObject({ asset: { version: "2.0" } });
      expect(glbUsesExtension(document, "KHR_draco_mesh_compression")).toBe(false);
      expect(document.byteLength).toBe(buffer.byteLength);
    });
  });

  it("rejects malformed headers, unsupported versions, and inconsistent lengths", () => {
    expect(() => readGlbDocument(new ArrayBuffer(4))).toThrow(/truncated/i);
    const blob = makeTriangleGlb();
    return blob.arrayBuffer().then((arrayBuffer) => {
      const wrongMagic = arrayBuffer.slice(0);
      new DataView(wrongMagic).setUint32(0, 0, true);
      expect(() => readGlbDocument(wrongMagic)).toThrow(/not a binary glTF/i);
      const wrongVersion = arrayBuffer.slice(0);
      new DataView(wrongVersion).setUint32(4, 1, true);
      expect(() => readGlbDocument(wrongVersion)).toThrow(/version 1/i);
      const wrongLength = arrayBuffer.slice(0);
      new DataView(wrongLength).setUint32(8, 12, true);
      expect(() => readGlbDocument(wrongLength)).toThrow(/length mismatch/i);
    });
  });

  it("analyzes, normalizes to two metres, and creates a storable optimized GLB", async () => {
    const result = await prepareGlbImport(makeTriangleGlb(), {
      level: "weak",
      currentSceneTriangles: 0,
      maxDimensionMeters: 2,
      optimize: "auto",
      renderer: {} as THREE.WebGLRenderer,
    });
    preparedResults.push(result);
    expect(result.accepted).toBe(true);
    expect(result.analysis).toMatchObject({ originalTriangles: 1, triangles: 1, originalMeshes: 1, meshes: 1, imageCount: 0, missingMaterialCount: 1 });
    expect(result.analysis.meshDetails).toHaveLength(1);
    expect(result.analysis.meshDetails[0]).toMatchObject({ originalTriangles: 1, triangles: 1 });
    expect(result.analysis.meshDetails[0]?.name).toBeTruthy();
    expect(result.original.size).toBeGreaterThan(0);
    expect(result.optimized.type).toBe("model/gltf-binary");
    result.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(result.scene);
    const size = bounds.getSize(new THREE.Vector3());
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(2, 4);
    expect(bounds.min.y).toBeCloseTo(0, 4);
    expect(bounds.getCenter(new THREE.Vector3()).x).toBeCloseTo(0, 4);
  });

  it("uses meshoptimizer WASM to bring an over-limit grid mesh within the weak object budget", async () => {
    const result = await prepareGlbImport(makeOversizedGridGlb(), {
      level: "weak",
      currentSceneTriangles: 0,
      maxDimensionMeters: 2,
      optimize: "auto",
      renderer: {} as THREE.WebGLRenderer,
    });
    preparedResults.push(result);
    expect(result.analysis.originalTriangles).toBe(10_200);
    expect(result.analysis.triangles).toBeLessThan(result.analysis.originalTriangles);
    expect(result.analysis.triangles).toBeLessThanOrEqual(LEVEL_LIMITS.weak.objectTriangles);
    expect(result.accepted).toBe(true);
    expect(result.analysis.optimizationNotes.join(" ")).toMatch(/meshoptimizer/i);
  });

  it("rejects a GLB over the per-level file-size limit before parsing", async () => {
    const oversized = new Blob([new Uint8Array(LEVEL_LIMITS.weak.glbFileBytes + 1)], { type: "model/gltf-binary" });
    await expect(prepareGlbImport(oversized, {
      level: "weak",
      currentSceneTriangles: 0,
      maxDimensionMeters: 2,
      optimize: "auto",
      renderer: {} as THREE.WebGLRenderer,
    })).rejects.toThrow(GlbImportError);
  });
});
