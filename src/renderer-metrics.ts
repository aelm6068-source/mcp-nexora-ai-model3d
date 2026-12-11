export interface ViewportMetrics {
  fps: number;
  triangles: number;
  drawCalls: number;
  renderMs: number;
  width: number;
  height: number;
  pixelRatio: number;
  antialias: boolean;
}

export const emptyMetrics: ViewportMetrics = {
  fps: 0,
  triangles: 0,
  drawCalls: 0,
  renderMs: 0,
  width: 0,
  height: 0,
  pixelRatio: 1,
  antialias: false,
};

let metrics: ViewportMetrics = { ...emptyMetrics };

export function getViewportMetrics(): ViewportMetrics {
  return { ...metrics };
}

export function updateViewportMetrics(next: ViewportMetrics): void {
  metrics = { ...next };
  const values: Record<string, string> = {
    fps: String(metrics.fps),
    triangles: String(metrics.triangles),
    "draw-calls": String(metrics.drawCalls),
    "render-ms": metrics.renderMs.toFixed(1),
    resolution: metrics.width > 0 && metrics.height > 0 ? `${metrics.width} × ${metrics.height}` : "—",
  };
  const counter = document.querySelector<HTMLElement>(".triangle-counter[data-triangle-limit]");
  if (counter) {
    const limit = Number(counter.dataset.triangleLimit);
    const ratio = limit > 0 ? metrics.triangles / limit : 0;
    counter.dataset.usageState = ratio >= 0.9 ? "high" : ratio >= 0.7 ? "medium" : "low";
  }
  for (const [key, value] of Object.entries(values)) {
    document.querySelectorAll<HTMLElement>(`[data-render-stat="${key}"]`).forEach((element) => {
      element.textContent = value;
    });
  }
}
