import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: ["worker-cors-local.spec.ts"],
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://127.0.0.1:5173",
    browserName: "chromium",
    serviceWorkers: "block",
    launchOptions: { args: ["--no-sandbox"] },
  },
  webServer: [
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "npm run worker:dev -- --ip 127.0.0.1 --port 8787",
      url: "http://127.0.0.1:8787/health",
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
