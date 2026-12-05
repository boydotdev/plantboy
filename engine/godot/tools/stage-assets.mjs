#!/usr/bin/env node
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = resolve(projectDirectory, "../..");
const assetDirectory = resolve(projectDirectory, "assets");
const manifestPath = resolve(assetDirectory, "ASSET_MANIFEST.json");

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.assets)) {
  throw new Error("Godot asset staging requires ASSET_MANIFEST schemaVersion 1.");
}

await mkdir(assetDirectory, { recursive: true });
const expectedFiles = new Set();
for (const asset of manifest.assets) {
  if (
    typeof asset?.assetId !== "string" ||
    typeof asset?.sourcePath !== "string" ||
    typeof asset?.file !== "string" ||
    typeof asset?.sha256 !== "string" ||
    !/^[a-z0-9_]+$/u.test(asset.assetId) ||
    !/^[a-z0-9_]+_lod[0-9]+\.glb$/u.test(asset.file) ||
    !/^[0-9a-f]{64}$/u.test(asset.sha256)
  ) {
    throw new Error("Godot asset staging found an invalid manifest record.");
  }
  if (expectedFiles.has(asset.file)) {
    throw new Error(`Godot asset staging found duplicate output ${asset.file}.`);
  }
  expectedFiles.add(asset.file);
  const source = resolve(workspaceRoot, asset.sourcePath);
  const destination = resolve(assetDirectory, asset.file);
  const sourceBytes = await readFile(source);
  if (sha256(sourceBytes) !== asset.sha256) {
    throw new Error(`Godot source asset hash mismatch for ${asset.assetId}.`);
  }
  let destinationMatches = false;
  try {
    destinationMatches = sha256(await readFile(destination)) === asset.sha256;
  } catch {
    destinationMatches = false;
  }
  if (!destinationMatches) {
    await copyFile(source, destination);
  }
}

const unexpected = (await readdir(assetDirectory))
  .filter((file) => file.endsWith(".glb") && !expectedFiles.has(file));
if (unexpected.length > 0) {
  throw new Error(`Godot asset staging found unexpected GLBs: ${unexpected.join(", ")}`);
}

process.stdout.write(`Staged ${expectedFiles.size} canonical Godot assets.\n`);
