import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { compareSilhouettes, extractReferenceSilhouette, type BinarySilhouette } from "./reference-comparison";

function rasterizeGeometry(geometry: THREE.BufferGeometry, resolution = 128): BinarySilhouette {
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds) throw new Error("Test geometry has no bounds.");
  const position = geometry.getAttribute("position");
  const extent = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y);
  const scale = (resolution - 20) / extent;
  const centerX = (bounds.min.x + bounds.max.x) / 2;
  const centerY = (bounds.min.y + bounds.max.y) / 2;
  const points = Array.from({ length: position.count }, (_, index) => ({
    x: resolution / 2 + (position.getX(index) - centerX) * scale,
    y: resolution / 2 - (position.getY(index) - centerY) * scale,
  }));
  const indices = geometry.index;
  const vertexCount = indices?.count ?? position.count;
  const data = new Uint8Array(resolution * resolution);
  const pointAt = (index: number) => points[indices ? indices.getX(index) : index]!;

  for (let triangle = 0; triangle < vertexCount; triangle += 3) {
    const a = pointAt(triangle);
    const b = pointAt(triangle + 1);
    const c = pointAt(triangle + 2);
    const denominator = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(denominator) < 1e-9) continue;
    const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
    const right = Math.min(resolution - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const top = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
    const bottom = Math.min(resolution - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    for (let y = top; y <= bottom; y += 1) {
      for (let x = left; x <= right; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const wa = ((b.y - c.y) * (px - c.x) + (c.x - b.x) * (py - c.y)) / denominator;
        const wb = ((c.y - a.y) * (px - c.x) + (a.x - c.x) * (py - c.y)) / denominator;
        const wc = 1 - wa - wb;
        if (wa >= -1e-8 && wb >= -1e-8 && wc >= -1e-8) data[y * resolution + x] = 1;
      }
    }
  }
  return { width: resolution, height: resolution, data };
}

function foregroundCount(silhouette: BinarySilhouette): number {
  return silhouette.data.reduce((total, value) => total + value, 0);
}

describe("reference silhouette comparison", () => {
  it("scores generated cube-versus-cube silhouettes close to one", () => {
    const first = new THREE.BoxGeometry(1, 1, 1);
    const second = new THREE.BoxGeometry(1, 1, 1);
    const result = compareSilhouettes(rasterizeGeometry(first), rasterizeGeometry(second));
    expect(result.score).toBeGreaterThan(0.99);
    expect(result.iou).toBe(result.score);
    first.dispose();
    second.dispose();
  });

  it("scores a generated sphere silhouette clearly below the cube silhouette", () => {
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const sphere = new THREE.SphereGeometry(0.5, 32, 20);
    const result = compareSilhouettes(rasterizeGeometry(cube), rasterizeGeometry(sphere));
    expect(result.score).toBeLessThan(0.9);
    expect(result.score).toBeGreaterThan(0.65);
    expect(result.aspectRatioSimilarity).toBeGreaterThan(0.9);
    const channels = result.differenceRgba;
    expect(Array.from(channels).some((value, index) => index % 4 === 0 && value === 229)).toBe(true);
    cube.dispose();
    sphere.dispose();
  });

  it("colors missing and extra regions red and blue", () => {
    const referenceData = new Uint8Array(25);
    const modelData = new Uint8Array(25);
    for (let index = 0; index < 5; index += 1) {
      referenceData[2 * 5 + index] = 1;
      referenceData[index * 5 + 2] = 1;
      modelData[index * 5 + index] = 1;
      modelData[index * 5 + (4 - index)] = 1;
    }
    const result = compareSilhouettes(
      { width: 5, height: 5, data: referenceData },
      { width: 5, height: 5, data: modelData },
    );
    const channels = result.differenceRgba;
    expect(Array.from(channels).some((value, index) => index % 4 === 0 && value === 229)).toBe(true);
    expect(Array.from(channels).some((value, index) => index % 4 === 2 && value === 229)).toBe(true);
  });

  it("uses alpha when transparent pixels are present", () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    for (let pixel = 0; pixel < 16; pixel += 1) {
      rgba.set([255, 255, 255, pixel >= 5 && pixel <= 10 ? 255 : 0], pixel * 4);
    }
    const result = extractReferenceSilhouette(rgba, 4, 4, 24);
    expect(result.mode).toBe("alpha");
    expect(foregroundCount(result.silhouette)).toBe(6);
  });

  it("separates an opaque background from a centered shape using the edge threshold", () => {
    const width = 12;
    const height = 12;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const inShape = x >= 3 && x <= 8 && y >= 3 && y <= 8;
        rgba.set(inShape ? [230, 230, 230, 255] : [20, 24, 28, 255], (y * width + x) * 4);
      }
    }
    const result = extractReferenceSilhouette(rgba, width, height, 24);
    expect(result.mode).toBe("edge");
    expect(foregroundCount(result.silhouette)).toBe(36);
  });
});
