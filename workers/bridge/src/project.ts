import { CommandEngine } from "../../../src/engine/engine";
import { hashSceneState } from "../../../src/engine/hash";
import { sceneStateSchema, executeCommandsInputSchema, type SceneStateData } from "../../../src/engine/schemas";

const DAY_MS = 24 * 60 * 60 * 1000;
const PROJECT_IDLE_MS = 30 * DAY_MS;
export const CLOUD_PROJECT_LIMITS = Object.freeze({ maxObjects: 100, maxSceneBytes: 262_144, maxRevisionRows: 200, undoDepth: 100, maxRequestsPerMinute: 120 });
const encoder = new TextEncoder();

interface SqlCursor<Row> { toArray(): Row[] }
interface SqlStorage { exec<Row = Record<string, unknown>>(statement: string, ...bindings: unknown[]): SqlCursor<Row> }
interface StorageLike {
  sql: SqlStorage;
  transactionSync?<T>(callback: () => T): T;
  setAlarm?(time: number | Date): Promise<void>;
  deleteAll?(): Promise<void>;
}
interface SocketLike extends WebSocket { serializeAttachment(value: unknown): void; deserializeAttachment(): unknown }
interface StateLike { storage: StorageLike; acceptWebSocket(socket: WebSocket): void; getWebSockets(): SocketLike[] }
interface EnvLike { projectId?: string }
interface MetaRow { value: string }
interface SnapshotRow { revision: number; kind: string; command_json: string; scene_json: string; scene_hash: string; saved_at: number }
interface CommandIdRow { revision: number; scene_json: string; scene_hash: string; saved_at: number; skipped_json: string }
interface ProjectMeta {
  projectId: string;
  accessHash: string;
  revision: number;
  scene: SceneStateData;
  hash: string;
  savedAt: number;
  lastAccess: number;
  undoStack: number[];
  redoStack: number[];
}
interface SocketAttachment { authenticated: boolean }

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" } });
}
function parseJson(request: Request): Promise<Record<string, unknown>> {
  return request.json().then((value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invalid JSON object.");
    return value as Record<string, unknown>;
  });
}
function constantTimeEqual(left: string, right: string): boolean {
  let difference = left.length ^ right.length;
  const count = Math.max(left.length, right.length);
  for (let index = 0; index < count; index += 1) difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  return difference === 0;
}
function hashToken(token: string): Promise<string> {
  return crypto.subtle.digest("SHA-256", encoder.encode(token)).then((digest) => Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""));
}
function validToken(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9_-]{22}$/.test(value); }
function sizeOf(value: string): number { return encoder.encode(value).byteLength; }
function objectLimitError(count: number): string { return `Cloud scene object limit exceeded: ${count} objects requested; ${CLOUD_PROJECT_LIMITS.maxObjects} allowed on the current synchronization budget.`; }
function sizeLimitError(bytes: number): string { return `Cloud scene size limit exceeded: ${bytes.toLocaleString("en-US")} bytes requested; ${CLOUD_PROJECT_LIMITS.maxSceneBytes.toLocaleString("en-US")} allowed.`; }

export class ProjectState {
  constructor(private readonly state: StateLike, _env: EnvLike) {
    this.state.storage.sql.exec("CREATE TABLE IF NOT EXISTS project_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    this.state.storage.sql.exec("CREATE TABLE IF NOT EXISTS project_revisions (revision INTEGER PRIMARY KEY, kind TEXT NOT NULL, command_json TEXT NOT NULL, scene_json TEXT NOT NULL, scene_hash TEXT NOT NULL, saved_at INTEGER NOT NULL)");
    this.state.storage.sql.exec("CREATE TABLE IF NOT EXISTS project_command_ids (command_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, scene_json TEXT NOT NULL, scene_hash TEXT NOT NULL, saved_at INTEGER NOT NULL, skipped_json TEXT NOT NULL)");
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    try {
      if (path === "/internal/init" && request.method === "POST") return await this.initialize(await parseJson(request));
      if (path === "/internal/read" && request.method === "POST") return await this.read(await parseJson(request));
      if (path === "/internal/execute" && request.method === "POST") return await this.execute(await parseJson(request));
      if (path === "/internal/undo" && request.method === "POST") return await this.history(await parseJson(request), "undo");
      if (path === "/internal/redo" && request.method === "POST") return await this.history(await parseJson(request), "redo");
      if (path === "/internal/delete" && request.method === "POST") return await this.deleteProject(await parseJson(request));
      if (path === "/internal/replay-check" && request.method === "POST") return await this.replayCheck(await parseJson(request));
      if (path === "/internal/socket" && request.method === "GET") return this.openSocket(request);
      return json({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Cloud scene operation failed.";
      const status = message.includes("UNAUTHORIZED") ? 401 : message.includes("NOT_FOUND") ? 404 : message.includes("RATE_LIMIT") ? 429 : message.includes("LIMIT") ? 413 : 400;
      return json({ error: status === 401 ? "UNAUTHORIZED" : status === 404 ? "PROJECT_NOT_FOUND" : status === 429 ? "RATE_LIMIT" : status === 413 ? "SCENE_LIMIT" : "INVALID_PROJECT_OPERATION", message }, status);
    }
  }

  async webSocketMessage(socket: SocketLike, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    if (sizeOf(raw) > 8_192) { try { socket.close(1009, "Message too large"); } catch { /* closed */ } return; }
    let data: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      data = parsed as Record<string, unknown>;
    } catch { try { socket.close(1008, "Invalid message"); } catch { /* closed */ } return; }
    if (!this.isSocketAuthenticated(socket)) {
      if (data.type !== "auth" || !validToken(data.token)) { try { socket.close(1008, "Authentication required"); } catch { /* closed */ } return; }
      const meta = this.getMeta();
      if (!meta || !constantTimeEqual(await hashToken(data.token), meta.accessHash)) { try { socket.close(1008, "Authentication failed"); } catch { /* closed */ } return; }
      socket.serializeAttachment({ authenticated: true } satisfies SocketAttachment);
      this.touch(meta);
      socket.send(JSON.stringify({ type: "auth_ok", snapshot: this.snapshot(meta) }));
      return;
    }
    if (data.type === "heartbeat") {
      const meta = this.getMeta();
      if (!meta) { try { socket.close(1008, "Project expired"); } catch { /* closed */ } return; }
      this.touch(meta);
      try { socket.send(JSON.stringify({ type: "heartbeat_ack", at: Date.now() })); } catch { /* closed */ }
    }
  }

  webSocketClose(socket: SocketLike): void { try { socket.close(); } catch { /* already closed */ } }
  webSocketError(socket: SocketLike): void { this.webSocketClose(socket); }

  async alarm(): Promise<void> {
    const meta = this.getMeta();
    if (!meta) return;
    if (Date.now() - meta.lastAccess >= PROJECT_IDLE_MS) {
      for (const socket of this.state.getWebSockets()) { try { socket.close(1000, "Project expired after 30 idle days"); } catch { /* closed */ } }
      this.state.storage.sql.exec("DELETE FROM project_revisions");
      this.state.storage.sql.exec("DELETE FROM project_command_ids");
      this.state.storage.sql.exec("DELETE FROM project_meta");
      return;
    }
    await this.state.storage.setAlarm?.(meta.lastAccess + PROJECT_IDLE_MS);
  }

  private metaValue(key: string): string | null {
    return this.state.storage.sql.exec<MetaRow>("SELECT value FROM project_meta WHERE key = ?", key).toArray()[0]?.value ?? null;
  }
  private setMeta(key: string, value: string): void { this.state.storage.sql.exec("INSERT OR REPLACE INTO project_meta (key, value) VALUES (?, ?)", key, value); }
  private getMeta(): ProjectMeta | null {
    const projectId = this.metaValue("projectId");
    const accessHash = this.metaValue("accessHash");
    const sceneText = this.metaValue("scene");
    if (!projectId || !accessHash || !sceneText) return null;
    try {
      return {
        projectId,
        accessHash,
        revision: Number(this.metaValue("revision") ?? 0),
        scene: sceneStateSchema.parse(JSON.parse(sceneText)),
        hash: this.metaValue("hash") ?? hashSceneState(JSON.parse(sceneText)),
        savedAt: Number(this.metaValue("savedAt") ?? 0),
        lastAccess: Number(this.metaValue("lastAccess") ?? 0),
        undoStack: JSON.parse(this.metaValue("undoStack") ?? "[0]") as number[],
        redoStack: JSON.parse(this.metaValue("redoStack") ?? "[]") as number[],
      };
    } catch { return null; }
  }
  private snapshot(meta: ProjectMeta): Record<string, unknown> {
    return { projectId: meta.projectId, revision: meta.revision, scene: meta.scene, hash: meta.hash, savedAt: meta.savedAt, lastAccess: meta.lastAccess };
  }
  private persistMeta(meta: ProjectMeta): void {
    this.setMeta("projectId", meta.projectId);
    this.setMeta("accessHash", meta.accessHash);
    this.setMeta("revision", String(meta.revision));
    this.setMeta("scene", JSON.stringify(meta.scene));
    this.setMeta("hash", meta.hash);
    this.setMeta("savedAt", String(meta.savedAt));
    this.setMeta("lastAccess", String(meta.lastAccess));
    this.setMeta("undoStack", JSON.stringify(meta.undoStack.slice(-CLOUD_PROJECT_LIMITS.undoDepth)));
    this.setMeta("redoStack", JSON.stringify(meta.redoStack.slice(-CLOUD_PROJECT_LIMITS.undoDepth)));
  }
  private async touch(meta: ProjectMeta): Promise<void> {
    meta.lastAccess = Date.now();
    this.setMeta("lastAccess", String(meta.lastAccess));
    await this.state.storage.setAlarm?.(meta.lastAccess + PROJECT_IDLE_MS);
  }
  private isSocketAuthenticated(socket: SocketLike): boolean {
    return (socket.deserializeAttachment() as SocketAttachment | null)?.authenticated === true;
  }
  private validateScene(scene: unknown): SceneStateData {
    const rawBytes = sizeOf(JSON.stringify(scene));
    if (rawBytes > CLOUD_PROJECT_LIMITS.maxSceneBytes) throw new RangeError(`SIZE_LIMIT ${sizeLimitError(rawBytes)}`);
    const parsed = sceneStateSchema.parse(scene);
    if (parsed.objects.length > CLOUD_PROJECT_LIMITS.maxObjects) throw new RangeError(`OBJECT_LIMIT ${objectLimitError(parsed.objects.length)}`);
    const bytes = sizeOf(JSON.stringify(parsed));
    if (bytes > CLOUD_PROJECT_LIMITS.maxSceneBytes) throw new RangeError(`SIZE_LIMIT ${sizeLimitError(bytes)}`);
    return parsed;
  }
  private saveRevision(meta: ProjectMeta, kind: string, command: unknown, commandId?: string, skippedCommands: unknown[] = []): void {
    const commandJson = JSON.stringify(command);
    const sceneJson = JSON.stringify(meta.scene);
    const hash = hashSceneState(meta.scene);
    const now = Date.now();
    meta.revision += 1;
    meta.hash = hash;
    meta.savedAt = now;
    meta.lastAccess = now;
    const write = () => {
      this.state.storage.sql.exec("INSERT INTO project_revisions (revision, kind, command_json, scene_json, scene_hash, saved_at) VALUES (?, ?, ?, ?, ?, ?)", meta.revision, kind, commandJson, sceneJson, hash, now);
      if (commandId) {
        this.state.storage.sql.exec("INSERT OR REPLACE INTO project_command_ids (command_id, revision, scene_json, scene_hash, saved_at, skipped_json) VALUES (?, ?, ?, ?, ?, ?)", commandId, meta.revision, sceneJson, hash, now, JSON.stringify(skippedCommands));
        const old = this.state.storage.sql.exec<CommandIdRow>("SELECT revision FROM project_command_ids ORDER BY revision DESC LIMIT 1 OFFSET 999").toArray()[0];
        if (old) this.state.storage.sql.exec("DELETE FROM project_command_ids WHERE revision < ?", old.revision);
      }
      this.persistMeta(meta);
      const rows = this.state.storage.sql.exec<{ revision: number }>("SELECT revision FROM project_revisions ORDER BY revision DESC LIMIT 1 OFFSET ?", CLOUD_PROJECT_LIMITS.maxRevisionRows - 1).toArray();
      if (rows[0]) this.state.storage.sql.exec("DELETE FROM project_revisions WHERE revision < ?", rows[0].revision);
    };
    if (this.state.storage.transactionSync) this.state.storage.transactionSync(write); else write();
  }
  private async initialize(data: Record<string, unknown>): Promise<Response> {
    if (typeof data.projectId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(data.projectId) || typeof data.accessHash !== "string" || !/^[a-f0-9]{64}$/.test(data.accessHash)) return json({ error: "INVALID_PROJECT" }, 400);
    const existing = this.getMeta();
    if (existing) {
      if (!constantTimeEqual(existing.accessHash, data.accessHash)) return json({ error: "UNAUTHORIZED" }, 401);
      await this.touch(existing);
      return json({ initialized: false, ...this.snapshot(existing) });
    }
    const scene = this.validateScene(data.scene);
    const now = Date.now();
    const meta: ProjectMeta = { projectId: data.projectId, accessHash: data.accessHash, revision: 0, scene, hash: hashSceneState(scene), savedAt: now, lastAccess: now, undoStack: [0], redoStack: [] };
    const sceneJson = JSON.stringify(scene);
    this.state.storage.sql.exec("INSERT INTO project_revisions (revision, kind, command_json, scene_json, scene_hash, saved_at) VALUES (?, ?, ?, ?, ?, ?)", 0, "init", "{}", sceneJson, meta.hash, now);
    this.persistMeta(meta);
    await this.touch(meta);
    return json({ initialized: true, ...this.snapshot(meta) }, 201);
  }
  private async authorize(data: Record<string, unknown>): Promise<ProjectMeta> {
    const meta = this.getMeta();
    if (!meta) throw new Error("PROJECT_NOT_FOUND");
    if (data.accessToken !== undefined) {
      if (!validToken(data.accessToken) || !constantTimeEqual(await hashToken(data.accessToken), meta.accessHash)) throw new Error("UNAUTHORIZED");
      const consume = (): boolean => {
        const now = Date.now();
        let start = Number(this.metaValue("rateWindowStart") ?? now);
        let count = Number(this.metaValue("rateCount") ?? 0);
        if (!Number.isSafeInteger(start) || now - start >= 60_000) { start = now; count = 0; }
        if (count >= CLOUD_PROJECT_LIMITS.maxRequestsPerMinute) return false;
        this.setMeta("rateWindowStart", String(start));
        this.setMeta("rateCount", String(count + 1));
        return true;
      };
      const allowed = this.state.storage.transactionSync ? this.state.storage.transactionSync(consume) : consume();
      if (!allowed) throw new Error("RATE_LIMIT Project request rate limit reached.");
    }
    return meta;
  }
  private async read(data: Record<string, unknown>): Promise<Response> {
    const meta = await this.authorize(data);
    await this.touch(meta);
    return json(this.snapshot(meta));
  }
  private async execute(data: Record<string, unknown>): Promise<Response> {
    const meta = await this.authorize(data);
    const commandId = data.commandId;
    if (commandId !== undefined && (typeof commandId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(commandId))) return json({ error: "INVALID_COMMAND_ID" }, 400);
    if (typeof commandId === "string") {
      const previous = this.state.storage.sql.exec<CommandIdRow>("SELECT revision, scene_json, scene_hash, saved_at, skipped_json FROM project_command_ids WHERE command_id = ?", commandId).toArray()[0];
      if (previous) {
        const scene = sceneStateSchema.parse(JSON.parse(previous.scene_json));
        const engine = CommandEngine.fromState(scene);
        const skippedCommands = JSON.parse(previous.skipped_json) as unknown[];
        return json({ result: { ok: true, scene, summary: engine.getSummary(), steps: [], duplicate: true }, revision: previous.revision, hash: previous.scene_hash, savedAt: previous.saved_at, duplicate: true, skippedCommands });
      }
    }
    const input = data.input;
    if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "INVALID_COMMAND" }, 400);
    const inputRecord = input as Record<string, unknown>;
    const normalized: Record<string, unknown> = inputRecord.command === "batch"
      ? inputRecord
      : Array.isArray(inputRecord.commands)
        ? { command: "batch", commands: inputRecord.commands }
        : inputRecord;
    const validated = executeCommandsInputSchema.safeParse(normalized.command === "batch"
      ? { commands: normalized.commands }
      : { commands: [normalized] });
    if (!validated.success) return json({ error: "INVALID_COMMAND", message: "Invalid command batch." }, 400);
    const baseRevision = Number.isSafeInteger(data.baseRevision) && Number(data.baseRevision) >= 0 ? Number(data.baseRevision) : meta.revision;
    if (baseRevision > meta.revision) return json({ error: "REVISION_AHEAD", message: `Base revision ${baseRevision} is ahead of server revision ${meta.revision}.` }, 409);
    let commands = validated.data.commands;
    const skippedCommands: Array<{ command: unknown; missingObjectId: string }> = [];
    if (baseRevision < meta.revision) {
      const knownIds = new Set(meta.scene.objects.map((object) => object.id));
      const rebased: typeof validated.data.commands = [];
      for (const command of validated.data.commands) {
        const item = command as unknown as Record<string, unknown>;
        const targetId = ["set_transform", "set_material", "rename", "duplicate", "delete"].includes(String(item.command))
          ? item.id
          : ["capture_views", "compare_to_reference"].includes(String(item.command)) ? item.object_id : undefined;
        if (typeof targetId === "string" && !knownIds.has(targetId)) {
          skippedCommands.push({ command, missingObjectId: targetId });
          continue;
        }
        rebased.push(command);
        if ((item.command === "add_primitive" || item.command === "import_glb") && typeof item.id === "string") knownIds.add(item.id);
        if (item.command === "duplicate" && typeof item.new_id === "string") knownIds.add(item.new_id);
        if (item.command === "delete" && typeof item.id === "string") knownIds.delete(item.id);
      }
      commands = rebased;
      if (commands.length === 0 && skippedCommands.length > 0) return json({ error: "REBASE_SKIPPED", message: "Offline commands were skipped because their target objects no longer exist.", skippedCommands }, 409);
    }
    const engine = CommandEngine.fromState(meta.scene);
    const result = engine.execute({ command: "batch", commands });
    if (!result.ok) return json({ error: result.error.code, message: result.error.message, result, revision: meta.revision, hash: meta.hash }, 409);
    try { meta.scene = this.validateScene(result.scene); }
    catch (error) { return json({ error: "SCENE_LIMIT", message: error instanceof Error ? error.message.replace(/^(?:OBJECT_LIMIT|SIZE_LIMIT) /, "") : "Cloud scene limit exceeded." }, 413); }
    const mutations = commands.some((command) => !["capture_views", "compare_to_reference", "export"].includes(command.command));
    if (mutations) {
      meta.undoStack.push(meta.revision + 1);
      meta.undoStack = meta.undoStack.slice(-CLOUD_PROJECT_LIMITS.undoDepth);
      meta.redoStack = [];
      this.saveRevision(meta, "commands", commands, typeof commandId === "string" ? commandId : undefined, skippedCommands);
    } else await this.touch(meta);
    this.broadcast(meta);
    return json({ result: { ...result, scene: meta.scene }, revision: meta.revision, hash: meta.hash, savedAt: meta.savedAt, rebased: baseRevision !== meta.revision - (mutations ? 1 : 0), skippedCommands });
  }
  private async history(data: Record<string, unknown>, action: "undo" | "redo"): Promise<Response> {
    const meta = await this.authorize(data);
    const commandId = data.commandId;
    if (commandId !== undefined && (typeof commandId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(commandId))) return json({ error: "INVALID_COMMAND_ID" }, 400);
    if (typeof commandId === "string") {
      const previous = this.state.storage.sql.exec<CommandIdRow>("SELECT revision, scene_json, scene_hash, saved_at, skipped_json FROM project_command_ids WHERE command_id = ?", commandId).toArray()[0];
      if (previous) {
        const scene = sceneStateSchema.parse(JSON.parse(previous.scene_json));
        const summary = CommandEngine.fromState(scene).getSummary();
        return json({ result: { ok: true, scene, summary, steps: [], duplicate: true }, revision: previous.revision, hash: previous.scene_hash, savedAt: previous.saved_at, duplicate: true, skippedCommands: JSON.parse(previous.skipped_json) as unknown[] });
      }
    }
    if (action === "undo") {
      if (meta.undoStack.length <= 1) return json({ error: "NOTHING_TO_UNDO", message: "There is no command to undo." }, 409);
      const target = meta.undoStack.pop()!;
      meta.redoStack.push(target);
      const previous = meta.undoStack.at(-1)!;
      const row = this.state.storage.sql.exec<SnapshotRow>("SELECT * FROM project_revisions WHERE revision = ?", previous).toArray()[0];
      if (!row) return json({ error: "HISTORY_EXPIRED", message: "The undo snapshot is outside the retained history." }, 409);
      meta.scene = this.validateScene(JSON.parse(row.scene_json));
      this.saveRevision(meta, "undo", { targetRevision: previous }, typeof commandId === "string" ? commandId : undefined);
    } else {
      const target = meta.redoStack.pop();
      if (target === undefined) return json({ error: "NOTHING_TO_REDO", message: "There is no command to redo." }, 409);
      const row = this.state.storage.sql.exec<SnapshotRow>("SELECT * FROM project_revisions WHERE revision = ?", target).toArray()[0];
      if (!row) return json({ error: "HISTORY_EXPIRED", message: "The redo snapshot is outside the retained history." }, 409);
      meta.undoStack.push(target);
      meta.scene = this.validateScene(JSON.parse(row.scene_json));
      this.saveRevision(meta, "redo", { targetRevision: target }, typeof commandId === "string" ? commandId : undefined);
    }
    this.broadcast(meta);
    return json({ result: { ok: true, scene: meta.scene, summary: CommandEngine.fromState(meta.scene).getSummary(), steps: [{ command: action, summary: CommandEngine.fromState(meta.scene).getSummary() }] }, revision: meta.revision, hash: meta.hash, savedAt: meta.savedAt });
  }
  private async deleteProject(data: Record<string, unknown>): Promise<Response> {
    const meta = await this.authorize(data);
    for (const socket of this.state.getWebSockets()) { try { socket.close(1000, "Cloud copy deleted"); } catch { /* closed */ } }
    this.state.storage.sql.exec("DELETE FROM project_revisions");
    this.state.storage.sql.exec("DELETE FROM project_command_ids");
    this.state.storage.sql.exec("DELETE FROM project_meta");
    await this.state.storage.setAlarm?.(Date.now() + PROJECT_IDLE_MS);
    return json({ ok: true, projectId: meta.projectId });
  }
  private async replayCheck(data: Record<string, unknown>): Promise<Response> {
    const meta = await this.authorize(data);
    const rows = this.state.storage.sql.exec<SnapshotRow>("SELECT * FROM project_revisions ORDER BY revision ASC").toArray();
    let state: SceneStateData | null = null;
    const checked: number[] = [];
    for (const row of rows) {
      if (!state || row.kind === "init") state = sceneStateSchema.parse(JSON.parse(row.scene_json));
      else if (row.kind === "commands") {
        const engine = CommandEngine.fromState(state);
        const replayed = engine.execute({ command: "batch", commands: JSON.parse(row.command_json) as unknown[] });
        if (!replayed.ok) return json({ ok: false, revision: row.revision, error: replayed.error.code }, 409);
        state = replayed.scene;
      } else state = sceneStateSchema.parse(JSON.parse(row.scene_json));
      const actualHash = hashSceneState(state);
      if (actualHash !== row.scene_hash) return json({ ok: false, revision: row.revision, expectedHash: row.scene_hash, actualHash }, 409);
      checked.push(row.revision);
    }
    return json({ ok: true, checkedRevisions: checked, revision: meta.revision, currentHash: meta.hash, replayHash: state ? hashSceneState(state) : null, matches: Boolean(state && hashSceneState(state) === meta.hash) });
  }
  private openSocket(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "UPGRADE_REQUIRED" }, 426);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1] as SocketLike;
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ authenticated: false } satisfies SocketAttachment);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: WebSocket });
  }
  private broadcast(meta: ProjectMeta): void {
    const payload = JSON.stringify({ type: "scene_update", snapshot: this.snapshot(meta) });
    for (const socket of this.state.getWebSockets()) {
      if (!this.isSocketAuthenticated(socket) || socket.readyState !== 1) continue;
      try { socket.send(payload); } catch { try { socket.close(); } catch { /* closed */ } }
    }
  }
}

declare const WebSocketPair: { new(): [WebSocket, WebSocket] };
