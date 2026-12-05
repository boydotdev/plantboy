import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const workspaceRoot = fileURLToPath(new URL("../..", import.meta.url));
const commitPattern = /^[0-9a-f]{40}$/u;

function checkedOutCommit(): string | undefined {
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: workspaceRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    return commitPattern.test(commit) ? commit : undefined;
  } catch {
    return undefined;
  }
}

function releaseCommit(command: "serve" | "build"): string {
  const configured = process.env["PLANTBOY_BUILD_COMMIT"];
  const commitFile = resolve(workspaceRoot, ".plantboy-deploy-commit");
  const fromFile = existsSync(commitFile) ? readFileSync(commitFile, "utf8").trim() : undefined;
  // A clean source checkout has an immutable commit even when the release wrapper did not need
  // to inject one. Distribution builds without Git still require the explicit release marker.
  const commit = configured ?? fromFile ?? checkedOutCommit();
  if (commit !== undefined && commitPattern.test(commit)) {
    return commit;
  }
  if (command === "build") {
    throw new Error("Production web builds require PLANTBOY_BUILD_COMMIT (a full 40-character lowercase SHA).");
  }
  return "development";
}

function assetVersion(): string {
  const manifestPath = resolve(workspaceRoot, "public/assets/runtime-manifest.json");
  const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
  const value = parsed["assetVersion"];
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9._-]{0,127}$/iu.test(value)) {
    throw new Error("The runtime asset manifest must provide a valid immutable assetVersion.");
  }
  return value;
}

export default defineConfig(({ command }) => ({
  root: fileURLToPath(new URL(".", import.meta.url)),
  publicDir: resolve(workspaceRoot, "public"),
  plugins: [react()],
  define: {
    __PLANTBOY_BUILD_COMMIT__: JSON.stringify(releaseCommit(command)),
    __PLANTBOY_ASSET_VERSION__: JSON.stringify(assetVersion())
  },
  resolve: {
    alias: {
      "@plantboy/contracts": `${workspaceRoot}/packages/contracts/src/index.ts`,
      "@plantboy/content": `${workspaceRoot}/packages/content/src/index.ts`,
      "@plantboy/sim": `${workspaceRoot}/packages/sim/src/index.ts`,
      "@plantboy/protocol": `${workspaceRoot}/packages/protocol/src/index.ts`,
      "@plantboy/persistence": `${workspaceRoot}/packages/persistence/src/index.ts`,
      "@plantboy/renderer": `${workspaceRoot}/packages/renderer/src/index.ts`,
      "@plantboy/engine-client": `${workspaceRoot}/packages/engine-client/src/index.ts`,
      "@plantboy/ui": `${workspaceRoot}/packages/ui/src/index.ts`,
      "@plantboy/audio": `${workspaceRoot}/packages/audio/src/index.ts`
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true
  }
}));
