import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { CLOUD_PROJECT_LIMITS, ProjectState } from "../src/project";
import { hashSceneState } from "../../../src/engine/hash";
import type { SceneStateData } from "../../../src/engine/schemas";

class SqliteCursor<T = unknown> {
  constructor(private readonly rows: unknown[]) {}
  toArray(): T[] { return this.rows as T[]; }
}

class SqliteAdapter {
  constructor(readonly db: DatabaseSync) {}

  exec<T = Record<string, unknown>>(statement: string, ...bindings: unknown[]): SqliteCursor<T> {
    const sql = statement.trim().toUpperCase();
    const prepared = this.db.prepare(statement);
    if (sql.startsWith("SELECT")) return new SqliteCursor<T>(prepared.all(...bindings));
    prepared.run(...bindings);
    return new SqliteCursor<T>([]);
  }
}

class FakeSocket {
  readyState = 1;
  readonly sent: string[] = [];
  readonly closed: Array<{ code?: number; reason?: string }> = [];
  private attachment: unknown = null;

  serializeAttachment(value: unknown): void { this.attachment = structuredClone(value); }
  deserializeAttachment(): unknown { return structuredClone(this.attachment); }
  send(value: string): void { this.sent.push(value); }
  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closed.push({ code, reason });
  }
}

class SqliteState {
  readonly storage: {
    sql: SqliteAdapter;
    transactionSync<T>(callback: () => T): T;
    setAlarm: ReturnType<typeof vi.fn>;
  };
  readonly sockets: FakeSocket[] = [];

  constructor(db: DatabaseSync) {
    this.storage = {
      sql: new SqliteAdapter(db),
      transactionSync: <T>(callback: () => T): T => callback(),
      setAlarm: vi.fn(async (_time: number | Date) => undefined),
    };
  }

  acceptWebSocket(socket: WebSocket): void { this.sockets.push(socket as unknown as FakeSocket); }
  getWebSockets(): Array<FakeSocket & WebSocket> { return this.sockets as Array<FakeSocket & WebSocket>; }
}

const accessHash = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const projectId = "project-test";
const initialScene: SceneStateData = { level: "weak", objects: [], webs: [], referenceFrames: [], referenceImages: [] };

async function hashProjectToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

type Json = Record<string, any>;

function request(path: string, body: Json): Request {
  return new Request(`https://project.internal${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function call(project: ProjectState, path: string, body: Json = {}): Promise<Json & { status?: number }> {
  const response = await project.fetch(request(path, body));
  return { ...(await response.json() as Json), status: response.status };
}

function add(id: string): Json {
  return { command: "add_primitive", primitive: "cube", id, name: id };
}

function setMaterial(id: string, color: string): Json {
  return { command: "set_material", id, material: { color, metalness: 0.2, roughness: 0.4 } };
}

function makeProject(db = new DatabaseSync(":memory:")): { db: DatabaseSync; state: SqliteState; project: ProjectState } {
  const state = new SqliteState(db);
  return { db, state, project: new ProjectState(state as never, { projectId }) };
}

describe("ProjectState with a node:sqlite adapter", () => {
  it("initializes a project and rejects unsupported light commands explicitly", async () => {
    const { db, project } = makeProject();
    try {
      const initialized = await call(project, "/internal/init", { projectId, accessHash, scene: initialScene });
      expect(initialized.status).toBe(201);
      expect(initialized.initialized).toBe(true);
      expect(initialized.revision).toBe(0);
      expect(initialized.hash).toBe(hashSceneState(initialScene));

      const unsupported = await call(project, "/internal/execute", {
        input: { command: "light", id: "key-light" },
      });
      expect(unsupported.status).toBe(400);
      expect(unsupported.error).toBe("INVALID_COMMAND");
    } finally {
      db.close();
    }
  });

  it("rebases a stale light/material command and makes commandId idempotent", async () => {
    const { db, project } = makeProject();
    try {
      await call(project, "/internal/init", { projectId, accessHash, scene: initialScene });
      const first = await call(project, "/internal/execute", { input: add("cube-1"), baseRevision: 0, commandId: "cmd-add" });
      expect(first.status).toBe(200);
      expect(first.revision).toBe(1);

      const stale = await call(project, "/internal/execute", {
        input: setMaterial("cube-1", "#123456"),
        baseRevision: 0,
        commandId: "cmd-light-material",
      });
      expect(stale.status).toBe(200);
      expect(stale.rebased).toBe(true);
      expect(stale.revision).toBe(2);

      const duplicate = await call(project, "/internal/execute", {
        input: setMaterial("cube-1", "#123456"),
        baseRevision: 0,
        commandId: "cmd-light-material",
      });
      expect(duplicate.status).toBe(200);
      expect(duplicate.duplicate).toBe(true);
      expect(duplicate.revision).toBe(2);
      expect(duplicate.hash).toBe(stale.hash);

      const removed = await call(project, "/internal/execute", { input: { command: "delete", id: "cube-1" }, baseRevision: 2, commandId: "cmd-delete" });
      expect(removed.status).toBe(200);
      expect(removed.revision).toBe(3);
      const missingTarget = await call(project, "/internal/execute", { input: setMaterial("cube-1", "#abcdef"), baseRevision: 1, commandId: "cmd-stale-missing" });
      expect(missingTarget.status).toBe(409);
      expect(missingTarget.error).toBe("REBASE_SKIPPED");
      expect(missingTarget.skippedCommands[0].missingObjectId).toBe("cube-1");

      const rows = new SqliteAdapter(db).exec<{ revision: number }>("SELECT revision FROM project_revisions ORDER BY revision").toArray();
      expect(rows.map((row) => row.revision)).toEqual([0, 1, 2, 3]);
    } finally {
      db.close();
    }
  });

  it("replay-checks matching hashes after several revisions", async () => {
    const { db, project } = makeProject();
    try {
      await call(project, "/internal/init", { projectId, accessHash, scene: initialScene });
      const adapter = new SqliteAdapter(db);
      const sceneJson = JSON.stringify(initialScene);
      const sceneHash = hashSceneState(initialScene);
      for (let revision = 1; revision <= 3; revision += 1) {
        adapter.exec("INSERT INTO project_revisions (revision, kind, command_json, scene_json, scene_hash, saved_at) VALUES (?, ?, ?, ?, ?, ?)", revision, "checkpoint", "{}", sceneJson, sceneHash, revision);
      }
      for (const [key, value] of [["revision", "3"], ["hash", sceneHash]] as const) {
        adapter.exec("INSERT OR REPLACE INTO project_meta (key, value) VALUES (?, ?)", key, value);
      }
      const replay = await call(project, "/internal/replay-check");
      expect(replay.status).toBe(200);
      expect(replay.ok).toBe(true);
      expect(replay.checkedRevisions).toEqual([0, 1, 2, 3]);
      expect(replay.matches).toBe(true);
      expect(replay.replayHash).toBe(replay.currentHash);
    } finally {
      db.close();
    }
  });

  it("persists snapshots and revisions when a second ProjectState uses the same DB", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      const first = makeProject(db).project;
      await call(first, "/internal/init", { projectId, accessHash, scene: initialScene });
      const saved = await call(first, "/internal/execute", { input: add("persisted") });
      const restarted = makeProject(db).project;
      const read = await call(restarted, "/internal/read");
      expect(read.status).toBe(200);
      expect(read.revision).toBe(saved.revision);
      expect(read.hash).toBe(saved.hash);
      expect(read.scene.objects).toHaveLength(1);
      expect(read.scene.objects[0].id).toBe("persisted");
    } finally {
      db.close();
    }
  });

  it("supports undo and redo and retains only the newest 200 revision rows", async () => {
    const { db, project } = makeProject();
    try {
      await call(project, "/internal/init", { projectId, accessHash, scene: initialScene });
      const first = await call(project, "/internal/execute", { input: add("history"), commandId: "cmd-history-add" });
      expect(first.status).toBe(200);
      const undone = await call(project, "/internal/undo");
      expect(undone.status).toBe(200);
      expect(undone.result.scene.objects).toHaveLength(0);
      const redone = await call(project, "/internal/redo");
      expect(redone.status).toBe(200);
      expect(redone.result.scene.objects).toHaveLength(1);

      for (let index = 0; index < 205; index += 1) {
        const response = await call(project, "/internal/execute", { input: { command: "rename", id: "history", name: `Revision ${index}` } });
        expect(response.status).toBe(200);
      }
      const rows = new SqliteAdapter(db).exec<{ revision: number }>("SELECT revision FROM project_revisions ORDER BY revision").toArray();
      expect(rows).toHaveLength(CLOUD_PROJECT_LIMITS.maxRevisionRows);
      expect(rows[0].revision).toBe(rows.at(-1)!.revision - CLOUD_PROJECT_LIMITS.maxRevisionRows + 1);
      const retry = await call(project, "/internal/execute", { input: add("history"), commandId: "cmd-history-add" });
      expect(retry.status).toBe(200);
      expect(retry.duplicate).toBe(true);
      expect(retry.revision).toBe(first.revision);
      expect(retry.result.scene.objects).toHaveLength(1);
    } finally {
      db.close();
    }
  }, 15_000);

  it("rejects the 101st object and an oversized scene request at the configured limits", async () => {
    const tooMany = makeProject();
    try {
      const response = await call(tooMany.project, "/internal/init", {
        projectId,
        accessHash,
        scene: { level: "weak", objects: Array.from({ length: CLOUD_PROJECT_LIMITS.maxObjects + 1 }, (_, index) => ({
          id: `object-${index}`, name: `Object ${index}`, primitive: "cube",
          transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          material: { color: "#123456", metalness: 0, roughness: 0.5 },
        })) },
      });
      expect(response.status).toBe(413);
      expect(response.error).toBe("SCENE_LIMIT");
    } finally {
      tooMany.db.close();
    }

    const oversized = makeProject();
    try {
      const scene = { level: "weak", objects: [], oversizedPayload: "x".repeat(CLOUD_PROJECT_LIMITS.maxSceneBytes) };
      const encodedBytes = new TextEncoder().encode(JSON.stringify(scene)).byteLength;
      expect(encodedBytes).toBeGreaterThan(CLOUD_PROJECT_LIMITS.maxSceneBytes);
      expect(CLOUD_PROJECT_LIMITS.maxSceneBytes).toBe(262_144);
      const response = await call(oversized.project, "/internal/init", { projectId, accessHash, scene });
      expect(response.status).toBe(413);
      expect(response.error).toBe("SCENE_LIMIT");
    } finally {
      oversized.db.close();
    }
  });

  it("limits authenticated project API calls to 120 per minute", async () => {
    const { db, project } = makeProject();
    const token = "ABCDEFGHIJKLMNOPQRSTUV";
    try {
      await call(project, "/internal/init", { projectId, accessHash: await hashProjectToken(token), scene: initialScene });
      for (let index = 0; index < CLOUD_PROJECT_LIMITS.maxRequestsPerMinute; index += 1) {
        expect((await call(project, "/internal/read", { accessToken: token })).status).toBe(200);
      }
      const limited = await call(project, "/internal/read", { accessToken: token });
      expect(limited.status).toBe(429);
      expect(limited.error).toBe("RATE_LIMIT");
    } finally {
      db.close();
    }
  });

  it("deletes the project and expires idle state after 30 days", async () => {
    vi.useFakeTimers();
    const { db, state, project } = makeProject();
    try {
      await call(project, "/internal/init", { projectId, accessHash, scene: initialScene });
      const socket = new FakeSocket();
      state.sockets.push(socket);
      const deleted = await call(project, "/internal/delete");
      expect(deleted.status).toBe(200);
      expect((await call(project, "/internal/read")).status).toBe(404);
      expect(socket.closed[0]?.reason).toBe("Cloud copy deleted");

      await call(project, "/internal/init", { projectId, accessHash, scene: initialScene });
      const idleSocket = new FakeSocket();
      state.sockets.push(idleSocket);
      vi.setSystemTime(Date.now() + 31 * 24 * 60 * 60 * 1000);
      await project.alarm();
      expect(idleSocket.closed[0]?.reason).toBe("Project expired after 30 idle days");
      expect((await call(project, "/internal/read")).status).toBe(404);
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });
});
