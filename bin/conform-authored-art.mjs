#!/usr/bin/env node

/*
 * Conform externally-authored (e.g. AI-generated) pixel art into Plantboy's
 * exact frame format, writing overrides that art/tools/build_assets.js picks
 * up from art/src-authored/<category>/<frame>.png.
 *
 * Per input it:
 *   1. resolves the target frame by name against ASSET_MANIFEST.json
 *      (exact canvas size, category, anchor come from the manifest);
 *   2. removes an opaque background by flood-filling from the borders
 *      (skipped when the input already has transparency, or --keep-background);
 *   3. nearest-neighbor resamples to the exact target canvas;
 *   4. snaps every remaining pixel to the 48-color Plantboy palette with
 *      binary alpha;
 *   5. writes canonical RGBA PNG-32 and reports what it did.
 *
 * Usage:
 *   node bin/conform-authored-art.mjs <input.png> [more.png ...]
 *   node bin/conform-authored-art.mjs --as <frame_name> <input.png>
 *
 * Without --as, each input's basename (minus .png) must be the exact frame
 * name, e.g. char_p1_plant_se_01.png. After conforming, rebuild:
 *   node art/tools/build_assets.js && node bin/build-runtime-asset-manifest.mjs
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { decodePng, encodePng } = require("../art/tools/png_codec.js");

const root = resolve(import.meta.dirname, "..");

function usage(message) {
  if (message) console.error(`error: ${message}\n`);
  console.error("usage: node bin/conform-authored-art.mjs [--as <frame_name>] [--out <dir>] [--keep-background] <input.png> [more.png ...]");
  process.exit(2);
}

const args = process.argv.slice(2);
const inputs = [];
let asName = null;
let outDir = join(root, "art", "src-authored");
let keepBackground = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--as") asName = args[++i] ?? usage("--as needs a frame name");
  else if (args[i] === "--out") outDir = resolve(args[++i] ?? usage("--out needs a directory"));
  else if (args[i] === "--keep-background") keepBackground = true;
  else if (args[i] === "--help" || args[i] === "-h") usage();
  else if (args[i].startsWith("--")) usage(`unknown option ${args[i]}`);
  else inputs.push(args[i]);
}
if (inputs.length === 0) usage("no input images given");
if (asName !== null && inputs.length !== 1) usage("--as only works with exactly one input");

const manifest = JSON.parse(await readFile(resolve(root, "ASSET_MANIFEST.json"), "utf8"));
const frameAssets = Object.fromEntries(
  Object.entries(manifest.assets).filter(([, value]) => value.path?.startsWith("art/src/") && Array.isArray(value.dimensions))
);
const palette = (await readFile(resolve(root, "art/palette/plantboy48.hex"), "utf8"))
  .split(/\r?\n/u)
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const [hex, name] = line.split(/\s+/u);
    return { name, r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) };
  });

function suggest(name) {
  const names = Object.keys(frameAssets);
  const parts = name.toLowerCase().split(/[_.]/u).filter(Boolean);
  const scored = names
    .map((candidate) => [candidate, parts.filter((p) => candidate.includes(p)).length])
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([candidate]) => candidate);
  return scored.length ? `Closest frame names: ${scored.join(", ")}` : "Run `node -e \"console.log(Object.keys(require('./ASSET_MANIFEST.json').assets).join('\\n'))\"` to list frames.";
}

function removeBackground(img, label, report) {
  const { w, h, data } = img;
  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) { hasAlpha = true; break; }
  if (hasAlpha) {
    let thresholded = 0;
    for (let i = 3; i < data.length; i += 4) {
      const a = data[i] < 128 ? 0 : 255;
      if (a !== data[i]) thresholded++;
      data[i] = a;
    }
    if (thresholded) report.push(`binarized alpha on ${thresholded} pixels (threshold 128)`);
    return;
  }
  if (keepBackground) { report.push("input is fully opaque and --keep-background is set; leaving background"); return; }
  // Fully-opaque input (typical AI export): pick the dominant border color and
  // flood-fill matching pixels connected to the border to transparent.
  const counts = new Map();
  const key = (i) => `${data[i]},${data[i + 1]},${data[i + 2]}`;
  const border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  for (const p of border) counts.set(key(p * 4), (counts.get(key(p * 4)) ?? 0) + 1);
  const [bgKey] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const [br, bg2, bb] = bgKey.split(",").map(Number);
  const TOL = 3 * 32 * 32; // squared-distance tolerance for gradient-ish backgrounds
  const matches = (i) => {
    const dr = data[i] - br, dg = data[i + 1] - bg2, db = data[i + 2] - bb;
    return dr * dr + dg * dg + db * db <= TOL;
  };
  const visited = new Uint8Array(w * h);
  const stack = border.filter((p) => matches(p * 4));
  let removed = 0;
  while (stack.length) {
    const p = stack.pop();
    if (visited[p]) continue;
    visited[p] = 1;
    if (!matches(p * 4)) continue;
    data[p * 4 + 3] = 0;
    removed++;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  report.push(`removed opaque background rgb(${bgKey}) from border flood fill: ${removed} px (${((100 * removed) / (w * h)).toFixed(1)}%)`);
  if (removed === 0) report.push("warning: no background pixels matched; if the subject should have transparent surroundings, clean the source or re-export with alpha");
}

function resizeNearest(img, tw, th) {
  const out = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(img.h - 1, Math.floor(((y + 0.5) * img.h) / th));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(img.w - 1, Math.floor(((x + 0.5) * img.w) / tw));
      out.set(img.data.subarray((sy * img.w + sx) * 4, (sy * img.w + sx) * 4 + 4), (y * tw + x) * 4);
    }
  }
  return { w: tw, h: th, data: out };
}

function quantize(img, report) {
  const cache = new Map();
  let exact = 0, snapped = 0, opaque = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 0) continue;
    opaque++;
    const k = `${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`;
    let best = cache.get(k);
    if (!best) {
      let bd = Infinity;
      for (const p of palette) {
        const dr = img.data[i] - p.r, dg = img.data[i + 1] - p.g, db = img.data[i + 2] - p.b;
        const d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; best = p; }
      }
      cache.set(k, best);
    }
    if (img.data[i] === best.r && img.data[i + 1] === best.g && img.data[i + 2] === best.b) exact++;
    else snapped++;
    img.data[i] = best.r; img.data[i + 1] = best.g; img.data[i + 2] = best.b; img.data[i + 3] = 255;
  }
  report.push(`palette: ${opaque} opaque px — ${exact} already Plantboy-48, ${snapped} snapped to nearest`);
  if (opaque === 0) throw new Error("every pixel ended up transparent — the background removal ate the whole image; retry with --keep-background and clean the source manually");
}

let failures = 0;
for (const input of inputs) {
  const name = asName ?? basename(input).replace(/\.png$/iu, "");
  const report = [];
  try {
    const asset = frameAssets[name];
    if (!asset) throw new Error(`"${name}" is not a known frame name. ${suggest(name)}`);
    const [tw, th] = asset.dimensions;
    const img = decodePng(await readFile(input), input);
    report.push(`input ${img.w}x${img.h} -> frame ${name} (${asset.category}, ${tw}x${th}, anchor ${asset.anchor.join(",")})`);
    const inputAspect = img.w / img.h, targetAspect = tw / th;
    if (Math.abs(inputAspect - targetAspect) / targetAspect > 0.02) {
      report.push(`warning: input aspect ${inputAspect.toFixed(2)} != target ${targetAspect.toFixed(2)}; the image will be stretched — crop the source to ${tw}:${th} for best results`);
    }
    removeBackground(img, input, report);
    const resized = img.w === tw && img.h === th ? img : resizeNearest(img, tw, th);
    if (resized !== img) report.push(`nearest-neighbor resampled to ${tw}x${th}`);
    quantize(resized, report);
    const dir = join(outDir, asset.category);
    await mkdir(dir, { recursive: true });
    const outFile = join(dir, `${name}.png`);
    await writeFile(outFile, encodePng(tw, th, resized.data));
    console.log(`OK ${name}\n  ${report.join("\n  ")}\n  wrote ${outFile}`);
  } catch (error) {
    failures++;
    console.error(`FAIL ${input}${report.length ? `\n  ${report.join("\n  ")}` : ""}\n  ${error.message}`);
  }
}
if (failures) {
  console.error(`\n${failures} input(s) failed to conform.`);
  process.exit(1);
}
console.log("\nNext: node art/tools/build_assets.js && node bin/build-runtime-asset-manifest.mjs");
