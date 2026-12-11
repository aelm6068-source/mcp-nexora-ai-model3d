import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

function copyLocalDecoders(): void {
  const decoderCopies = [
    ["examples/jsm/libs/draco/draco_decoder.js", "public/decoders/draco/draco_decoder.js"],
    ["examples/jsm/libs/draco/draco_wasm_wrapper.js", "public/decoders/draco/draco_wasm_wrapper.js"],
    ["examples/jsm/libs/draco/draco_decoder.wasm", "public/decoders/draco/draco_decoder.wasm"],
    ["examples/jsm/libs/basis/basis_transcoder.js", "public/decoders/basis/basis_transcoder.js"],
    ["examples/jsm/libs/basis/basis_transcoder.wasm", "public/decoders/basis/basis_transcoder.wasm"],
  ];
  for (const [source, destination] of decoderCopies) {
    const output = resolve(destination);
    mkdirSync(resolve(output, ".."), { recursive: true });
    copyFileSync(resolve("node_modules/three", source), output);
  }
}

copyLocalDecoders();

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

function pwaAppShellPlugin(): Plugin {
  return {
    name: "nexora-pwa-app-shell",
    apply: "build",
    generateBundle(_options, bundle) {
      const deferredLoaderAsset = /(?:^|\/)(?:DRACOLoader|KTX2Loader|GLTFLoader|draco_decoder|draco_wasm_wrapper|basis_transcoder|meshopt_decoder)(?:[-.][^/]*)?$/i;
      const bundledFiles = Object.keys(bundle)
        .filter((fileName) => !deferredLoaderAsset.test(fileName))
        .map((fileName) => `/${fileName}`);
      const publicFiles = [
        "/manifest.webmanifest",
        "/favicon.svg",
        "/apple-touch-icon.png",
        "/icons/nexora-icon.svg",
        "/icons/icon-192.png",
        "/icons/icon-512.png",
        "/icons/icon-maskable-512.png",
        "/fonts/ibm-plex-sans-arabic-400-latin.woff2",
        "/fonts/ibm-plex-sans-arabic-400-arabic.woff2",
        "/fonts/ibm-plex-sans-arabic-500-latin.woff2",
        "/fonts/ibm-plex-sans-arabic-500-arabic.woff2",
        "/fonts/ibm-plex-sans-arabic-700-latin.woff2",
        "/fonts/ibm-plex-sans-arabic-700-arabic.woff2",
      ];
      const precacheUrls = Array.from(new Set(["/", ...bundledFiles, ...publicFiles]));
      const template = readFileSync(new URL("./scripts/pwa-service-worker-template.js", import.meta.url), "utf8");
      const worker = template
        .replace("__NEXORA_CACHE_NAME__", JSON.stringify(`nexora-shell-${buildInfo.date}-${buildInfo.commit}`))
        .replace("__NEXORA_PRECACHE_URLS__", JSON.stringify(precacheUrls));
      this.emitFile({ type: "asset", fileName: "sw.js", source: worker });
    },
  };
}

export default defineConfig({
  base: "/",
  plugins: [pwaAppShellPlugin()],
  define: {
    __BUILD_COMMIT__: JSON.stringify(buildInfo.commit),
    __BUILD_DATE__: JSON.stringify(buildInfo.date),
  },
  build: {
    target: "es2022",
  },
});
