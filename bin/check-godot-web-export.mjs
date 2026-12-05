#!/usr/bin/env node
import { createHash } from "node:crypto";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const workspaceRoot = resolve(import.meta.dirname, "..");
const vendorRoot = resolve(workspaceRoot, "apps/web/vendor/godot/4.7.1");
const manifest = JSON.parse(await readFile(resolve(vendorRoot, "manifest.json"), "utf8"));
const allowanceBytes = 750 * 1024;

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validDigest(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
}

function validEncoding(value, suffix) {
  return isRecord(value) &&
    typeof value.file === "string" &&
    value.file.endsWith(suffix) &&
    /^[a-z0-9_.-]+$/u.test(value.file) &&
    Number.isSafeInteger(value.bytes) &&
    value.bytes >= 0 &&
    validDigest(value.sha256);
}

function validRaw(value) {
  return isRecord(value) &&
    Number.isSafeInteger(value.bytes) &&
    value.bytes >= 0 &&
    validDigest(value.sha256);
}

if (
  manifest.schemaVersion !== 2 ||
  manifest.engineVersion !== "4.7.1-stable" ||
  manifest.renderer !== "gl_compatibility" ||
  manifest.threads !== false ||
  manifest.bridgeVersion !== "plantboy-godot-bridge-v2" ||
  manifest.audioDriver !== "Dummy" ||
  !/^[0-9a-f]{40}$/u.test(manifest.sourceCommit) ||
  !/^[0-9a-f]{16}$/u.test(manifest.artifactRevision) ||
  !Array.isArray(manifest.files) ||
  !Array.isArray(manifest.omittedExportFiles) ||
  !isRecord(manifest.engineConfig) ||
  JSON.stringify(manifest.engineConfig.args) !== JSON.stringify(["--audio-driver", "Dummy"])
) {
  throw new Error("Committed Godot Web manifest is invalid or incompatible.");
}

const artifactDirectory = resolve(vendorRoot, manifest.artifactRevision);
const expected = new Set();
for (const record of manifest.files) {
  if (
    !isRecord(record) ||
    typeof record.file !== "string" ||
    !/^[a-z0-9_.-]+$/u.test(record.file) ||
    typeof record.contentType !== "string" ||
    typeof record.firstPlayable !== "boolean" ||
    typeof record.role !== "string" ||
    !validRaw(record.raw) ||
    !validEncoding(record.gzip, ".gz") ||
    !validEncoding(record.brotli, ".br") ||
    record.gzip.file !== `${record.file}.gz` ||
    record.brotli.file !== `${record.file}.br`
  ) {
    throw new Error("Committed Godot Web manifest contains an invalid file record.");
  }
  const rawBytes = await readFile(resolve(artifactDirectory, record.file));
  const gzipBytes = await readFile(resolve(artifactDirectory, record.gzip.file));
  const brotliBytes = await readFile(resolve(artifactDirectory, record.brotli.file));
  for (const [encoding, bytes, expectedRecord] of [
    ["raw", rawBytes, record.raw],
    ["gzip", gzipBytes, record.gzip],
    ["Brotli", brotliBytes, record.brotli]
  ]) {
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (bytes.byteLength !== expectedRecord.bytes || digest !== expectedRecord.sha256) {
      throw new Error(`Committed Godot Web ${encoding} artifact drifted: ${record.file}`);
    }
  }
  if (!gunzipSync(gzipBytes).equals(rawBytes) || !brotliDecompressSync(brotliBytes).equals(rawBytes)) {
    throw new Error(`Committed Godot Web compressed artifact does not decode to ${record.file}.`);
  }
  expected.add(record.file);
  expected.add(record.gzip.file);
  expected.add(record.brotli.file);
}

const artifactIdentity = {
  schemaVersion: 2,
  engineVersion: "4.7.1-stable",
  renderer: "gl_compatibility",
  threads: false,
  bridgeVersion: "plantboy-godot-bridge-v2",
  runtimeArgs: manifest.engineConfig.args,
  compression: {
    gzipLevel: 9,
    brotliMode: "generic",
    brotliQuality: 11
  },
  files: manifest.files
};
const calculatedRevision = createHash("sha256")
  .update(JSON.stringify(artifactIdentity))
  .digest("hex")
  .slice(0, 16);
if (calculatedRevision !== manifest.artifactRevision) {
  throw new Error("Committed Godot Web artifact revision does not match its immutable identity.");
}

function totals(records) {
  return {
    files: records.length,
    rawBytes: records.reduce((sum, record) => sum + record.raw.bytes, 0),
    gzipBytes: records.reduce((sum, record) => sum + record.gzip.bytes, 0),
    brotliBytes: records.reduce((sum, record) => sum + record.brotli.bytes, 0)
  };
}

const artifactTotals = totals(manifest.files);
const firstPlayableTotals = totals(manifest.files.filter((record) => record.firstPlayable));
const omittedTotals = totals(manifest.omittedExportFiles);
if (
  JSON.stringify(manifest.totals?.artifact) !== JSON.stringify(artifactTotals) ||
  JSON.stringify(manifest.totals?.firstPlayable) !== JSON.stringify(firstPlayableTotals) ||
  JSON.stringify(manifest.totals?.omittedExport) !== JSON.stringify(omittedTotals) ||
  manifest.allowance?.incrementalFirstPlayableBytes !== allowanceBytes ||
  manifest.allowance?.accountedBrotliBytes !== firstPlayableTotals.brotliBytes ||
  manifest.allowance?.minimumGapBytes !== Math.max(0, firstPlayableTotals.brotliBytes - allowanceBytes)
) {
  throw new Error("Committed Godot Web size accounting drifted.");
}

const actual = (await readdir(artifactDirectory)).filter((file) => file !== ".DS_Store");
const extras = actual.filter((file) => !expected.has(file));
if (actual.length !== expected.size || extras.length > 0) {
  throw new Error(`Committed Godot Web artifact set drifted: ${extras.join(", ")}`);
}

process.stdout.write(
  `Godot Web export ${manifest.artifactRevision} is hash-consistent (${firstPlayableTotals.brotliBytes} Brotli first-playable bytes).\n`
);
