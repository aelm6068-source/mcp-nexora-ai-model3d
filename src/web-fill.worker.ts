import { encodeGlb, fillWebMesh, type WebFillRequest } from "./engine/web-fill";

type FillMessage = { type: "fill"; requestId: string; request: WebFillRequest };
interface WorkerScope {
  addEventListener(type: "message", listener: (event: MessageEvent<FillMessage>) => void): void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;
scope.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || message.type !== "fill" || typeof message.requestId !== "string") return;
  void fillWebMesh(message.request, (progress) => scope.postMessage({ type: "progress", requestId: message.requestId, progress }))
    .then((mesh) => {
      const glb = encodeGlb(mesh);
      const summary = { triangles: mesh.triangles, resolution: mesh.resolution, maxResolution: mesh.maxResolution, maxTriangles: mesh.maxTriangles, watertight: mesh.watertight, bounds: mesh.bounds };
      scope.postMessage({ type: "result", requestId: message.requestId, glb, summary }, [glb]);
    })
    .catch((error: unknown) => scope.postMessage({ type: "error", requestId: message.requestId, message: error instanceof Error ? error.message : "Web fill failed." }));
});
export {};
