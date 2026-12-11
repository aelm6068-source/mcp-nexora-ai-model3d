export const QUALITY_LEVELS = ["weak", "medium", "strong"] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export interface LevelLimits {
  objectTriangles: number;
  sceneTriangles: number;
  imageSize: number;
  glbFileBytes: number;
}

export const LEVEL_LIMITS: Readonly<Record<QualityLevel, Readonly<LevelLimits>>> = Object.freeze({
  weak: Object.freeze({ objectTriangles: 10_000, sceneTriangles: 50_000, imageSize: 1_024, glbFileBytes: 8 * 1024 * 1024 }),
  medium: Object.freeze({ objectTriangles: 50_000, sceneTriangles: 250_000, imageSize: 2_048, glbFileBytes: 24 * 1024 * 1024 }),
  strong: Object.freeze({ objectTriangles: 200_000, sceneTriangles: 1_000_000, imageSize: 4_096, glbFileBytes: 48 * 1024 * 1024 }),
});

export const PRIMITIVE_TYPES = ["cube", "sphere", "cylinder", "cone", "plane", "torus"] as const;
export type PrimitiveType = (typeof PRIMITIVE_TYPES)[number];
export const SCENE_OBJECT_TYPES = [...PRIMITIVE_TYPES, "imported"] as const;
export type SceneObjectType = (typeof SCENE_OBJECT_TYPES)[number];

/** Triangle counts for the explicitly configured low-poly geometry used by the viewer. */
export const PRIMITIVE_TRIANGLES: Readonly<Record<PrimitiveType, number>> = Object.freeze({
  cube: 12,
  sphere: 960,
  cylinder: 128,
  cone: 96,
  plane: 2,
  torus: 192,
});

export type LimitFailureCode = "OBJECT_TRIANGLE_LIMIT" | "SCENE_TRIANGLE_LIMIT" | "IMAGE_SIZE_LIMIT" | "INVALID_IMAGE_DIMENSIONS" | "GLB_FILE_SIZE_LIMIT";

export interface LimitFailure {
  code: LimitFailureCode;
  message: string;
  allowed: number;
  current: number;
  attempted: number;
}

export type LimitCheck = { ok: true } | { ok: false; failure: LimitFailure };

export function checkObjectTriangleBudget(triangles: number, level: QualityLevel): LimitCheck {
  const allowed = LEVEL_LIMITS[level].objectTriangles;
  if (triangles <= allowed) return { ok: true };
  return {
    ok: false,
    failure: {
      code: "OBJECT_TRIANGLE_LIMIT",
      allowed,
      current: 0,
      attempted: triangles,
      message: `Object triangle limit exceeded: ${triangles.toLocaleString("en-US")} requested; ${allowed.toLocaleString("en-US")} allowed for level ${level}.`,
    },
  };
}

export function checkSceneTriangleBudget(current: number, addition: number, level: QualityLevel): LimitCheck {
  const allowed = LEVEL_LIMITS[level].sceneTriangles;
  const attempted = current + addition;
  if (attempted <= allowed) return { ok: true };
  return {
    ok: false,
    failure: {
      code: "SCENE_TRIANGLE_LIMIT",
      allowed,
      current,
      attempted,
      message: `Scene triangle limit exceeded: ${current.toLocaleString("en-US")} current + ${addition.toLocaleString("en-US")} requested = ${attempted.toLocaleString("en-US")} triangles; ${allowed.toLocaleString("en-US")} allowed for level ${level}.`,
    },
  };
}

export function checkImageDimensions(width: number, height: number, level: QualityLevel): LimitCheck {
  const allowed = LEVEL_LIMITS[level].imageSize;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    return {
      ok: false,
      failure: {
        code: "INVALID_IMAGE_DIMENSIONS",
        allowed,
        current: 0,
        attempted: Math.max(width, height),
        message: `Image dimensions must be positive integers; received ${width} × ${height}.`,
      },
    };
  }
  const attempted = Math.max(width, height);
  if (attempted <= allowed) return { ok: true };
  return {
    ok: false,
    failure: {
      code: "IMAGE_SIZE_LIMIT",
      allowed,
      current: 0,
      attempted,
      message: `Image size limit exceeded: ${width} × ${height} px; maximum side is ${allowed.toLocaleString("en-US")} px for level ${level}.`,
    },
  };
}

export function checkGlbFileSize(fileSizeBytes: number, level: QualityLevel): LimitCheck {
  const allowed = LEVEL_LIMITS[level].glbFileBytes;
  if (!Number.isSafeInteger(fileSizeBytes) || fileSizeBytes < 0) {
    return {
      ok: false,
      failure: {
        code: "GLB_FILE_SIZE_LIMIT",
        allowed,
        current: 0,
        attempted: fileSizeBytes,
        message: `GLB file size must be a non-negative safe integer; received ${fileSizeBytes} bytes.`,
      },
    };
  }
  if (fileSizeBytes <= allowed) return { ok: true };
  return {
    ok: false,
    failure: {
      code: "GLB_FILE_SIZE_LIMIT",
      allowed,
      current: allowed,
      attempted: fileSizeBytes,
      message: `GLB file size limit exceeded: ${fileSizeBytes.toLocaleString("en-US")} bytes requested; ${allowed.toLocaleString("en-US")} bytes allowed for level ${level}.`,
    },
  };
}
