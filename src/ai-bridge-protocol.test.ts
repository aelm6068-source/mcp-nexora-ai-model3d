import { describe, expect, it } from "vitest";
import { BRIDGE_LIMITS, NO_BROWSER_MESSAGE } from "./ai-bridge-protocol";

describe("AI bridge protocol contract", () => {
  it("keeps the agreed request, timeout, session, and activity limits", () => {
    expect(BRIDGE_LIMITS.maxBodyBytes).toBe(1_000_000);
    expect(BRIDGE_LIMITS.maxPendingPerSession).toBe(2);
    expect(BRIDGE_LIMITS.timeoutMs).toBe(25_000);
    expect(BRIDGE_LIMITS.defaultSessionHours).toBe(24);
    expect(BRIDGE_LIMITS.maxSessionHours).toBe(168);
    expect(BRIDGE_LIMITS.activityLimit).toBe(20);
  });

  it("contains the exact Arabic connection phrase and English equivalent", () => {
    expect(NO_BROWSER_MESSAGE).toContain("افتح Nexora واضغط ربط الذكاء الاصطناعي");
    expect(NO_BROWSER_MESSAGE).toContain("Open Nexora and click Connect AI");
  });
});
