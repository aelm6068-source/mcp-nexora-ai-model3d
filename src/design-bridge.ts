import type { SceneObjectData, Transform } from "./engine/schemas";

export type EditorTool = "select" | "move" | "rotate" | "scale";

export interface DesignViewportBridge {
  objects: readonly SceneObjectData[];
  assets: ReadonlyMap<string, Blob>;
  selectedId: string | null;
  hiddenIds: ReadonlySet<string>;
  tool: EditorTool;
  onSelect: (id: string | null) => void;
  onTransformCommit: (id: string, transform: Transform) => void;
}
