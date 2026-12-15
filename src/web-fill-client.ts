import type { WebFillProgress, WebFillRequest } from "./engine/web-fill";

export interface WebFillWorkerResult {
  glb: ArrayBuffer;
  summary: { triangles: number; resolution: number; maxResolution: number; maxTriangles: number; watertight: boolean; bounds: { min: [number,number,number]; max: [number,number,number] } };
}
export function fillWebInWorker(request: WebFillRequest, onProgress: (progress: WebFillProgress) => void = () => {}): Promise<WebFillWorkerResult> {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const worker = new Worker(new URL("./web-fill.worker.ts", import.meta.url), { type: "module", name: "nexora-web-fill" });
    const timeout = window.setTimeout(() => { worker.terminate(); reject(new Error("Web fill exceeded the 120-second worker limit.")); }, 120_000);
    const finish = (): void => { window.clearTimeout(timeout); worker.terminate(); };
    worker.addEventListener("message", (event: MessageEvent<Record<string, unknown>>) => {
      const data = event.data;
      if (data.requestId !== requestId) return;
      if (data.type === "progress") { onProgress(data.progress as WebFillProgress); return; }
      finish();
      if (data.type === "error") reject(new Error(typeof data.message === "string" ? data.message : "Web fill failed."));
      else if (data.type === "result" && data.glb instanceof ArrayBuffer && data.summary && typeof data.summary === "object") resolve({ glb: data.glb, summary: data.summary as WebFillWorkerResult["summary"] });
      else reject(new Error("Web Worker returned an invalid fill result."));
    });
    worker.addEventListener("error", (event) => { finish(); reject(new Error(event.message || "Web Worker failed.")); });
    worker.postMessage({ type: "fill", requestId, request });
  });
}
