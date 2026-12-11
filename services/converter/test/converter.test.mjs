import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { createConverterServer, MAX_UPLOAD_BYTES } from "../server.mjs";

const servers = new Set();
const directories = new Set();

async function startServer(options) {
  const server = createConverterServer({ cleanupIntervalMs: 20, ...options });
  servers.add(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server) {
  if (!server.listening) return;
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections?.();
  await closed;
  servers.delete(server);
}

function makeGlb({ uri } = {}) {
  const positions = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const document = {
    asset: { version: "2.0", generator: "Nexora converter test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }],
    buffers: [{ byteLength: positions.byteLength }],
    ...(uri ? { images: [{ uri }] } : {}),
  };
  const json = Buffer.from(JSON.stringify(document));
  const jsonPadded = Buffer.concat([json, Buffer.alloc((4 - json.byteLength % 4) % 4, 0x20)]);
  const binPadded = Buffer.concat([positions, Buffer.alloc((4 - positions.byteLength % 4) % 4)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonPadded.byteLength + 8 + binPadded.byteLength, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonPadded.byteLength, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binPadded.byteLength, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, jsonPadded, binHeader, binPadded]);
}

async function waitForJob(baseUrl, id, headers = {}) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${baseUrl}/v1/jobs/${id}`, { headers });
    assert.equal(response.status, 200);
    const result = await response.json();
    if (result.status === "completed" || result.status === "failed") return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for a converter job.");
}

afterEach(async () => {
  await Promise.all([...servers].map(closeServer));
  await Promise.all([...directories].map((directory) => rm(directory, { recursive: true, force: true })));
  directories.clear();
});

test("HTTP flow accepts a GLB, applies CORS and API-key checks, converts, and downloads the result", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "nexora-converter-test-"));
  directories.add(tempRoot);
  const { server, baseUrl } = await startServer({
    env: { CONVERTER_CORS_ORIGINS: "https://nexora.example", CONVERTER_API_KEY: "test-key", MAX_CONCURRENT_JOBS: "1" },
    tempRoot,
    convert: async ({ outputPath, options }) => {
      assert.deepEqual(options, { axes: "Z-up", unit: "cm", includeMaterials: false });
      await writeFile(outputPath, Buffer.from("mock-fbx"));
    },
  });
  const allowedOrigin = "https://nexora.example";
  const commonHeaders = { origin: allowedOrigin, authorization: "Bearer test-key" };
  const unauthorized = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { origin: allowedOrigin, "content-type": "model/gltf-binary" }, body: makeGlb(),
  });
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get("access-control-allow-origin"), allowedOrigin);

  const blockedOrigin = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { origin: "https://bad.example", authorization: "Bearer test-key", "content-type": "model/gltf-binary" }, body: makeGlb(),
  });
  assert.equal(blockedOrigin.status, 403);

  const accepted = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST",
    headers: { ...commonHeaders, "content-type": "model/gltf-binary", "x-conversion-options": JSON.stringify({ axes: "Z-up", unit: "cm", includeMaterials: false }) },
    body: makeGlb(),
  });
  assert.equal(accepted.status, 202);
  const acceptedBody = await accepted.json();
  const completed = await waitForJob(baseUrl, acceptedBody.id, { authorization: "Bearer test-key", origin: allowedOrigin });
  assert.equal(completed.status, "completed");
  const downloaded = await fetch(`${baseUrl}${completed.download_url}`, { headers: { authorization: "Bearer test-key", origin: allowedOrigin } });
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get("content-disposition"), 'attachment; filename="converted-model.fbx"');
  assert.equal(await downloaded.text(), "mock-fbx");
  await closeServer(server);
});

test("rejects oversized, malformed, external-reference, unsupported-target, and unsupported-option requests", async () => {
  const { baseUrl } = await startServer({ env: {}, convert: async () => assert.fail("The converter must not run for invalid input.") });
  const tooLarge = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { "content-type": "model/gltf-binary" }, body: Buffer.alloc(MAX_UPLOAD_BYTES + 1),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).error, "file_too_large");

  const invalid = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { "content-type": "model/gltf-binary" }, body: Buffer.from("not a glb"),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, "invalid_glb");

  const external = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { "content-type": "model/gltf-binary" }, body: makeGlb({ uri: "https://files.example/texture.png" }),
  });
  assert.equal(external.status, 400);
  assert.equal((await external.json()).error, "external_reference");

  const target = await fetch(`${baseUrl}/v1/jobs?target=usdz`, {
    method: "POST", headers: { "content-type": "model/gltf-binary" }, body: makeGlb(),
  });
  assert.equal(target.status, 400);
  const option = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { "content-type": "model/gltf-binary", "x-conversion-options": JSON.stringify({ script: "not accepted" }) }, body: makeGlb(),
  });
  assert.equal(option.status, 400);
});

test("capacity is bounded and completed download links expire", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "nexora-converter-test-"));
  directories.add(tempRoot);
  const { baseUrl } = await startServer({
    env: {}, tempRoot, maxConcurrentJobs: 1, downloadTtlMs: 40,
    convert: async ({ outputPath }) => { await new Promise((resolve) => setTimeout(resolve, 60)); await writeFile(outputPath, "mock-fbx"); },
  });
  const request = () => fetch(`${baseUrl}/v1/jobs?target=fbx`, { method: "POST", headers: { "content-type": "model/gltf-binary" }, body: makeGlb() });
  const first = await request();
  assert.equal(first.status, 202);
  const second = await request();
  assert.equal(second.status, 429);
  const job = await first.json();
  const completed = await waitForJob(baseUrl, job.id);
  assert.equal(completed.status, "completed");
  await new Promise((resolve) => setTimeout(resolve, 55));
  const expired = await fetch(`${baseUrl}${completed.download_url}`);
  assert.equal(expired.status, 404);
});

test("simultaneous uploads reserve capacity before asynchronous body reads", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "nexora-converter-test-"));
  directories.add(tempRoot);
  const { baseUrl } = await startServer({
    env: {}, tempRoot, maxConcurrentJobs: 1,
    convert: async ({ outputPath }) => { await new Promise((resolve) => setTimeout(resolve, 40)); await writeFile(outputPath, "mock-fbx"); },
  });
  const request = () => fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { "content-type": "model/gltf-binary" }, body: makeGlb(),
  });
  const responses = await Promise.all([request(), request()]);
  assert.deepEqual(responses.map((response) => response.status).sort((a, b) => a - b), [202, 429]);
  const accepted = responses.find((response) => response.status === 202);
  assert.ok(accepted);
  const job = await accepted.json();
  const completed = await waitForJob(baseUrl, job.id);
  assert.equal(completed.status, "completed");
});

test("real Blender converts a generated GLB when Blender is installed", { timeout: 60_000 }, async (context) => {
  const availability = spawnSync(process.env.BLENDER_BIN || "blender", ["--version"], { stdio: "ignore" });
  if (availability.error || availability.status !== 0) {
    context.skip("Blender is not available in this environment.");
    return;
  }
  const tempRoot = await mkdtemp(join(tmpdir(), "nexora-converter-blender-test-"));
  directories.add(tempRoot);
  const { baseUrl } = await startServer({ env: {}, tempRoot, maxConcurrentJobs: 1 });
  const response = await fetch(`${baseUrl}/v1/jobs?target=fbx`, {
    method: "POST", headers: { "content-type": "model/gltf-binary", "x-conversion-options": JSON.stringify({ axes: "Y-up", unit: "m", includeMaterials: true }) }, body: makeGlb(),
  });
  assert.equal(response.status, 202);
  const job = await response.json();
  const completed = await waitForJob(baseUrl, job.id);
  assert.equal(completed.status, "completed", `Blender conversion failed: ${completed.error || "unknown error"}`);
  const downloaded = await fetch(`${baseUrl}${completed.download_url}`);
  assert.equal(downloaded.status, 200);
  const file = Buffer.from(await downloaded.arrayBuffer());
  assert.ok(file.length > 128);
  assert.equal(file.subarray(0, 4).toString("ascii"), "Kayd");
});
