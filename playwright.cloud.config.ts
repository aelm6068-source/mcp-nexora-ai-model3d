import { defineConfig } from "@playwright/test";

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;

export default defineConfig({
  testDir: "./tests",
  testMatch: ["cloud-project.spec.ts"],
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: "http://127.0.0.1:5173",
    browserName: "chromium",
    serviceWorkers: "block",
    launchOptions: executablePath ? { executablePath, args: ["--no-sandbox"] } : { args: ["--no-sandbox"] },
  },
  webServer: [
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...process.env, VITE_BRIDGE_ORIGIN: "http://127.0.0.1:8798" },
    },
    {
      command: "bash -lc 'state=$(mktemp -d); npm run worker:dev -- --ip 127.0.0.1 --port 8798 --persist-to \"$state\"; status=$?; rm -rf \"$state\"; exit $status'",
      url: "http://127.0.0.1:8798/health",
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
