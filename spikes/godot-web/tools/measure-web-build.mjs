#!/usr/bin/env node
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

const [buildArgument, outputArgument] = process.argv.slice(2);
if (buildArgument === undefined || outputArgument === undefined) {
  throw new Error("Usage: measure-web-build.mjs <build-directory> <output-json>");
}

const buildDirectory = resolve(buildArgument);
const outputPath = resolve(outputArgument);

function listFiles(directory) {
  const entries = readdirSync(directory, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return listFiles(path);
    if (entry.isFile()) return [path];
    return [];
  });
}

const entries = listFiles(buildDirectory)
  .filter((filePath) => !filePath.endsWith(".map") && !filePath.endsWith("/.gdignore"))
  .sort((left, right) => left.localeCompare(right))
  .map((filePath) => {
    const contents = readFileSync(filePath);
    return {
      file: relative(buildDirectory, filePath),
      bytes: statSync(filePath).size,
      gzipBytes: gzipSync(contents, { level: 9, mtime: 0 }).byteLength,
      brotliBytes: brotliCompressSync(contents, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 }
      }).byteLength,
      sha256: createHash("sha256").update(contents).digest("hex")
    };
  });

const sum = (key) => entries.reduce((total, entry) => total + entry[key], 0);
const report = {
  schemaVersion: 1,
  method: {
    uncompressed: "sum of non-source-map files emitted by Godot Web export",
    gzip: "gzip level 9 for each file independently (mtime=0)",
    brotli: "Brotli quality 11 for each file independently",
    caveat: "Transfer encoding is a server decision; these are reproducible payload accounting values, not an HTTP capture."
  },
  totals: {
    files: entries.length,
    bytes: sum("bytes"),
    gzipBytes: sum("gzipBytes"),
    brotliBytes: sum("brotliBytes")
  },
  files: entries
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
