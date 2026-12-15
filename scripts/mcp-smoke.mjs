import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const port = Number(process.env.NEXORA_BRIDGE_TEST_PORT || 8797);
const origin = `http://127.0.0.1:${port}`;
const persistDir = mkdtempSync(join(tmpdir(), "nexora-bridge-smoke-"));
const child = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--config", "workers/bridge/wrangler.toml", "--ip", "127.0.0.1", "--port", String(port), "--persist-to", persistDir], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
const childExit = new Promise((resolve) => child.once("exit", resolve));
let serverOutput = "";
for (const stream of [child.stdout, child.stderr]) stream?.on("data", (chunk) => { serverOutput = `${serverOutput}${chunk.toString()}`.slice(-6000); });
let session;
let client;
let bearerClient;
let manageToken = "";

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Wrangler dev exited before its health endpoint became available.");
    try {
      const response = await fetch(`${origin}/health`);
      if (response.ok) return;
    } catch { /* starting */ }
    await delay(500);
  }
  throw new Error("Wrangler dev did not start within 30 seconds.");
}

try {
  await waitForServer();
  const created = await fetch(`${origin}/api/sessions`, { method: "POST", headers: { Origin: "http://localhost:5173", "content-type": "application/json" }, body: JSON.stringify({ ttlHours: 1 }) });
  if (!created.ok) {
    const failure = await created.json().catch(() => ({}));
    const code = typeof failure?.error === "string" && /^[A-Z_]{2,48}$/.test(failure.error) ? failure.error : "UNKNOWN";
    throw new Error(`Local session creation failed (${created.status}, ${code}).`);
  }
  session = await created.json();
  manageToken = session.manageToken;
  const transport = new StreamableHTTPClientTransport(new URL(session.mcpUrl));
  client = new Client({ name: "nexora-bridge-smoke", version: "0.1.0" });
  await client.connect(transport);
  const result = await client.listTools();
  const bearerTransport = new StreamableHTTPClientTransport(new URL(session.bearerEndpoint), { requestInit: { headers: { Authorization: `Bearer ${session.secret}` } } });
  bearerClient = new Client({ name: "nexora-bridge-bearer-smoke", version: "0.1.0" });
  await bearerClient.connect(bearerTransport);
  const bearerResult = await bearerClient.listTools();
  const names = result.tools.map((tool) => tool.name).sort();
  const expected = ["analyze_reference", "capture_views", "compare_to_reference", "execute_commands", "fill_web", "get_environment", "get_job", "get_scene", "import_glb", "redo", "set_reference_frame", "undo"].sort();
  const bearerNames = bearerResult.tools.map((tool) => tool.name).sort();
  if (JSON.stringify(names) !== JSON.stringify(expected) || JSON.stringify(bearerNames) !== JSON.stringify(expected)) throw new Error("MCP tools/list did not return the expected contract on both authentication routes.");
  const resources = await client.listResources();
  if (!resources.resources.some((resource) => resource.uri === "nexora://playbooks/model-from-image")) throw new Error("MCP resources/list did not return the model-from-image playbook.");
  const playbook = await client.readResource({ uri: "nexora://playbooks/model-from-image" });
  const playbookPayload = JSON.stringify(playbook);
  if (!playbookPayload.includes("up to 8 iterations") || !playbookPayload.includes("fill_web")) throw new Error("MCP playbook resource did not return its bounded workflow.");
  const command = await client.callTool({ name: "execute_commands", arguments: { commands: [{ command: "add_primitive", primitive: "cube", id: "smoke-cube" }] } });
  if (command.isError) throw new Error("Lightweight cloud scene command failed while the renderer was closed.");
  const scene = await bearerClient.callTool({ name: "get_scene", arguments: {} });
  const sceneText = scene.content?.find((item) => item.type === "text")?.text ?? "";
  if (scene.isError || !sceneText.includes("smoke-cube")) throw new Error("Cloud scene read did not restore the lightweight command result while the renderer was closed.");
  process.stdout.write(`MCP SDK smoke passed: ${names.length} tools via secret-link and Bearer routes on Streamable HTTP.\n`);
} catch (error) {
  const scrubbed = serverOutput
    .replaceAll(session?.secret ?? "\u0000", "[redacted]")
    .replaceAll(manageToken || "\u0000", "[redacted]");
  process.stderr.write(`${error instanceof Error ? error.message : "Smoke test failed."}\n`);
  if (serverOutput && process.env.NEXORA_BRIDGE_DEBUG === "1") process.stderr.write(scrubbed.replace(/\/mcp\/[A-Za-z0-9_-]{22}/g, "/mcp/[redacted]").slice(-3000));
  process.exitCode = 1;
} finally {
  if (client) await client.close().catch(() => undefined);
  if (bearerClient) await bearerClient.close().catch(() => undefined);
  if (session?.id && manageToken) {
    await fetch(`${origin}/api/sessions/${session.id}`, { method: "DELETE", headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${manageToken}` } }).catch(() => undefined);
  }
  try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
  const exited = await Promise.race([childExit.then(() => true), delay(2000).then(() => false)]);
  if (!exited) { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } }
  rmSync(persistDir, { recursive: true, force: true });
}
