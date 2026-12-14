import { DEFAULT_BRIDGE_ORIGIN } from "./ai-bridge-client";
import type { SceneStateData } from "./engine/schemas";
import type { StoredCloudProject } from "./design-storage";

const HEARTBEAT_MS = 20_000;
const MAX_BYTES = 1_048_576;
const encoder = new TextEncoder();

export interface CloudSnapshot {
  projectId: string;
  revision: number;
  scene: SceneStateData;
  hash: string;
  savedAt: number;
  lastAccess?: number;
}
export interface CloudCommandResult {
  result: { ok: boolean; scene: SceneStateData; summary: unknown; steps: unknown[]; error?: { code: string; message: string } };
  revision: number;
  hash: string;
  savedAt: number;
  rebased?: boolean;
}
export type CloudConnectionState = "connecting" | "connected" | "disconnected";

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

export class CloudProjectClient {
  private readonly origin: string;
  private socket: WebSocket | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private reconnect: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private generation = 0;
  private stopped = true;
  private link: StoredCloudProject | null = null;
  private onSnapshot: ((snapshot: CloudSnapshot) => void) | null = null;
  private onState: (state: CloudConnectionState) => void = () => undefined;

  constructor(origin = DEFAULT_BRIDGE_ORIGIN) {
    this.origin = origin;
    const parsed = new URL(origin);
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) throw new Error("Cloud project origin must use HTTPS, or HTTP on localhost.");
  }

  async load(link: StoredCloudProject): Promise<CloudSnapshot> {
    const payload = await this.request(`/api/projects/${encodeURIComponent(link.projectId)}`, "GET", link);
    return this.assertSnapshot(payload);
  }

  async execute(link: StoredCloudProject, input: unknown, baseRevision: number, commandId: string): Promise<CloudCommandResult> {
    const payload = await this.request(`/api/projects/${encodeURIComponent(link.projectId)}/commands`, "POST", link, { input, baseRevision, commandId });
    if (!isRecord(payload) || !isRecord(payload.result) || typeof payload.revision !== "number" || typeof payload.hash !== "string" || typeof payload.savedAt !== "number") throw new Error("Cloud command response is invalid.");
    return payload as unknown as CloudCommandResult;
  }

  async history(link: StoredCloudProject, action: "undo" | "redo", commandId?: string): Promise<CloudCommandResult> {
    const payload = await this.request(`/api/projects/${encodeURIComponent(link.projectId)}/${action}`, "POST", link, commandId ? { commandId } : {});
    if (!isRecord(payload) || !isRecord(payload.result) || typeof payload.revision !== "number" || typeof payload.hash !== "string" || typeof payload.savedAt !== "number") throw new Error("Cloud history response is invalid.");
    return payload as unknown as CloudCommandResult;
  }

  async delete(link: StoredCloudProject): Promise<void> {
    await this.request(`/api/projects/${encodeURIComponent(link.projectId)}`, "DELETE", link);
  }

  connect(link: StoredCloudProject, onSnapshot: (snapshot: CloudSnapshot) => void, onState: (state: CloudConnectionState) => void = () => undefined): void {
    this.disconnect();
    this.link = link;
    this.onSnapshot = onSnapshot;
    this.onState = onState;
    this.stopped = false;
    this.attempts = 0;
    this.open();
  }

  disconnect(): void {
    this.stopped = true;
    this.generation += 1;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      try { socket.close(1000, "Cloud sync disconnected"); } catch { /* already closed */ }
    }
    this.emit("disconnected");
  }

  private async request(path: string, method: "GET" | "POST" | "DELETE", link: StoredCloudProject, body?: unknown): Promise<unknown> {
    const headers = new Headers({ accept: "application/json", authorization: `Bearer ${link.accessToken}` });
    if (body !== undefined) headers.set("content-type", "application/json");
    let response: Response;
    try {
      response = await fetch(`${this.origin}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8_000) });
    } catch { throw new Error("Cloud project is unreachable; the edit remains local and will be queued."); }
    const text = await response.text();
    if (encoder.encode(text).byteLength > MAX_BYTES) throw new Error("Cloud project response exceeds 1 MB.");
    let payload: unknown;
    try { payload = text ? JSON.parse(text) : {}; } catch { throw new Error("Cloud project response could not be read."); }
    if (!response.ok) {
      const item = isRecord(payload) ? payload : {};
      const message = typeof item.message === "string" ? item.message : typeof item.error === "string" ? item.error : "Cloud project request failed.";
      throw Object.assign(new Error(message), { status: response.status, code: item.error, payload });
    }
    return payload;
  }

  private assertSnapshot(value: unknown): CloudSnapshot {
    if (!isRecord(value) || typeof value.projectId !== "string" || typeof value.revision !== "number" || !isRecord(value.scene) || typeof value.hash !== "string" || typeof value.savedAt !== "number") throw new Error("Cloud scene snapshot is invalid.");
    return value as unknown as CloudSnapshot;
  }

  private open(): void {
    if (this.stopped || !this.link) return;
    const generation = ++this.generation;
    const wsOrigin = this.origin.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
    this.emit("connecting");
    let socket: WebSocket;
    try { socket = new WebSocket(`${wsOrigin}/ws/projects/${encodeURIComponent(this.link.projectId)}`); }
    catch { this.schedule(generation); return; }
    this.socket = socket;
    socket.onopen = () => {
      if (generation !== this.generation || this.stopped || !this.link) return;
      this.attempts = 0;
      try { socket.send(JSON.stringify({ type: "auth", token: this.link.accessToken })); }
      catch { try { socket.close(); } catch { /* closed */ } }
    };
    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (generation !== this.generation || socket !== this.socket || typeof event.data !== "string" || encoder.encode(event.data).byteLength > MAX_BYTES) return;
      let message: unknown;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!isRecord(message)) return;
      if (message.type === "auth_ok") {
        const snapshot = this.assertSnapshot(message.snapshot);
        this.emit("connected");
        this.onSnapshot?.(snapshot);
        this.startHeartbeat(generation, socket);
      } else if (message.type === "scene_update") {
        try { this.onSnapshot?.(this.assertSnapshot(message.snapshot)); } catch { /* ignore malformed updates */ }
      }
    };
    socket.onerror = () => undefined;
    socket.onclose = () => {
      if (generation !== this.generation) return;
      this.socket = null;
      this.clearTimers();
      this.emit("disconnected");
      this.schedule(generation);
    };
  }

  private startHeartbeat(generation: number, socket: WebSocket): void {
    this.clearTimers();
    this.heartbeat = setInterval(() => {
      if (generation === this.generation && socket.readyState === WebSocket.OPEN) {
        try { socket.send(JSON.stringify({ type: "heartbeat" })); } catch { /* reconnect on close */ }
      }
    }, HEARTBEAT_MS);
  }

  private schedule(generation: number): void {
    if (this.stopped || generation !== this.generation || this.reconnect) return;
    const delay = Math.min(30_000, 500 * 2 ** Math.min(this.attempts, 6));
    this.attempts += 1;
    this.reconnect = setTimeout(() => { this.reconnect = null; this.open(); }, delay);
  }

  private clearTimers(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.reconnect) clearTimeout(this.reconnect);
    this.heartbeat = null;
    this.reconnect = null;
  }

  private emit(state: CloudConnectionState): void { try { this.onState(state); } catch { /* callback isolation */ } }
}
