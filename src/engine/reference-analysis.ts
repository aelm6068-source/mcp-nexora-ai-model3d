export interface ReferencePixelAnalysisInput {
  width: number;
  height: number;
  data: ArrayLike<number>;
  horizontalSegments?: number;
  verticalSegments?: number;
  includeGrid?: boolean;
}

export interface ReferencePoint {
  x: number;
  y: number;
}

export interface ReferenceBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ReferenceNormalizedBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ReferencePaletteColor {
  hex: string;
  rgb: [number, number, number];
  pixels: number;
  share: number;
}

export interface ReferenceGrid {
  x: number[];
  y: number[];
  labels: string[];
}

export interface ReferencePixelAnalysis {
  foregroundMode: "alpha" | "edge";
  foregroundPixels: number;
  boundingBox: ReferenceBox;
  normalizedBoundingBox: ReferenceNormalizedBox;
  center: ReferencePoint;
  extrema: { left: ReferencePoint; right: ReferencePoint; top: ReferencePoint; bottom: ReferencePoint };
  aspectRatio: number;
  horizontalWidths: number[];
  verticalWidths: number[];
  widths: { horizontal: number[]; vertical: number[] };
  contour: ReferencePoint[];
  palette: ReferencePaletteColor[];
  grid?: ReferenceGrid;
}

interface Bounds { left: number; top: number; right: number; bottom: number }
type RGB = [number, number, number];

function validate(input: ReferencePixelAnalysisInput): void {
  if (!Number.isInteger(input.width) || !Number.isInteger(input.height) || input.width < 1 || input.height < 1) {
    throw new RangeError("Reference dimensions must be positive integers.");
  }
  if (!input.data || input.data.length !== input.width * input.height * 4) {
    throw new RangeError("Reference RGBA data length must equal width * height * 4.");
  }
  for (const [name, value] of [["horizontalSegments", input.horizontalSegments], ["verticalSegments", input.verticalSegments]] as const) {
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > 128)) {
      throw new RangeError(`${name} must be an integer from 1 to 128.`);
    }
  }
}

function edgeMedian(data: ArrayLike<number>, width: number, height: number): RGB {
  const channels: [number[], number[], number[]] = [[], [], []];
  const add = (x: number, y: number): void => {
    const o = (y * width + x) * 4;
    channels[0].push(data[o] ?? 0); channels[1].push(data[o + 1] ?? 0); channels[2].push(data[o + 2] ?? 0);
  };
  for (let x = 0; x < width; x += 1) { add(x, 0); if (height > 1) add(x, height - 1); }
  for (let y = 1; y < height - 1; y += 1) { add(0, y); if (width > 1) add(width - 1, y); }
  return channels.map((values) => {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 0;
  }) as RGB;
}

function buildMask(input: ReferencePixelAnalysisInput): { mask: Uint8Array; mode: "alpha" | "edge" } {
  const { width, height, data } = input;
  const count = width * height;
  let transparent = false;
  for (let p = 0; p < count; p += 1) if ((data[p * 4 + 3] ?? 255) < 255) { transparent = true; break; }
  const mask = new Uint8Array(count);
  if (transparent) {
    for (let p = 0; p < count; p += 1) mask[p] = (data[p * 4 + 3] ?? 0) > 16 ? 1 : 0;
    return { mask, mode: "alpha" };
  }
  const background = edgeMedian(data, width, height);
  const near = (p: number): boolean => {
    const o = p * 4;
    return Math.max(Math.abs((data[o] ?? 0) - background[0]), Math.abs((data[o + 1] ?? 0) - background[1]), Math.abs((data[o + 2] ?? 0) - background[2])) <= 24;
  };
  const backgroundMask = new Uint8Array(count);
  const queue = new Int32Array(count);
  let tail = 0;
  const enqueue = (p: number): void => { if (!backgroundMask[p] && near(p)) { backgroundMask[p] = 1; queue[tail] = p; tail += 1; } };
  for (let x = 0; x < width; x += 1) { enqueue(x); enqueue((height - 1) * width + x); }
  for (let y = 1; y < height - 1; y += 1) { enqueue(y * width); enqueue(y * width + width - 1); }
  for (let head = 0; head < tail; head += 1) {
    const p = queue[head] ?? 0; const x = p % width;
    if (x > 0) enqueue(p - 1); if (x + 1 < width) enqueue(p + 1); if (p >= width) enqueue(p - width); if (p + width < count) enqueue(p + width);
  }
  for (let p = 0; p < count; p += 1) mask[p] = backgroundMask[p] ? 0 : 1;
  return { mask, mode: "edge" };
}

function boundsOf(mask: Uint8Array, width: number, height: number): Bounds {
  const bounds: Bounds = { left: width, top: height, right: -1, bottom: -1 };
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (mask[y * width + x]) {
    bounds.left = Math.min(bounds.left, x); bounds.right = Math.max(bounds.right, x); bounds.top = Math.min(bounds.top, y); bounds.bottom = Math.max(bounds.bottom, y);
  }
  if (bounds.right < 0) throw new Error("Reference contains no foreground pixels.");
  return bounds;
}

function normalize(value: number, size: number): number { return size <= 1 ? 0.5 : value / (size - 1); }
function segmentWidths(mask: Uint8Array, width: number, height: number, segments: number, horizontal: boolean): number[] {
  const result: number[] = [];
  for (let s = 0; s < segments; s += 1) {
    const start = Math.floor(s * (horizontal ? height : width) / segments);
    const end = Math.max(start + 1, Math.ceil((s + 1) * (horizontal ? height : width) / segments));
    let span = 0;
    for (let line = start; line < end; line += 1) {
      let lo = horizontal ? width : height; let hi = -1;
      for (let cross = 0; cross < (horizontal ? width : height); cross += 1) {
        const p = horizontal ? line * width + cross : cross * width + line;
        if (mask[p]) { lo = Math.min(lo, cross); hi = Math.max(hi, cross); }
      }
      if (hi >= lo) span = Math.max(span, hi - lo + 1);
    }
    result.push(span / (horizontal ? width : height));
  }
  return result;
}

function simplify(points: ReferencePoint[], tolerance: number): ReferencePoint[] {
  if (points.length <= 2) return points;
  let farthest = 0; let distance = 0;
  const a = points[0]!; const b = points[points.length - 1]!;
  for (let i = 1; i < points.length - 1; i += 1) {
    const dx = b.x - a.x; const dy = b.y - a.y; const t = dx * dx + dy * dy ? ((points[i]!.x - a.x) * dx + (points[i]!.y - a.y) * dy) / (dx * dx + dy * dy) : 0;
    const px = a.x + Math.max(0, Math.min(1, t)) * dx; const py = a.y + Math.max(0, Math.min(1, t)) * dy;
    const d = Math.hypot(points[i]!.x - px, points[i]!.y - py);
    if (d > distance) { distance = d; farthest = i; }
  }
  if (distance <= tolerance) return [a, b];
  return [...simplify(points.slice(0, farthest + 1), tolerance), ...simplify(points.slice(farthest), tolerance).slice(1)];
}

function contourOf(mask: Uint8Array, width: number, height: number, bounds: Bounds): ReferencePoint[] {
  const raw: ReferencePoint[] = [];
  const cx = (bounds.left + bounds.right) / 2; const cy = (bounds.top + bounds.bottom) / 2;
  for (let y = bounds.top; y <= bounds.bottom; y += 1) for (let x = bounds.left; x <= bounds.right; x += 1) if (mask[y * width + x] && (x === 0 || x === width - 1 || y === 0 || y === height - 1 || !mask[y * width + x - 1] || !mask[y * width + x + 1] || !mask[(y - 1) * width + x] || !mask[(y + 1) * width + x])) raw.push({ x, y });
  raw.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const normalized = raw.map((p) => ({ x: normalize(p.x, width) - 0.5, y: 0.5 - normalize(p.y, height) }));
  if (normalized.length <= 64) return normalized;
  for (let tolerance = 0.002; tolerance < 1; tolerance *= 1.5) { const reduced = simplify([...normalized, normalized[0]!], tolerance).slice(0, -1); if (reduced.length <= 64) return reduced; }
  return normalized.filter((_, i) => i % Math.ceil(normalized.length / 64) === 0).slice(0, 64);
}

function paletteOf(input: ReferencePixelAnalysisInput, mask: Uint8Array): ReferencePaletteColor[] {
  const colors = new Map<string, { rgb: RGB; count: number }>();
  for (let p = 0; p < mask.length; p += 1) if (mask[p]) { const o = p * 4; const rgb: RGB = [input.data[o] ?? 0, input.data[o + 1] ?? 0, input.data[o + 2] ?? 0]; const key = rgb.join(","); const item = colors.get(key); if (item) item.count += 1; else colors.set(key, { rgb, count: 1 }); }
  const sorted = [...colors.values()].sort((a, b) => (a.rgb[0] + a.rgb[1] + a.rgb[2]) - (b.rgb[0] + b.rgb[1] + b.rgb[2]) || a.rgb.join(",").localeCompare(b.rgb.join(",")));
  const k = Math.min(5, sorted.length); const centroids = Array.from({ length: k }, (_, i) => [...(sorted[Math.floor(i * sorted.length / k)]?.rgb ?? [0, 0, 0])] as RGB);
  const assignments = new Uint8Array(mask.length);
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const sums = centroids.map(() => [0, 0, 0, 0]);
    for (let p = 0; p < mask.length; p += 1) if (mask[p]) { const o = p * 4; const red = input.data[o] ?? 0; const green = input.data[o + 1] ?? 0; const blue = input.data[o + 2] ?? 0; let best = 0; let distance = Infinity; for (let c = 0; c < k; c += 1) { const d = (red - centroids[c]![0]) ** 2 + (green - centroids[c]![1]) ** 2 + (blue - centroids[c]![2]) ** 2; if (d < distance) { distance = d; best = c; } } assignments[p] = best; const sum = sums[best]!; sum[0] += red; sum[1] += green; sum[2] += blue; sum[3] += 1; }
    for (let c = 0; c < k; c += 1) if (sums[c]![3]) centroids[c] = [Math.round(sums[c]![0] / sums[c]![3]), Math.round(sums[c]![1] / sums[c]![3]), Math.round(sums[c]![2] / sums[c]![3])];
  }
  const counts = centroids.map(() => 0); for (let p = 0; p < mask.length; p += 1) if (mask[p]) counts[assignments[p]] += 1;
  const total = mask.reduce((sum, value) => sum + value, 0);
  return centroids.map((rgb, i) => ({ rgb, pixels: counts[i]!, share: counts[i]! / total, hex: `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}` })).filter((color) => color.pixels > 0).sort((a, b) => b.pixels - a.pixels || a.hex.localeCompare(b.hex));
}

export function analyzeReferencePixels(input: ReferencePixelAnalysisInput): ReferencePixelAnalysis {
  validate(input);
  const horizontalSegments = input.horizontalSegments ?? 16; const verticalSegments = input.verticalSegments ?? 16;
  const { mask, mode } = buildMask(input); const foregroundPixels = mask.reduce((sum, value) => sum + value, 0); if (!foregroundPixels) throw new Error("Reference contains no foreground pixels.");
  const bounds = boundsOf(mask, input.width, input.height); const boxWidth = bounds.right - bounds.left + 1; const boxHeight = bounds.bottom - bounds.top + 1;
  const center: ReferencePoint = { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 };
  const normalizedBoundingBox = { left: normalize(bounds.left, input.width), top: normalize(bounds.top, input.height), right: normalize(bounds.right, input.width), bottom: normalize(bounds.bottom, input.height), width: boxWidth / input.width, height: boxHeight / input.height };
  const extrema = { left: { x: bounds.left, y: center.y }, right: { x: bounds.right, y: center.y }, top: { x: center.x, y: bounds.top }, bottom: { x: center.x, y: bounds.bottom } };
  const horizontalWidths = segmentWidths(mask, input.width, input.height, horizontalSegments, true); const verticalWidths = segmentWidths(mask, input.width, input.height, verticalSegments, false);
  const result: ReferencePixelAnalysis = { foregroundMode: mode, foregroundPixels, boundingBox: { ...bounds, width: boxWidth, height: boxHeight }, normalizedBoundingBox, center, extrema, aspectRatio: boxWidth / boxHeight, horizontalWidths, verticalWidths, widths: { horizontal: horizontalWidths, vertical: verticalWidths }, contour: contourOf(mask, input.width, input.height, bounds), palette: paletteOf(input, mask) };
  if (input.includeGrid) { const x = Array.from({ length: 11 }, (_, i) => i / 10); const y = Array.from({ length: 11 }, (_, i) => i / 10); result.grid = { x, y, labels: x.map((value) => `${Math.round(value * 100)}%`) }; }
  return result;
}
