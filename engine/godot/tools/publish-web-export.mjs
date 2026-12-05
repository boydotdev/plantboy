#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const buildDirectoryArgument = process.argv[2];
if (buildDirectoryArgument === undefined) {
  throw new Error("Usage: publish-web-export.mjs <Godot export directory>");
}

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = resolve(projectDirectory, "../..");
const buildDirectory = resolve(buildDirectoryArgument);
const vendorRoot = resolve(workspaceRoot, "apps/web/vendor/godot/4.7.1");
const toolchain = JSON.parse(await readFile(resolve(projectDirectory, "toolchain/godot-4.7.1.json"), "utf8"));
const incrementalFirstPlayableAllowanceBytes = 750 * 1024;

const deliveredFiles = new Map([
  ["godot-license.txt", {
    contentType: "text/plain; charset=utf-8",
    firstPlayable: false,
    role: "license"
  }],
  ["plantboy.js", {
    contentType: "text/javascript; charset=utf-8",
    firstPlayable: true,
    role: "loader"
  }],
  ["plantboy.pck", {
    contentType: "application/octet-stream",
    firstPlayable: true,
    role: "main-pack"
  }],
  ["plantboy.wasm", {
    contentType: "application/wasm",
    firstPlayable: true,
    role: "engine"
  }]
]);

const omittedExportFiles = new Map([
  ["plantboy.audio.position.worklet.js", "TypeScript owns audio; the renderer starts with Godot's supported Dummy audio driver."],
  ["plantboy.audio.worklet.js", "TypeScript owns audio; the renderer starts with Godot's supported Dummy audio driver."],
  ["plantboy.html", "The production React shell owns the page and extracts only the generated engine configuration."],
  ["plantboy.png", "The production React shell owns loading and brand presentation; the standalone boot splash is unused."]
]);

await copyFile(resolve(projectDirectory, "GODOT_LICENSE.txt"), resolve(buildDirectory, "godot-license.txt"));
const emittedNames = (await readdir(buildDirectory)).filter((file) => file !== ".gdignore").sort();

for (const required of deliveredFiles.keys()) {
  if (!emittedNames.includes(required)) {
    throw new Error(`Godot export did not emit ${required}.`);
  }
}
for (const file of emittedNames) {
  if (!deliveredFiles.has(file) && !omittedExportFiles.has(file)) {
    throw new Error(`Godot export emitted an unexpected file: ${file}`);
  }
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function compress(bytes) {
  return {
    gzip: gzipSync(bytes, { level: 9, mtime: 0 }),
    brotli: brotliCompressSync(bytes, {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_GENERIC,
        [constants.BROTLI_PARAM_QUALITY]: 11
      }
    })
  };
}

function sizeRecord(file, bytes, compressed) {
  return {
    file,
    raw: {
      bytes: bytes.byteLength,
      sha256: sha256(bytes)
    },
    gzip: {
      file: `${file}.gz`,
      bytes: compressed.gzip.byteLength,
      sha256: sha256(compressed.gzip)
    },
    brotli: {
      file: `${file}.br`,
      bytes: compressed.brotli.byteLength,
      sha256: sha256(compressed.brotli)
    }
  };
}

const compressedFiles = new Map();
const fileRecords = [];
for (const [file, metadata] of [...deliveredFiles.entries()].sort(([left], [right]) => left.localeCompare(right))) {
  const bytes = await readFile(resolve(buildDirectory, file));
  const compressed = compress(bytes);
  compressedFiles.set(file, compressed);
  fileRecords.push({
    ...sizeRecord(file, bytes, compressed),
    contentType: metadata.contentType,
    firstPlayable: metadata.firstPlayable,
    role: metadata.role
  });
}

const omittedRecords = [];
for (const file of emittedNames.filter((name) => omittedExportFiles.has(name))) {
  const bytes = await readFile(resolve(buildDirectory, file));
  omittedRecords.push({
    ...sizeRecord(file, bytes, compress(bytes)),
    reason: omittedExportFiles.get(file)
  });
}

const html = await readFile(resolve(buildDirectory, "plantboy.html"), "utf8");
const configMatch = /const GODOT_CONFIG = (\{.*\});/u.exec(html);
if (configMatch?.[1] === undefined) {
  throw new Error("Godot export HTML did not expose its generated engine configuration.");
}
const generatedEngineConfig = JSON.parse(configMatch[1]);
const engineConfig = {
  ...generatedEngineConfig,
  args: ["--audio-driver", "Dummy"]
};

const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: workspaceRoot,
  encoding: "utf8"
}).trim();
if (!/^[0-9a-f]{40}$/u.test(sourceCommit)) {
  throw new Error("Godot export requires a committed source revision.");
}

const artifactIdentity = {
  schemaVersion: 2,
  engineVersion: "4.7.1-stable",
  renderer: "gl_compatibility",
  threads: false,
  bridgeVersion: "plantboy-godot-bridge-v2",
  runtimeArgs: engineConfig.args,
  compression: {
    gzipLevel: 9,
    brotliMode: "generic",
    brotliQuality: 11
  },
  files: fileRecords
};
const artifactRevision = createHash("sha256")
  .update(JSON.stringify(artifactIdentity))
  .digest("hex")
  .slice(0, 16);
const artifactDirectory = resolve(vendorRoot, artifactRevision);
await mkdir(artifactDirectory, { recursive: true });
for (const record of fileRecords) {
  await copyFile(resolve(buildDirectory, record.file), resolve(artifactDirectory, record.file));
  const compressed = compressedFiles.get(record.file);
  if (compressed === undefined) {
    throw new Error(`Missing compressed output for ${record.file}.`);
  }
  await writeFile(resolve(artifactDirectory, record.gzip.file), compressed.gzip);
  await writeFile(resolve(artifactDirectory, record.brotli.file), compressed.brotli);
}

function totals(records) {
  return {
    files: records.length,
    rawBytes: records.reduce((sum, record) => sum + record.raw.bytes, 0),
    gzipBytes: records.reduce((sum, record) => sum + record.gzip.bytes, 0),
    brotliBytes: records.reduce((sum, record) => sum + record.brotli.bytes, 0)
  };
}

const artifactTotals = totals(fileRecords);
const firstPlayableTotals = totals(fileRecords.filter((record) => record.firstPlayable));
const omittedTotals = totals(omittedRecords);
const manifest = {
  schemaVersion: 2,
  engine: "Godot",
  engineVersion: "4.7.1-stable",
  renderer: "gl_compatibility",
  webgl: 2,
  threads: false,
  bridgeVersion: "plantboy-godot-bridge-v2",
  sourceCommit,
  artifactRevision,
  basePath: `/engine/godot/4.7.1/${artifactRevision}`,
  loader: "plantboy.js",
  executable: "plantboy",
  mainPack: "plantboy.pck",
  audioDriver: "Dummy",
  engineConfig,
  toolchain: {
    editorSha512: toolchain.editor.sha512,
    exportTemplatesSha512: toolchain.exportTemplates.sha512
  },
  compression: {
    gzip: "Node zlib level 9, mtime 0, one stream per file",
    brotli: "Node zlib Brotli generic mode, quality 11, one stream per file",
    caveat: "Deterministic compressor accounting and committed sidecar bytes; not an HTTP transfer or startup timing capture."
  },
  allowance: {
    source: "ENGINE_MIGRATION_SCOPE.md",
    incrementalFirstPlayableBytes: incrementalFirstPlayableAllowanceBytes,
    accountedBrotliBytes: firstPlayableTotals.brotliBytes,
    minimumGapBytes: Math.max(0, firstPlayableTotals.brotliBytes - incrementalFirstPlayableAllowanceBytes),
    scope: "Godot startup artifacts only; the route adapter chunk, manifest response, and HTTP metadata make the complete candidate increment larger."
  },
  totals: {
    artifact: artifactTotals,
    firstPlayable: firstPlayableTotals,
    omittedExport: omittedTotals
  },
  files: fileRecords,
  omittedExportFiles: omittedRecords
};
await mkdir(vendorRoot, { recursive: true });
await writeFile(resolve(vendorRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
process.stdout.write(
  `Published ${basename(artifactDirectory)} (${firstPlayableTotals.rawBytes} raw / ${firstPlayableTotals.gzipBytes} gzip / ${firstPlayableTotals.brotliBytes} Brotli first-playable bytes).\n`
);
