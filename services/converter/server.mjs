import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const BLENDER_SCRIPT = resolve(moduleDirectory, "blender_export_fbx.py");
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const DOWNLOAD_TTL_MS = 30 * 60 * 1000;
const JSON_CONTENT_TYPE = "application/json; charset=utf-8";

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(response, status, body, headers = {}) {
  response.writeHead(status, { "content-type": JSON_CONTENT_TYPE, "cache-control": "no-store", ...headers });
  response.end(JSON.stringify(body));
}

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function parseOptions(headerValue) {
  let parsed = {};
  if (headerValue) {
    try {
      parsed = JSON.parse(headerValue);
    } catch {
      throw new HttpError(400, "invalid_options", "Conversion options must be valid JSON.");
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "invalid_options", "Conversion options must be a JSON object.");
  }
  const allowedKeys = new Set(["axes", "unit", "includeMaterials"]);
  if (Object.keys(parsed).some((key) => !allowedKeys.has(key))) {
    throw new HttpError(400, "invalid_options", "Conversion options contain an unsupported field.");
  }
  const axes = parsed.axes ?? "Y-up";
  const unit = parsed.unit ?? "m";
  const includeMaterials = parsed.includeMaterials ?? true;
  if (axes !== "Y-up" && axes !== "Z-up") throw new HttpError(400, "invalid_options", "axes must be Y-up or Z-up.");
  if (!new Set(["m", "cm", "mm"]).has(unit)) throw new HttpError(400, "invalid_options", "unit must be m, cm, or mm.");
  if (typeof includeMaterials !== "boolean") throw new HttpError(400, "invalid_options", "includeMaterials must be a boolean.");
  return { axes, unit, includeMaterials };
}

function validateGlb(bytes) {
  if (bytes.byteLength < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.byteLength) {
    throw new HttpError(400, "invalid_glb", "The uploaded file is not a valid GLB 2.0 container.");
  }
  let offset = 12;
  let json = null;
  while (offset + 8 <= bytes.byteLength) {
    const length = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    offset += 8;
    if (length > bytes.byteLength - offset) throw new HttpError(400, "invalid_glb", "The GLB chunk lengths are invalid.");
    if (type === 0x4e4f534a && json === null) json = bytes.toString("utf8", offset, offset + length).replace(/[\u0000\u0020]+$/u, "");
    offset += length;
  }
  if (offset !== bytes.byteLength || json === null) throw new HttpError(400, "invalid_glb", "The GLB JSON chunk is missing or malformed.");
  let document;
  try {
    document = JSON.parse(json);
  } catch {
    throw new HttpError(400, "invalid_glb", "The GLB JSON chunk is not valid JSON.");
  }
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    for (const [key, item] of Object.entries(value)) {
      if (key === "uri" && typeof item === "string" && !item.startsWith("data:")) {
        throw new HttpError(400, "external_reference", "GLB files with external URI references are not accepted.");
      }
      visit(item);
    }
  };
  visit(document);
}

async function readRequestBody(request, maxUploadBytes = MAX_UPLOAD_BYTES) {
  const declaredLength = Number(request.headers["content-length"]);
  if (Number.isFinite(declaredLength) && declaredLength > maxUploadBytes) {
    request.resume();
    throw new HttpError(413, "file_too_large", `The upload limit is ${maxUploadBytes} bytes.`);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.byteLength;
    if (total > maxUploadBytes) {
      request.resume();
      throw new HttpError(413, "file_too_large", `The upload limit is ${maxUploadBytes} bytes.`);
    }
    chunks.push(chunk);
  }
  if (total === 0) throw new HttpError(400, "empty_upload", "Upload a GLB file in the request body.");
  return Buffer.concat(chunks, total);
}

function runBlender({ blenderPath, inputPath, outputPath, directory, options, timeoutMs }) {
  return new Promise((resolvePromise, rejectPromise) => {
    const environment = {
      PATH: process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      LANG: process.env.LANG || "C.UTF-8",
      HOME: directory,
      TMPDIR: directory,
      BLENDER_USER_CONFIG: join(directory, "config"),
      NEXORA_FBX_AXES: options.axes,
      NEXORA_FBX_UNIT: options.unit,
      NEXORA_FBX_INCLUDE_MATERIALS: String(options.includeMaterials),
    };
    const child = spawn(blenderPath, ["--background", "--factory-startup", "--python-exit-code", "1", "--python", BLENDER_SCRIPT, "--", inputPath, outputPath], {
      cwd: directory,
      env: environment,
      shell: false,
      stdio: "ignore",
    });
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      rejectPromise(new Error("conversion_timeout"));
    }, timeoutMs);
    timeout.unref?.();
    child.once("error", () => {
      clearTimeout(timeout);
      rejectPromise(new Error("converter_unavailable"));
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      if (code === 0 && !signal) resolvePromise();
      else rejectPromise(new Error("conversion_failed"));
    });
  });
}

export async function convertGlbToFbx({ inputPath, outputPath, directory, options, env = process.env, timeoutMs = 120_000 }) {
  await mkdir(join(directory, "config"), { recursive: true, mode: 0o700 });
  await runBlender({
    blenderPath: env.BLENDER_BIN || "blender",
    inputPath,
    outputPath,
    directory,
    options,
    timeoutMs,
  });
}

function originPolicy(env) {
  return new Set(String(env.CONVERTER_CORS_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean));
}

function authorized(request, apiKey) {
  if (!apiKey) return true;
  const authorization = request.headers.authorization || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return Boolean(match && safeEqual(match[1], apiKey));
}

function safeJobResponse(job) {
  return {
    id: job.id,
    status: job.status,
    createdAt: new Date(job.createdAt).toISOString(),
    updatedAt: new Date(job.updatedAt).toISOString(),
    ...(job.status === "completed" ? {
      download_url: `/v1/jobs/${job.id}/download?token=${job.downloadToken}`,
      expires_at: new Date(job.expiresAt).toISOString(),
    } : {}),
    ...(job.status === "failed" ? { error: job.error } : {}),
  };
}

export function createConverterServer({ env = process.env, convert = convertGlbToFbx, clock = Date.now, tempRoot = tmpdir(), downloadTtlMs = DOWNLOAD_TTL_MS, maxUploadBytes = MAX_UPLOAD_BYTES, maxConcurrentJobs = Number.parseInt(env.MAX_CONCURRENT_JOBS || "2", 10), cleanupIntervalMs = 60_000 } = {}) {
  const allowedOrigins = originPolicy(env);
  const apiKey = env.CONVERTER_API_KEY || "";
  const maxJobs = Number.isInteger(maxConcurrentJobs) && maxConcurrentJobs > 0 ? Math.min(maxConcurrentJobs, 8) : 2;
  const jobs = new Map();
  let activeJobs = 0;

  const cleanupExpired = async () => {
    const now = clock();
    for (const [id, job] of jobs) {
      if (job.expiresAt !== null && job.expiresAt <= now) {
        jobs.delete(id);
        await rm(job.directory, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  };
  const cleanupTimer = setInterval(() => { void cleanupExpired(); }, cleanupIntervalMs);
  cleanupTimer.unref?.();

  const server = createServer(async (request, response) => {
    const requestUrl = new URL(request.url || "/", "http://converter.local");
    const origin = request.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      sendJson(response, 403, { error: "origin_not_allowed", message: "This origin is not allowed." });
      return;
    }
    if (origin) {
      response.setHeader("access-control-allow-origin", origin);
      response.setHeader("vary", "Origin");
      response.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
      response.setHeader("access-control-allow-headers", "Authorization, Content-Type, X-Conversion-Options");
      response.setHeader("access-control-expose-headers", "Content-Disposition, Location");
      response.setHeader("access-control-max-age", "600");
    }
    if (request.method === "OPTIONS") {
      response.writeHead(204, { "cache-control": "no-store" });
      response.end();
      return;
    }
    if (requestUrl.pathname === "/health" && request.method === "GET") {
      sendJson(response, 200, { status: "ok" });
      return;
    }
    if (!authorized(request, apiKey)) {
      sendJson(response, 401, { error: "unauthorized", message: "A valid API key is required." }, { "www-authenticate": "Bearer" });
      return;
    }

    let reservedSlot = false;
    let temporaryDirectory = null;
    try {
      if (requestUrl.pathname === "/v1/jobs" && request.method === "POST") {
        const target = requestUrl.searchParams.get("target");
        if (target !== "fbx") throw new HttpError(400, "unsupported_target", "target must be fbx.");
        const contentType = String(request.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (!new Set(["model/gltf-binary", "application/octet-stream", "application/glb"]).has(contentType)) {
          throw new HttpError(415, "unsupported_media_type", "Send a GLB file as application/octet-stream or model/gltf-binary.");
        }
        const options = parseOptions(request.headers["x-conversion-options"]);
        if (activeJobs >= maxJobs) {
          request.resume();
          throw new HttpError(429, "capacity_reached", "The converter is busy. Retry shortly.");
        }
        activeJobs += 1;
        reservedSlot = true;
        const inputBytes = await readRequestBody(request, maxUploadBytes);
        validateGlb(inputBytes);
        const id = randomUUID();
        const directory = await mkdtemp(join(tempRoot, "nexora-converter-"));
        temporaryDirectory = directory;
        const inputPath = join(directory, "input.glb");
        const outputPath = join(directory, "converted-model.fbx");
        await writeFile(inputPath, inputBytes, { mode: 0o600, flag: "wx" });
        const now = clock();
        const job = { id, directory, inputPath, outputPath, status: "queued", createdAt: now, updatedAt: now, expiresAt: null, downloadToken: null, error: null };
        jobs.set(id, job);
        const accepted = safeJobResponse(job);
        reservedSlot = false;
        temporaryDirectory = null;
        void (async () => {
          job.status = "running";
          job.updatedAt = clock();
          try {
            await convert({ inputPath, outputPath, directory, options, env });
            const outputStat = await stat(outputPath);
            if (!outputStat.isFile() || outputStat.size === 0) throw new Error("conversion_failed");
            job.status = "completed";
            job.downloadToken = randomBytes(32).toString("hex");
            job.expiresAt = clock() + downloadTtlMs;
          } catch (error) {
            const message = error instanceof Error ? error.message : "";
            job.status = "failed";
            job.error = message === "converter_unavailable" ? "converter_unavailable" : message === "conversion_timeout" ? "conversion_timeout" : "conversion_failed";
            job.expiresAt = clock() + downloadTtlMs;
            await rm(job.outputPath, { force: true }).catch(() => undefined);
          } finally {
            job.updatedAt = clock();
            activeJobs = Math.max(0, activeJobs - 1);
          }
        })();
        sendJson(response, 202, accepted, { location: `/v1/jobs/${id}` });
        return;
      }

      const downloadMatch = requestUrl.pathname.match(/^\/v1\/jobs\/([0-9a-f-]{36})\/download$/i);
      if (downloadMatch && request.method === "GET") {
        const job = jobs.get(downloadMatch[1]);
        if (!job || job.status !== "completed" || job.expiresAt <= clock() || !safeEqual(requestUrl.searchParams.get("token") || "", job.downloadToken || "")) {
          throw new HttpError(404, "download_unavailable", "The download link is unavailable or expired.");
        }
        const file = await readFile(job.outputPath);
        response.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-length": file.byteLength,
          "content-disposition": 'attachment; filename="converted-model.fbx"',
          "cache-control": "no-store",
        });
        response.end(file);
        return;
      }

      const statusMatch = requestUrl.pathname.match(/^\/v1\/jobs\/([0-9a-f-]{36})$/i);
      if (statusMatch && request.method === "GET") {
        const job = jobs.get(statusMatch[1]);
        if (!job || (job.expiresAt !== null && job.expiresAt <= clock())) throw new HttpError(404, "job_not_found", "The job was not found or has expired.");
        sendJson(response, 200, safeJobResponse(job));
        return;
      }
      throw new HttpError(404, "not_found", "Route not found.");
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const code = error instanceof HttpError ? error.code : "internal_error";
      const message = error instanceof HttpError ? error.message : "The request could not be completed.";
      if (!response.headersSent) sendJson(response, status, { error: code, message }, status === 429 ? { "retry-after": "2" } : {});
      else response.destroy();
    } finally {
      if (reservedSlot) activeJobs = Math.max(0, activeJobs - 1);
      if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  server.on("close", () => {
    clearInterval(cleanupTimer);
    for (const job of jobs.values()) void rm(job.directory, { recursive: true, force: true }).catch(() => undefined);
    jobs.clear();
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number.parseInt(process.env.PORT || "8787", 10);
  const host = process.env.HOST || "0.0.0.0";
  const server = createConverterServer();
  server.listen(port, host, () => {
    process.stdout.write(`converter listening on ${host}:${port}\n`);
  });
}
