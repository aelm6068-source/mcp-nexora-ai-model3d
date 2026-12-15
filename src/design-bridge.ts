import type { CaptureViewAngle, SceneObjectData, Transform, WebGraph } from "./engine/schemas";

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
  webs?: readonly WebGraph[];
  assets: ReadonlyMap<string, Blob>;
  selectedId: string | null;
  hiddenIds: ReadonlySet<string>;
  referenceImages?: readonly DesignReferenceImage[];
  referenceFrames?: readonly DesignReferenceFrame[];
  referenceVisible?: boolean;
  referenceOpacity?: number;
  tool: EditorTool;
  onSelect: (id: string | null) => void;
  selectedWebId?: string | null;
  selectedWebNodeId?: string | null;
  onSelectWebNode?: (webId: string | null, nodeId: string | null) => void;
  onTransformCommit: (id: string, transform: Transform) => void;
}
