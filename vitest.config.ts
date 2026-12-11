import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "workers/bridge/test/**/*.test.ts"],
    environment: "node",
    clearMocks: true,
  },
});
