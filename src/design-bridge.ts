import type { CaptureViewAngle, SceneObjectData, Transform } from "./engine/schemas";

export type EditorTool = "select" | "move" | "rotate" | "scale";

export interface DesignReferenceImage {
  view: CaptureViewAngle;
  blob: Blob;
  width: number;
  height: number;
}

export interface DesignReferenceFrame {
  view: CaptureViewAngle;
  image_width_px: number;
  image_height_px: number;
  height_m: number;
  anchor: "bottom" | "center";
  tolerance: number;
}

export interface DesignViewportBridge {
  objects: readonly SceneObjectData[];
  assets: ReadonlyMap<string, Blob>;
  selectedId: string | null;
  hiddenIds: ReadonlySet<string>;
  referenceImages?: readonly DesignReferenceImage[];
  referenceFrames?: readonly DesignReferenceFrame[];
  referenceVisible?: boolean;
  referenceOpacity?: number;
  tool: EditorTool;
  onSelect: (id: string | null) => void;
  onTransformCommit: (id: string, transform: Transform) => void;
}
