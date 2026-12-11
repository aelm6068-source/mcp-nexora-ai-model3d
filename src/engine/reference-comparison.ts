export interface BinarySilhouette {
  width: number;
  height: number;
  data: Uint8Array;
}

export type BackgroundMode = "alpha" | "edge";

export interface ExtractedSilhouette {
  silhouette: BinarySilhouette;
  mode: BackgroundMode;
}

export interface SilhouetteComparison {
  score: number;
  iou: number;
  referenceAspectRatio: number;
  modelAspectRatio: number;
  aspectRatioSimilarity: number;
  width: number;
  height: number;
  differenceRgba: Uint8ClampedArray;
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function validatePixels(data: ArrayLike<number>, width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError("Silhouette dimensions must be positive integers.");
  }
  if (data.length !== width * height * 4) {
    throw new RangeError("RGBA pixel count does not match the silhouette dimensions.");
  }
}

function edgeMedian(data: ArrayLike<number>, width: number, height: number): [number, number, number] {
  const edge: [number[], number[], number[]] = [[], [], []];
  const add = (x: number, y: number): void => {
    const offset = (y * width + x) * 4;
    edge[0].push(data[offset] ?? 0);
    edge[1].push(data[offset + 1] ?? 0);
    edge[2].push(data[offset + 2] ?? 0);
  };
  for (let x = 0; x < width; x += 1) {
    add(x, 0);
    if (height > 1) add(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    add(0, y);
    if (width > 1) add(width - 1, y);
  }
  const median = (values: number[]): number => {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 0;
  };
  return [median(edge[0]), median(edge[1]), median(edge[2])];
}

function isNearColor(data: ArrayLike<number>, index: number, color: readonly [number, number, number], tolerance: number): boolean {
  const offset = index * 4;
  return Math.max(
    Math.abs((data[offset] ?? 0) - color[0]),
    Math.abs((data[offset + 1] ?? 0) - color[1]),
    Math.abs((data[offset + 2] ?? 0) - color[2]),
  ) <= tolerance;
}

export function extractReferenceSilhouette(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  backgroundTolerance: number,
): ExtractedSilhouette {
  validatePixels(rgba, width, height);
  if (!Number.isInteger(backgroundTolerance) || backgroundTolerance < 0 || backgroundTolerance > 128) {
    throw new RangeError("Background tolerance must be an integer from 0 to 128.");
  }
  const pixelCount = width * height;
  const mask = new Uint8Array(pixelCount);
  let hasTransparency = false;
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    if ((rgba[pixel * 4 + 3] ?? 255) < 255) {
      hasTransparency = true;
      break;
    }
  }

  if (hasTransparency) {
    for (let pixel = 0; pixel < pixelCount; pixel += 1) {
      mask[pixel] = (rgba[pixel * 4 + 3] ?? 0) > 16 ? 1 : 0;
    }
    return { silhouette: { width, height, data: mask }, mode: "alpha" };
  }

  const background = edgeMedian(rgba, width, height);
  const backgroundPixels = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  let tail = 0;
  const enqueue = (pixel: number): void => {
    if (backgroundPixels[pixel] || !isNearColor(rgba, pixel, background, backgroundTolerance)) return;
    backgroundPixels[pixel] = 1;
    queue[tail] = pixel;
    tail += 1;
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }

  for (let head = 0; head < tail; head += 1) {
    const pixel = queue[head] ?? 0;
    const x = pixel % width;
    if (x > 0) enqueue(pixel - 1);
    if (x + 1 < width) enqueue(pixel + 1);
    if (pixel >= width) enqueue(pixel - width);
    if (pixel + width < pixelCount) enqueue(pixel + width);
  }
  for (let pixel = 0; pixel < pixelCount; pixel += 1) mask[pixel] = backgroundPixels[pixel] ? 0 : 1;
  return { silhouette: { width, height, data: mask }, mode: "edge" };
}

export function alphaPixelsToSilhouette(rgba: ArrayLike<number>, width: number, height: number): BinarySilhouette {
  validatePixels(rgba, width, height);
  const data = new Uint8Array(width * height);
  for (let pixel = 0; pixel < data.length; pixel += 1) data[pixel] = (rgba[pixel * 4 + 3] ?? 0) > 16 ? 1 : 0;
  return { width, height, data };
}

function findBounds(silhouette: BinarySilhouette): Bounds | null {
  const { width, height, data } = silhouette;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!data[y * width + x]) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  return right < left || bottom < top ? null : { left, top, right, bottom };
}

function normalizeSilhouette(silhouette: BinarySilhouette, size: number, margin: number): { data: Uint8Array; aspectRatio: number } {
  if (!Number.isInteger(size) || size < 8 || !Number.isFinite(margin) || margin < 0 || margin * 2 >= size) {
    throw new RangeError("Normalization size and margin are invalid.");
  }
  const bounds = findBounds(silhouette);
  if (!bounds) throw new Error("A silhouette contains no foreground pixels.");
  const cropWidth = bounds.right - bounds.left + 1;
  const cropHeight = bounds.bottom - bounds.top + 1;
  const fitSize = size - margin * 2;
  const scale = Math.min(fitSize / cropWidth, fitSize / cropHeight);
  const targetWidth = Math.max(1, Math.min(fitSize, Math.round(cropWidth * scale)));
  const targetHeight = Math.max(1, Math.min(fitSize, Math.round(cropHeight * scale)));
  const offsetX = Math.floor((size - targetWidth) / 2);
  const offsetY = Math.floor((size - targetHeight) / 2);
  const data = new Uint8Array(size * size);
  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = Math.min(bounds.bottom, bounds.top + Math.floor((y + 0.5) * cropHeight / targetHeight));
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.min(bounds.right, bounds.left + Math.floor((x + 0.5) * cropWidth / targetWidth));
      if (silhouette.data[sourceY * silhouette.width + sourceX]) data[(offsetY + y) * size + offsetX + x] = 1;
    }
  }
  return { data, aspectRatio: cropWidth / cropHeight };
}

export function compareSilhouettes(
  reference: BinarySilhouette,
  model: BinarySilhouette,
  size = 256,
  margin = 12,
): SilhouetteComparison {
  const normalizedReference = normalizeSilhouette(reference, size, margin);
  const normalizedModel = normalizeSilhouette(model, size, margin);
  let intersection = 0;
  let union = 0;
  const differenceRgba = new Uint8ClampedArray(size * size * 4);
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    const inReference = normalizedReference.data[pixel] === 1;
    const inModel = normalizedModel.data[pixel] === 1;
    if (inReference || inModel) union += 1;
    if (inReference && inModel) {
      intersection += 1;
      differenceRgba.set([39, 44, 53, 220], pixel * 4);
    } else if (inReference) {
      differenceRgba.set([229, 57, 53, 255], pixel * 4);
    } else if (inModel) {
      differenceRgba.set([30, 136, 229, 255], pixel * 4);
    }
  }
  const iou = union > 0 ? intersection / union : 0;
  const referenceAspectRatio = normalizedReference.aspectRatio;
  const modelAspectRatio = normalizedModel.aspectRatio;
  const aspectRatioSimilarity = Math.min(referenceAspectRatio / modelAspectRatio, modelAspectRatio / referenceAspectRatio);
  return {
    score: iou,
    iou,
    referenceAspectRatio,
    modelAspectRatio,
    aspectRatioSimilarity,
    width: size,
    height: size,
    differenceRgba,
  };
}
