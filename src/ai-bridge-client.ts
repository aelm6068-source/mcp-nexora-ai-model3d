import { BRIDGE_LIMITS, type BrowserRequest } from "./ai-bridge-protocol";

export const DEFAULT_BRIDGE_ORIGIN = import.meta.env.VITE_BRIDGE_ORIGIN || "https://nexora-ai-bridge.jdkssjjxsi.workers.dev";

const MAX_MESSAGE_BYTES = BRIDGE_LIMITS.maxBodyBytes;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
const DEFAULT_TTL_HOURS = 24;
const MAX_TTL_HOURS = 168;
const HEARTBEAT_MS = 20_000;
const MIN_RECONNECT_MS = 500;
const MAX_RECONNECT_MS = 30_000;
const encoder = new TextEncoder();

export interface BridgeSession {
  id: string;
  secret: string;
  manageToken: string;
  expiresAt: number;
  ttlHours: number;
  projectId?: string;
  projectToken?: string;
}

export interface BridgeActivity {
  operation: string;
  at: number;
  success: boolean;
}

export interface BridgeStatus {
  browserConnected: boolean;
  aiActive: boolean;
  activity: BridgeActivity[];
}

export type ConnectionState = "connecting" | "connected" | "disconnected";
export type HandleBridgeRequest = (request: BrowserRequest) => Promise<unknown>;
export type ConnectionStateHandler = (state: ConnectionState) => void;

interface WireMessage {
  type?: unknown;
  requestId?: unknown;
  ok?: unknown;
  result?: unknown;
  error?: unknown;
  expiresAt?: unknown;
  manageToken?: unknown;
}

const GENERIC_ERROR = "AI bridge request failed.";
const INVALID_SESSION_ERROR = "Invalid bridge session.";
const INVALID_TTL_ERROR = "Invalid session duration.";
const MESSAGE_TOO_LARGE_ERROR = "Bridge message exceeds 1 MB.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertSession(session: BridgeSession): void {
  if (!isRecord(session) || typeof session.id !== "string" || !UUID_RE.test(session.id) || typeof session.secret !== "string" || !TOKEN_RE.test(session.secret) || typeof session.manageToken !== "string" || !TOKEN_RE.test(session.manageToken)) {
    throw new Error(INVALID_SESSION_ERROR);
  }
}

function normalizeTtl(ttlHours: number | undefined): number {
  if (ttlHours === undefined) return DEFAULT_TTL_HOURS;
  if (!Number.isFinite(ttlHours) || ttlHours < 1) throw new Error(INVALID_TTL_ERROR);
  return Math.min(MAX_TTL_HOURS, Math.floor(ttlHours));
}

function safeJsonSize(value: unknown): number {
  try {
    return encoder.encode(JSON.stringify(value)).byteLength;
  } catch {
    return MAX_MESSAGE_BYTES + 1;
  }
}

function redact(value: unknown, secrets: readonly string[]): unknown {
  if (typeof value === "string") {
    return secrets.reduce((result, secret) => result.split(secret).join("[redacted]"), value);
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, secrets));
  if (isRecord(value)) {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) output[key] = redact(item, secrets);
    return output;
  }
  return value;
}

function parseSocketData(data: unknown): unknown | null {
  if (typeof data === "string") {
    if (encoder.encode(data).byteLength > MAX_MESSAGE_BYTES) return null;
    try { return JSON.parse(data); } catch { return null; }
  }
  if (data instanceof ArrayBuffer) {
    if (data.byteLength > MAX_MESSAGE_BYTES) return null;
    try { return JSON.parse(new TextDecoder().decode(data)); } catch { return null; }
  }
  return null;
}

export class AiBridgeClient {
  private readonly origin: string;
  private socket: WebSocket | null = null;
  private session: BridgeSession | null = null;
  private handleRequest: HandleBridgeRequest | null = null;
  private onConnectionState: ConnectionStateHandler = () => undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private intentionallyDisconnected = true;
  private authenticated = false;
  private socketGeneration = 0;

  constructor(origin = DEFAULT_BRIDGE_ORIGIN) {
    const parsed = new URL(origin);
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) throw new Error("Bridge origin must use HTTPS, or HTTP on localhost.");
    this.origin = parsed.origin;
  }

  async createSession(ttlHours?: number, project?: { projectId: string; projectToken: string; scene: unknown }): Promise<BridgeSession> {
    const ttl = normalizeTtl(ttlHours);
    return this.requestSession("/api/sessions", "POST", { ttlHours: ttl, ...(project ?? {}) });
  }

  async getStatus(session: BridgeSession): Promise<BridgeStatus> {
    assertSession(session);
    const payload = await this.requestJson(`/api/sessions/${session.id}`, "GET", undefined, session.manageToken);
    if (!isRecord(payload) || typeof payload.browserConnected !== "boolean" || typeof payload.aiActive !== "boolean" || !Array.isArray(payload.activity)) throw new Error(GENERIC_ERROR);
    const activity = payload.activity.filter((item): item is BridgeActivity => isRecord(item) && typeof item.operation === "string" && typeof item.at === "number" && typeof item.success === "boolean");
    return { browserConnected: payload.browserConnected, aiActive: payload.aiActive, activity };
  }

  async renew(session: BridgeSession, ttlHours?: number): Promise<BridgeSession> {
    assertSession(session);
    const ttl = normalizeTtl(ttlHours);
    return this.requestSession(`/api/sessions/${session.id}/renew`, "POST", { ttlHours: ttl }, session.manageToken);
  }

  async revoke(session: BridgeSession): Promise<void> {
    assertSession(session);
    await this.requestJson(`/api/sessions/${session.id}`, "DELETE", undefined, session.manageToken);
    if (this.session?.id === session.id) {
      this.disconnect();
      this.session = null;
      this.handleRequest = null;
    }
  }

  connect(session: BridgeSession, handleRequest: HandleBridgeRequest, onConnectionState: ConnectionStateHandler = () => undefined): void {
    assertSession(session);
    if (this.socket && this.session?.id === session.id && !this.intentionallyDisconnected) {
      this.session = session;
      this.handleRequest = handleRequest;
      this.onConnectionState = onConnectionState;
      return;
    }
    this.disconnect();
    this.session = session;
    this.handleRequest = handleRequest;
    this.onConnectionState = onConnectionState;
    this.intentionallyDisconnected = false;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  disconnect(): void {
    this.intentionallyDisconnected = true;
    this.authenticated = false;
    this.clearHeartbeat();
    this.clearReconnect();
    const socket = this.socket;
    this.socket = null;
    this.socketGeneration += 1;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try { socket.close(1000, "Client disconnected"); } catch { /* already closed */ }
    }
    if (this.session) this.emitState("disconnected");
  }

  getMcpUrl(session: BridgeSession): string {
    assertSession(session);
    return `${this.origin}/mcp/${session.secret}`;
  }

  private async requestSession(path: string, method: "POST", body: unknown, manageToken?: string): Promise<BridgeSession> {
    const payload = await this.requestJson(path, method, body, manageToken);
    if (!isRecord(payload) || typeof payload.id !== "string" || !UUID_RE.test(payload.id) || typeof payload.secret !== "string" || !TOKEN_RE.test(payload.secret) || typeof payload.manageToken !== "string" && !manageToken || typeof payload.expiresAt !== "number" || typeof payload.ttlHours !== "number") throw new Error(GENERIC_ERROR);
    const result: BridgeSession = { id: payload.id, secret: payload.secret, manageToken: typeof payload.manageToken === "string" ? payload.manageToken : manageToken!, expiresAt: payload.expiresAt, ttlHours: payload.ttlHours };
    if (typeof payload.projectId === "string" && TOKEN_RE.test(String(payload.projectToken))) {
      result.projectId = payload.projectId;
      result.projectToken = String(payload.projectToken);
    }
    return result;
  }

  private async requestJson(path: string, method: "GET" | "POST" | "DELETE", body?: unknown, manageToken?: string): Promise<unknown> {
    const headers = new Headers({ accept: "application/json" });
    if (body !== undefined) headers.set("content-type", "application/json");
    if (manageToken) headers.set("authorization", `Bearer ${manageToken}`);
    let response: Response;
    try {
      response = await fetch(`${this.origin}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    } catch {
      throw new Error(GENERIC_ERROR);
    }
    if (!response.ok) throw new Error(GENERIC_ERROR);
    try {
      const payload: unknown = await response.json();
      if (safeJsonSize(payload) > MAX_MESSAGE_BYTES) throw new Error(MESSAGE_TOO_LARGE_ERROR);
      return payload;
    } catch (error) {
      if (error instanceof Error && error.message === MESSAGE_TOO_LARGE_ERROR) throw error;
      throw new Error(GENERIC_ERROR);
    }
  }

  private openSocket(): void {
    if (this.intentionallyDisconnected || !this.session) return;
    const session = this.session;
    const generation = ++this.socketGeneration;
    const websocketOrigin = this.origin.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
    this.authenticated = false;
    this.emitState("connecting");
    let socket: WebSocket;
    try { socket = new WebSocket(`${websocketOrigin}/ws/${session.id}`); } catch { this.scheduleReconnect(generation); return; }
    this.socket = socket;
    socket.onopen = () => {
      if (generation !== this.socketGeneration || this.intentionallyDisconnected) return;
      this.reconnectAttempt = 0;
      try { socket.send(JSON.stringify({ type: "auth", manageToken: session.manageToken })); } catch { try { socket.close(); } catch { /* closed */ } }
    };
    socket.onmessage = (event: MessageEvent<unknown>) => { void this.handleSocketMessage(event.data, generation, socket); };
    socket.onerror = () => undefined;
    socket.onclose = () => {
      if (generation !== this.socketGeneration) return;
      this.socket = null;
      this.authenticated = false;
      this.clearHeartbeat();
      this.emitState("disconnected");
      this.scheduleReconnect(generation);
    };
  }

  private async handleSocketMessage(raw: unknown, generation: number, socket: WebSocket): Promise<void> {
    if (generation !== this.socketGeneration || socket !== this.socket) return;
    const parsed = parseSocketData(raw);
    if (!isRecord(parsed)) return;
    const message = parsed as WireMessage;
    if (message.type === "auth_ok") {
      this.authenticated = true;
      this.emitState("connected");
      this.startHeartbeat();
      return;
    }
    if (message.type === "heartbeat_ack") return;
    if (message.type !== "request" || typeof message.requestId !== "string") return;
    const requestId = message.requestId;
    let response: Record<string, unknown>;
    try {
      if (!this.handleRequest) throw new Error(GENERIC_ERROR);
      const result = await this.handleRequest(parsed as unknown as BrowserRequest);
      const redactedResult = redact(result, this.session ? [this.session.secret, this.session.manageToken] : []);
      response = { type: "response", requestId, ok: true, result: redactedResult };
    } catch {
      response = { type: "response", requestId, ok: false, error: { code: "REQUEST_FAILED", message: GENERIC_ERROR } };
    }
    if (safeJsonSize(response) > MAX_MESSAGE_BYTES) response = { type: "response", requestId, ok: false, error: { code: "MESSAGE_TOO_LARGE", message: MESSAGE_TOO_LARGE_ERROR } };
    try { socket.send(JSON.stringify(response)); } catch { /* connection will be handled by close */ }
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.authenticated || !this.socket || this.socket.readyState !== WebSocket.OPEN) return;
      const payload = JSON.stringify({ type: "heartbeat" });
      if (encoder.encode(payload).byteLength > MAX_MESSAGE_BYTES) return;
      try { this.socket.send(payload); } catch { /* connection will be handled by close */ }
    }, HEARTBEAT_MS);
  }

  private scheduleReconnect(generation: number): void {
    if (generation !== this.socketGeneration || this.intentionallyDisconnected || this.reconnectTimer) return;
    const delay = Math.min(MAX_RECONNECT_MS, MIN_RECONNECT_MS * (2 ** this.reconnectAttempt));
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 16);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionallyDisconnected) this.openSocket();
    }, delay);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private emitState(state: ConnectionState): void {
    try { this.onConnectionState(state); } catch { /* callbacks must not disrupt the bridge */ }
  }
}
