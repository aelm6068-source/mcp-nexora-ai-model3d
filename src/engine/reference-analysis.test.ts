import { describe, expect, it } from "vitest";
import { analyzeReferencePixels } from "./reference-analysis";

function image(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(paint(x, y), (y * width + x) * 4);
  return data;
}

const opaqueBackground = (width: number, height: number, shape: (x: number, y: number) => boolean) => image(width, height, (x, y) => shape(x, y) ? [220, 70, 40, 255] : [12, 16, 22, 255]);

describe("reference pixel analysis", () => {
  it("analyzes a transparent circle using alpha", () => {
    const size = 32; const center = (size - 1) / 2;
    const rgba = image(size, size, (x, y) => Math.hypot(x - center, y - center) <= 10 ? [230, 180, 40, 255] : [230, 180, 40, 0]);
    const result = analyzeReferencePixels({ width: size, height: size, data: rgba, includeGrid: true });
    expect(result.foregroundMode).toBe("alpha");
    expect(result.aspectRatio).toBeCloseTo(1, 5);
    expect(result.boundingBox.width).toBe(result.boundingBox.height);
    expect(result.contour.length).toBeLessThanOrEqual(64);
    expect(result.palette[0]?.hex).toBe("#e6b428");
    expect(result.grid?.labels).toHaveLength(11);
  });

  it("separates an opaque rectangle from its edge background", () => {
    const rgba = opaqueBackground(24, 16, (x, y) => x >= 5 && x <= 18 && y >= 3 && y <= 12);
    const result = analyzeReferencePixels({ width: 24, height: 16, data: rgba, horizontalSegments: 4, verticalSegments: 3 });
    expect(result.foregroundMode).toBe("edge");
    expect(result.boundingBox).toMatchObject({ left: 5, right: 18, top: 3, bottom: 12, width: 14, height: 10 });
    expect(result.aspectRatio).toBeCloseTo(1.4, 5);
    expect(result.horizontalWidths).toHaveLength(4);
    expect(result.verticalWidths).toHaveLength(3);
    expect(result.palette).toHaveLength(1);
  });

  it("captures vase proportions, extrema, and deterministic palette", () => {
    const width =  thirtyTwo();
    const rgba = image(width, width, (x, y) => {
      const inVase = (y >= 5 && y <= 8 && x >= 11 && x <= 20) || (y >= 9 && y <= 13 && x >= 9 && x <= 22) || (y >= 14 && y <= 25 && x >= 6 && x <= 25) || (y >= 26 && y <= 28 && x >= 4 && x <= 27);
      return inVase ? (y < 9 ? [80, 150, 210, 255] : [180, 90, 70, 255]) : [245, 245, 240, 255];
    });
    const first = analyzeReferencePixels({ width, height: width, data: rgba });
    const second = analyzeReferencePixels({ width, height: width, data: rgba });
    expect(first).toEqual(second);
    expect(first.boundingBox.width).toBeGreaterThan(first.boundingBox.height * 0.7);
    expect(first.extrema.top.y).toBe(5);
    expect(first.contour.length).toBeLessThanOrEqual(64);
    expect(first.palette.length).toBe(2);
    expect(first.palette[0]?.pixels).toBeGreaterThan(first.palette[1]?.pixels ?? 0);
  });

  it("rejects incomplete input and empty foreground clearly", () => {
    expect(() => analyzeReferencePixels({ width: 2, height: 2, data: new Uint8Array(3) })).toThrow(/RGBA data length/);
    const blank = image(4, 4, () => [0, 0, 0, 0]);
    expect(() => analyzeReferencePixels({ width: 4, height: 4, data: blank })).toThrow(/no foreground/);
  });
});

function thirtyTwo(): number { return 32; }
