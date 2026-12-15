export const BRIDGE_LIMITS = Object.freeze({
  maxBodyBytes: 1_000_000,
  maxPendingPerSession: 2,
  timeoutMs: 25_000,
  defaultSessionHours: 24,
  maxSessionHours: 168,
  createRequestsPerHour: 3,
  mcpRequestsPerMinute: 60,
  activityLimit: 20,
});

export const NO_BROWSER_MESSAGE = "المتصفح غير متصل. افتح Nexora واضغط ربط الذكاء الاصطناعي. / Browser is disconnected. Open Nexora and click Connect AI.";

export type BrowserOperation = "get_environment" | "execute_commands" | "get_scene" | "undo" | "redo" | "capture_views" | "compare_to_reference" | "analyze_reference" | "set_reference_frame" | "import_glb" | "fill_web";

export interface BrowserRequest {
  type: "request";
  requestId: string;
  operation: BrowserOperation;
  input?: unknown;
}

export interface BrowserResponse {
  type: "response";
  requestId: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
}

export interface BrowserStatus {
  type: "status";
  connected: boolean;
  aiActive: boolean;
  activity: Array<{ operation: string; at: number; success: boolean }>;
}
