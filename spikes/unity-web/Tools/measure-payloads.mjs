import { brotliCompressSync, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const proofRoot = join(projectRoot, "Assets", "StreamingAssets", "Proof");
const files = (await readdir(proofRoot)).filter((file) => file.endsWith(".glb")).sort();
const assets = [];

for (const file of files) {
  const bytes = await readFile(join(proofRoot, file));
  assets.push({
    file,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    uncompressedBytes: bytes.length,
    gzipBytes: gzipSync(bytes, { level: 9 }).length,
    brotliBytes: brotliCompressSync(bytes, { params: { 1: 11 } }).length
  });
}

const total = (key) => assets.reduce((sum, asset) => sum + asset[key], 0);
console.log(JSON.stringify({
  project: "Plantboy Unity Web spike",
  proofAssetCount: assets.length,
  assets,
  totals: {
    uncompressedBytes: total("uncompressedBytes"),
    gzipBytes: total("gzipBytes"),
    brotliBytes: total("brotliBytes")
  },
  note: "Unity WebGL build payload is not measured until a licensed editor with Web Build Support produces a build."
}, null, 2));
