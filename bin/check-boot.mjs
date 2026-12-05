#!/usr/bin/env node
/**
 * Boot gate (task 1299, review finding FAB5-001): green gates must imply a bootable server.
 *
 * Incident this guards against: task 1295 shipped em dashes inside lore strings. The canonical
 * content-revision hasher (packages/content/src/canonical.ts) runs at MODULE LOAD via catalog.ts
 * and throws on non-ASCII input, so every server boot died at import while typecheck, build, and
 * check:boundaries stayed green and plant.boy.dev crash-looped for ~40 minutes.
 *
 * Two checks, both against BUILT artifacts (what production actually runs):
 *   1. Import packages/content/dist/catalog.js — the module-load hash runs here. On failure the
 *      content sources are scanned so the error names the offending file:line:col and snippet.
 *   2. Boot node apps/server/dist/index.js on an ephemeral localhost port with a scratch data
 *      directory, require /readyz, then verify the homepage and its JS/CSS before killing it.
 *
 * `--content-only` runs only check 1 (wired into `npm run build` so a non-ASCII canonical input
 * fails next to the edit). Deterministic; no network beyond 127.0.0.1.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const contentOnly = process.argv.includes("--content-only");
const READY_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 250;

function fail(message) {
  console.error(`check:boot FAILED — ${message}`);
  process.exit(1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Name every non-ASCII character in packages/content/src so the error lands next to the edit. */
function nonAsciiFindings() {
  const contentSource = join(repoRoot, "packages", "content", "src");
  const findings = [];
  for (const entry of readdirSync(contentSource, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) {
      continue;
    }
    const filePath = join(entry.parentPath, entry.name);
    const lines = readFileSync(filePath, "utf8").split("\n");
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex];
      for (let column = 0; column < line.length; column += 1) {
        const code = line.charCodeAt(column);
        if (code > 0x7f) {
          const snippet = line.slice(Math.max(0, column - 30), column + 30).trim();
          const codePoint = `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
          findings.push(`  ${filePath}:${lineIndex + 1}:${column + 1} — non-ASCII ${codePoint} "${line[column]}" in: ${snippet}`);
        }
      }
    }
  }
  return findings;
}

async function checkContentImport() {
  const catalogPath = join(repoRoot, "packages", "content", "dist", "catalog.js");
  if (!existsSync(catalogPath)) {
    fail(`${catalogPath} is missing — run \`npm run typecheck\` (or \`npm run build\`) first so tsc -b emits dist/.`);
  }
  try {
    await import(pathToFileURL(catalogPath).href);
  } catch (error) {
    const findings = nonAsciiFindings();
    const detail =
      findings.length > 0
        ? `\nOffending non-ASCII content input(s):\n${findings.join("\n")}`
        : "\n(no non-ASCII characters found in packages/content/src — the import failed for another reason; see the error above)";
    console.error(error);
    fail(`importing built content catalog (${catalogPath}) threw at module load.${detail}`);
  }
  console.log("check:boot [1/2] built content catalog imports cleanly (canonical revision hash computed).");
}

function ephemeralPort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function checkServerBoot() {
  const serverEntry = join(repoRoot, "apps", "server", "dist", "index.js");
  if (!existsSync(serverEntry)) {
    fail(`${serverEntry} is missing — run \`npm run typecheck\` (or \`npm run build\`) first so tsc -b emits dist/.`);
  }
  const port = await ephemeralPort();
  const dataDirectory = mkdtempSync(join(tmpdir(), "plantboy-check-boot-"));
  let output = "";
  const child = spawn(process.execPath, [serverEntry], {
    cwd: repoRoot,
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(port),
      PLANTBOY_DATA_DIR: dataDirectory
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  let exited = false;
  const exitPromise = new Promise((resolve) => {
    child.once("exit", () => { exited = true; resolve(undefined); });
  });

  const cleanup = async () => {
    if (!exited) {
      child.kill("SIGTERM");
      const forceKill = setTimeout(() => { if (!exited) { child.kill("SIGKILL"); } }, 2_000);
      await exitPromise;
      clearTimeout(forceKill);
    }
    rmSync(dataDirectory, { recursive: true, force: true });
  };

  // fail() calls process.exit, which would skip a `finally` — so collect the failure, always run
  // cleanup (kill the child, remove the scratch dir), and only then exit.
  let failure;
  let ready = false;
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) {
      failure = `built server exited before becoming ready (exit code ${child.exitCode}). Output:\n${output}`;
      break;
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/readyz`);
      if (response.ok) {
        const body = await response.json();
        if (body.status === "ready") {
          ready = true;
          break;
        }
      }
    } catch {
      // Server not accepting connections yet; keep polling until the deadline.
    }
    await sleep(POLL_INTERVAL_MS);
  }
  if (!ready && failure === undefined) {
    failure = `built server did not report /readyz {"status":"ready"} within ${READY_TIMEOUT_MS / 1000}s. Output:\n${output}`;
  }
  if (ready) {
    try {
      const origin = `http://127.0.0.1:${port}`;
      let homepage;
      for (const encoding of ["identity", "br, gzip"]) {
        const response = await fetch(`${origin}/`, {
          headers: { "accept-encoding": encoding },
          signal: AbortSignal.timeout(5_000)
        });
        homepage = await response.text();
        if (response.status !== 200 || !homepage.includes("<title>Plantboy</title>")) {
          throw new Error(`homepage returned ${response.status} for Accept-Encoding: ${encoding}, or is missing the Plantboy title`);
        }
        if (response.headers.get("cache-control") !== "no-store") {
          throw new Error("homepage is missing Cache-Control: no-store");
        }
      }
      const assets = [...homepage.matchAll(/(?:src|href)="(\/assets\/[^"?#]+\.(?:js|css))"/gu)].map(match => match[1]);
      if (!assets.some(path => path.endsWith(".js")) || !assets.some(path => path.endsWith(".css"))) {
        throw new Error("homepage must reference built JavaScript and CSS");
      }
      for (const path of assets) {
        const response = await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(5_000) });
        const expectedType = path.endsWith(".js") ? "javascript" : "text/css";
        if (!response.ok || !response.headers.get("content-type")?.includes(expectedType)) {
          throw new Error(`linked asset ${path} returned ${response.status} with ${response.headers.get("content-type")}`);
        }
        await response.arrayBuffer();
      }
    } catch (error) {
      failure = `built web delivery failed: ${error.message}`;
    }
  }
  await cleanup();
  if (failure !== undefined) {
    fail(failure);
  }
  console.log(`check:boot [2/2] built server on 127.0.0.1:${port}: ready, homepage works with identity and br/gzip, linked JS/CSS load.`);
}

await checkContentImport();
if (!contentOnly) {
  await checkServerBoot();
  console.log("check:boot PASSED — built content imports, the server is ready, and the web client is served.");
} else {
  console.log("check:boot PASSED (--content-only).");
}
process.exit(0);
