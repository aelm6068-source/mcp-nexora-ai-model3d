import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";

function getBuildInfo(): { commit: string; date: string } {
  try {
    return {
      commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(),
      date: execFileSync("git", ["show", "-s", "--format=%cs", "HEAD"], { encoding: "utf8" }).trim(),
    };
  } catch {
    return { commit: "dev", date: new Date().toISOString().slice(0, 10) };
  }
}

const buildInfo = getBuildInfo();

export default defineConfig({
  base: "/",
  define: {
    __BUILD_COMMIT__: JSON.stringify(buildInfo.commit),
    __BUILD_DATE__: JSON.stringify(buildInfo.date),
  },
  build: {
    target: "es2022",
  },
});
