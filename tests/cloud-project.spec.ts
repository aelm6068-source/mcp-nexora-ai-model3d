import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test } from "@playwright/test";

const bridgeOrigin = "http://127.0.0.1:8798";
const cubeId = "e2e-cloud-cube";

function toolJson(result: { isError?: boolean; content?: Array<{ type?: string; text?: string }> }): Record<string, unknown> {
  expect(result.isError).not.toBe(true);
  const text = result.content?.find((item) => item.type === "text")?.text;
  expect(typeof text).toBe("string");
  return JSON.parse(text as string) as Record<string, unknown>;
}

test("restores a cloud scene changed through the local MCP worker", async ({ page, context }) => {
  let createdSession: { id: string; secret: string; manageToken: string } | null = null;
  let projectId: string | null = null;
  let mcpClient: Client | null = null;

  try {
    await page.addInitScript(() => {
      const originalWebSocketSend = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data: string | ArrayBufferLike | Blob | ArrayBufferView) {
        if (typeof data === "string") {
          try {
            const message = JSON.parse(data) as { type?: string; manageToken?: string };
            if (message.type === "auth" && message.manageToken) (window as Window & { __cloudE2eManageToken?: string }).__cloudE2eManageToken = message.manageToken;
          } catch { /* ignore non-auth messages */ }
        }
        return originalWebSocketSend.call(this, data);
      };
    });
    await page.goto("/#/new");
    await page.locator("#project-name").fill("Cloud E2E project");
    await page.locator('#project-form button[type="submit"]').click();
    await expect(page.locator(".screen-design")).toBeVisible();
    await expect(page.locator(".viewport-host canvas")).toBeAttached();

    await page.locator('[data-action="open-settings"]').click();
    await page.locator('[data-action="toggle-ai-bridge"]').click();
    await page.locator('[data-action="create-ai-bridge-session"]').click();
    projectId = decodeURIComponent(new URL(page.url()).hash.replace(/^#\/design\//, ""));
    expect(projectId).toBeTruthy();
    await expect(page.locator("#ai-bridge-connection-status")).toContainText("متصل");
    await page.locator('[data-action="toggle-ai-bridge-link"]').click({ noWaitAfter: true });
    await page.locator('[data-action="toggle-ai-bridge-bearer"]').click({ noWaitAfter: true });
    const values = await page.locator(".ai-bridge-secret-value").allTextContents();
    await page.waitForFunction(() => Boolean((window as Window & { __cloudE2eManageToken?: string }).__cloudE2eManageToken));
    const manageToken = await page.evaluate(() => (window as Window & { __cloudE2eManageToken: string }).__cloudE2eManageToken);
    const secret = values[0]?.split("/mcp/").at(-1) ?? "";
    const id = values[1]?.split("/mcp/").at(-1) ?? "";
    createdSession = { id, secret, manageToken };
    expect(createdSession.id).toBeTruthy();
    expect(createdSession.secret).toBeTruthy();
    expect(createdSession.manageToken).toBeTruthy();
    await expect(page.locator("[data-cloud-status]")).toContainText("r0");

    await page.close();

    const transport = new StreamableHTTPClientTransport(new URL(`${bridgeOrigin}/mcp/${createdSession.secret}`));
    mcpClient = new Client({ name: "cloud-e2e", version: "0.1.0" });
    await mcpClient.connect(transport);

    const executeResult = await mcpClient.callTool({
      name: "execute_commands",
      arguments: {
        commands: [{ command: "add_primitive", primitive: "cube", id: cubeId, name: "Cloud E2E Cube" }],
      },
    });
    const executed = toolJson(executeResult);
    const executedScene = (executed.result as { scene?: { objects?: Array<{ id?: string }> } } | undefined)?.scene;
    expect(executedScene?.objects?.some((object) => object.id === cubeId)).toBe(true);

    const sceneResult = await mcpClient.callTool({ name: "get_scene", arguments: {} });
    const scenePayload = toolJson(sceneResult);
    const scene = scenePayload.scene as { objects?: Array<{ id?: string }> } | undefined;
    expect(scene?.objects?.some((object) => object.id === cubeId)).toBe(true);
    const revision = scenePayload.revision;
    expect(typeof revision).toBe("number");
    expect(revision as number).toBeGreaterThan(0);
  } finally {
    if (mcpClient) await mcpClient.close().catch(() => undefined);
    if (createdSession) {
      await context.request.delete(`${bridgeOrigin}/api/sessions/${createdSession.id}`, {
        headers: { authorization: `Bearer ${createdSession.manageToken}` },
      }).catch(() => undefined);
    }
  }

  expect(projectId).toBeTruthy();
  const restored = await context.newPage();
  try {
    await restored.goto(`/#/design/${encodeURIComponent(projectId as string)}`);
    await expect(restored.locator(".screen-design")).toBeVisible();
    await expect(restored.locator(`[data-object-row="${cubeId}"]`).filter({ visible: true }).first()).toBeVisible();
    await expect(restored.locator("[data-cloud-status]")).toHaveAttribute("data-state", "saved");
    await expect(restored.locator("[data-cloud-status]")).toContainText(/r[1-9][0-9]*/);
  } finally {
    await restored.close();
  }
});
