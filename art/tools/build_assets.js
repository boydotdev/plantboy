#!/usr/bin/env node

/*
 * Plantboy asset forge
 *
 * This is intentionally dependency-free. The imagegen look-lock is the visual
 * reference; this forge turns that reference into deterministic native pixel
 * assets so every frame has exact dimensions, anchors, palette membership, and
 * stable atlas coordinates. It is a source tool, not gameplay code.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { decodePng } = require('./png_codec');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'art', 'src');
const AUTHORED = path.join(ROOT, 'art', 'src-authored');
const ATLAS = path.join(ROOT, 'art', 'atlas');
const CONTACT = path.join(ROOT, 'art', 'contact-sheets');
const PALETTE = path.join(ROOT, 'art', 'palette');
const PUBLIC = path.join(ROOT, 'public', 'assets');
const VERSION = '1.0.0';

for (const dir of [SRC, ATLAS, CONTACT, PALETTE, PUBLIC, path.join(PUBLIC, 'atlases'), path.join(PUBLIC, 'sprites')]) {
  fs.mkdirSync(dir, { recursive: true });
}

const paletteEntries = [
  ['leaf_0', '#1e4a2e'], ['leaf_1', '#2e7d46'], ['leaf_2', '#4caf6a'], ['leaf_3', '#7ed491'], ['leaf_4', '#b8f0c2'],
  ['soil_0', '#3d2b23'], ['soil_1', '#5d4033'], ['soil_2', '#8a614a'], ['soil_3', '#b98a63'], ['soil_4', '#e6c79c'],
  ['petal_0', '#7a2440'], ['petal_1', '#b23a5e'], ['petal_2', '#e85d7a'], ['petal_3', '#ff96a8'], ['petal_4', '#ffd0d8'],
  ['sun_0', '#8a4d1c'], ['sun_1', '#c97a24'], ['sun_2', '#f2a933'], ['sun_3', '#ffd166'], ['sun_4', '#fff0b8'],
  ['water_0', '#1c3a5e'], ['water_1', '#2a6496'], ['water_2', '#3fa7d6'], ['water_3', '#7fd3f0'], ['water_4', '#d4f1fa'],
  ['rot_0', '#241430'], ['rot_1', '#3a2440'], ['rot_2', '#5e3a6e'], ['rot_3', '#8f5da8'], ['rot_4', '#c9a0dd'],
  ['frost_0', '#2e3440'], ['frost_1', '#4c566a'], ['frost_2', '#7b88a1'], ['frost_3', '#aeb9cc'], ['frost_4', '#e5e9f0'],
  ['cream_0', '#4a3b30'], ['cream_1', '#7d6752'], ['cream_2', '#b09b7e'], ['cream_3', '#ddcbaa'], ['cream_4', '#fff6e0'],
  ['amber', '#ffb428'], ['bloom_pink', '#ff7bac'], ['alert_red', '#e64545'], ['heal_mint', '#7dffc4'],
  ['glow_cyan', '#59ffe6'], ['night_indigo', '#151233'], ['pure_white', '#ffffff'], ['outline_plum', '#2b1b33'],
];
const COLORS = Object.fromEntries(paletteEntries);
const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const C = (name, alpha = 255) => [...rgb(COLORS[name]), alpha];

// Minimal PNG writer: RGBA, 8-bit channels, filter 0. Every pixel is an exact
// Plantboy palette color (or a palette color with an intentional alpha).
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const tb = Buffer.from(type);
  const body = Buffer.concat([tb, data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}
function writePng(file, canvas) {
  const rows = [];
  for (let y = 0; y < canvas.h; y++) {
    const row = Buffer.alloc(1 + canvas.w * 4);
    row[0] = 0;
    Buffer.from(canvas.data.buffer, canvas.data.byteOffset + y * canvas.w * 4, canvas.w * 4).copy(row, 1);
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(canvas.w, 0);
  ihdr.writeUInt32BE(canvas.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
}

class Canvas {
  constructor(w, h, fill = [0, 0, 0, 0]) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
    if (fill[3]) {
      for (let i = 0; i < w * h; i++) this.data.set(fill, i * 4);
    }
  }
  set(x, y, col) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const a = col[3] ?? 255;
    if (a === 255) {
      this.data[i] = col[0]; this.data[i + 1] = col[1]; this.data[i + 2] = col[2]; this.data[i + 3] = 255;
      return;
    }
    if (a === 0) return;
    const da = this.data[i + 3];
    const oa = a + Math.round(da * (255 - a) / 255);
    if (!oa) return;
    this.data[i] = Math.round((col[0] * a + this.data[i] * da * (255 - a) / 255) / oa);
    this.data[i + 1] = Math.round((col[1] * a + this.data[i + 1] * da * (255 - a) / 255) / oa);
    this.data[i + 2] = Math.round((col[2] * a + this.data[i + 2] * da * (255 - a) / 255) / oa);
    this.data[i + 3] = oa;
  }
  rect(x, y, w, h, col) {
    for (let yy = Math.floor(y); yy < y + h; yy++) for (let xx = Math.floor(x); xx < x + w; xx++) this.set(xx, yy, col);
  }
  line(x0, y0, x1, y1, col, width = 1) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    while (true) {
      for (let oy = -Math.floor(width / 2); oy <= Math.floor(width / 2); oy++) for (let ox = -Math.floor(width / 2); ox <= Math.floor(width / 2); ox++) this.set(x0 + ox, y0 + oy, col);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  poly(points, col) {
    if (points.length < 3) return;
    let minY = this.h, maxY = 0;
    for (const [, y] of points) { minY = Math.min(minY, Math.floor(y)); maxY = Math.max(maxY, Math.ceil(y)); }
    for (let y = minY; y <= maxY; y++) {
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i]); x <= Math.floor(xs[i + 1]); x++) this.set(x, y, col);
    }
  }
  outline(points, col = C('outline_plum'), width = 1) {
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      this.line(a[0], a[1], b[0], b[1], col, width);
    }
  }
  ellipse(cx, cy, rx, ry, col) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / Math.max(0.1, rx), dy = (y - cy) / Math.max(0.1, ry);
        if (dx * dx + dy * dy <= 1) this.set(x, y, col);
      }
    }
  }
  circle(cx, cy, r, col) { this.ellipse(cx, cy, r, r, col); }
  blit(other, dx, dy, scale = 1) {
    for (let y = 0; y < other.h; y++) for (let x = 0; x < other.w; x++) {
      const i = (y * other.w + x) * 4;
      const col = [other.data[i], other.data[i + 1], other.data[i + 2], other.data[i + 3]];
      if (!col[3]) continue;
      if (scale === 1) this.set(dx + x, dy + y, col);
      else for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) this.set(dx + x * scale + sx, dy + y * scale + sy, col);
    }
  }
}

function pts(c, points, col, outline = true) { c.poly(points, col); if (outline) c.outline(points, C('outline_plum')); }
function scaledPoints(points, s, ox, oy) { return points.map(([x, y]) => [ox + (x - ox) * s, oy + (y - oy) * s]); }
function spts(c, points, s, ox, oy, col) { pts(c, scaledPoints(points, s, ox, oy), col); }
function dotEyes(c, x, y, spread = 3, mood = 'happy') {
  c.rect(x - spread, y, 2, 2, C('outline_plum'));
  c.rect(x + spread - 1, y, 2, 2, C('outline_plum'));
  if (mood === 'sad') { c.set(x - spread, y - 1, C('outline_plum')); c.set(x + spread, y - 1, C('outline_plum')); }
  if (mood === 'sleep') { c.line(x - spread, y + 1, x - spread + 1, y, C('outline_plum')); c.line(x + spread - 1, y, x + spread, y + 1, C('outline_plum')); }
}
function face(c, x, y, mood = 'happy', spread = 3) {
  dotEyes(c, x, y, spread, mood);
  if (mood === 'happy') c.line(x - 1, y + 4, x + 1, y + 4, C('outline_plum'));
  if (mood === 'sad') c.line(x - 1, y + 4, x + 1, y + 3, C('outline_plum'));
}
function sparkle(c, x, y, col = C('sun_4')) {
  c.set(x, y, col); c.line(x - 1, y, x + 1, y, col); c.line(x, y - 1, x, y + 1, col);
}
function iso(c, biome, variant = 0, highlight = false) {
  const base = { meadow: 'leaf_2', marsh: 'water_1', sunscorch: 'sun_2', shadegrove: 'leaf_0', frostfield: 'frost_3', ashland: 'soil_0' }[biome] || 'leaf_2';
  const light = { meadow: 'leaf_3', marsh: 'water_2', sunscorch: 'sun_3', shadegrove: 'rot_2', frostfield: 'frost_4', ashland: 'soil_1' }[biome] || 'leaf_3';
  const dark = { meadow: 'leaf_1', marsh: 'water_0', sunscorch: 'sun_1', shadegrove: 'rot_1', frostfield: 'frost_2', ashland: 'soil_0' }[biome] || 'leaf_1';
  const p = [[16, 16], [32, 24], [16, 32], [0, 24]];
  c.poly(p, C(base));
  // Far edges stay unoutlined so adjacent diamonds butt seamlessly.
  c.line(0, 24, 16, 32, C(dark)); c.line(16, 32, 32, 24, C(dark));
  c.line(16, 16, 32, 24, C(light, 170));
  if (variant % 4 === 0) { c.set(7 + (variant % 3) * 4, 23, C(light)); c.set(24 - (variant % 2) * 4, 26, C(dark)); }
  if (variant % 4 === 1) { c.line(8, 24, 12, 22, C(light)); c.line(21, 28, 26, 25, C(light)); }
  if (variant % 4 === 2) { c.set(16, 24, C(light)); c.set(15, 25, C(dark)); c.set(17, 24, C(dark)); }
  if (variant % 4 === 3) { c.set(5, 25, C(dark)); c.set(27, 24, C(light)); c.set(20, 20, C(light)); }
  if (highlight) { c.line(16, 16, 32, 24, C('pure_white')); c.line(32, 24, 16, 32, C('pure_white')); c.line(16, 32, 0, 24, C('pure_white')); c.line(0, 24, 16, 16, C('pure_white')); }
}
function groundSprite(biome, variant) { const c = new Canvas(32, 32); iso(c, biome, variant); return c; }
function blobShadow(w = 24, h = 12) { const c = new Canvas(w, h); c.ellipse(w / 2, h / 2, w / 2 - 2, h / 2 - 2, C('outline_plum', 102)); return c; }

const frames = [];
const groups = new Map();
const animations = {};

// Authored-art override branch: when art/src-authored/<category>/<frame>.png
// exists, that externally-authored image replaces the procedural draw before
// packing. Files must already be conformed (exact canvas size, Plantboy-48
// palette, binary alpha) — run bin/conform-authored-art.mjs to produce them.
const PALETTE_RGB = new Set(paletteEntries.map(([, hex]) => rgb(hex).join(',')));
function loadAuthoredCanvas(file, w, h, name) {
  const decoded = decodePng(fs.readFileSync(file), file);
  if (decoded.w !== w || decoded.h !== h) {
    throw new Error(`Authored override ${file} is ${decoded.w}x${decoded.h} but frame ${name} requires exactly ${w}x${h}. Run: node bin/conform-authored-art.mjs <source.png> to conform it.`);
  }
  const c = new Canvas(w, h);
  for (let i = 0; i < w * h; i++) {
    const a = decoded.data[i * 4 + 3];
    if (a === 0) continue;
    if (a !== 255) {
      throw new Error(`Authored override ${file} has partial alpha ${a} at pixel ${i % w},${Math.floor(i / w)}; frames need binary transparency. Run bin/conform-authored-art.mjs to conform it.`);
    }
    const key = `${decoded.data[i * 4]},${decoded.data[i * 4 + 1]},${decoded.data[i * 4 + 2]}`;
    if (!PALETTE_RGB.has(key)) {
      throw new Error(`Authored override ${file} uses non-palette color rgb(${key}) at pixel ${i % w},${Math.floor(i / w)}. Run bin/conform-authored-art.mjs to quantize it to Plantboy 48.`);
    }
    c.data.set([decoded.data[i * 4], decoded.data[i * 4 + 1], decoded.data[i * 4 + 2], 255], i * 4);
  }
  return c;
}
let authoredCount = 0;
function register(frame) {
  const authoredFile = path.join(AUTHORED, frame.category, `${frame.name}.png`);
  if (fs.existsSync(authoredFile)) {
    frame.canvas = loadAuthoredCanvas(authoredFile, frame.canvas.w, frame.canvas.h, frame.name);
    frame.authored = true;
    authoredCount += 1;
  }
  frames.push(frame);
  if (!groups.has(frame.atlas)) groups.set(frame.atlas, []);
  groups.get(frame.atlas).push(frame);
  const outDir = path.join(SRC, frame.category);
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${frame.name}.png`);
  writePng(outFile, frame.canvas);
  frame.path = `art/src/${frame.category}/${frame.name}.png`;
  return frame;
}
function addFrame(name, category, atlas, canvas, opts = {}) {
  return register({
    name, category, atlas, canvas,
    w: canvas.w, h: canvas.h,
    anchorX: opts.anchorX ?? Math.floor(canvas.w / 2), anchorY: opts.anchorY ?? (canvas.h - 1),
    collision: opts.collision || null, footprint: opts.footprint || null,
    tags: opts.tags || [],
    timingMs: opts.timingMs || null,
    direction: opts.direction || null,
  });
}
function addAnimation(name, atlas, list, fps, direction = null, opts = {}) {
  animations[name] = { atlas, frames: list, fps, frameDurationMs: Math.round(1000 / fps), direction, loop: opts.loop !== false, collision: opts.collision || null, footprint: opts.footprint || null };
}
function frameNameList(prefix, count) { return Array.from({ length: count }, (_, i) => `${prefix}_${String(i + 1).padStart(2, '0')}`); }

function drawCharacter(anim, facing, f) {
  const c = new Canvas(32, 48);
  // Every animation gets a per-frame bob so no action reads as a freeze-frame.
  const bobTable = {
    idle: [0, 1, 0, -1],
    walk: [1, 0, -1, 0, 1, 0],
    'carry-walk': [1, 0, -1, 0, 1, 0],
    celebrate: [-1, 0, -2, 0],
    'garden-death': [0, 1, 2, 3],
    water: [0, 1, 1, 0],
    plant: [0, 1, 1, 0],
    harvest: [0, 1, 1, 0],
    'tend/uproot': [0, 1, 1, 0],
    nap: [0, 1],
    ouch: [0, 2],
  };
  const bob = (bobTable[anim] || [0])[f] ?? 0;
  const dir = facing === 'se' ? 1 : -1;
  const cx = 16;
  const skin = C('cream_4'), skinShade = C('cream_2'), outfit = C('petal_2'), outfitLight = C('petal_3'), pants = C('leaf_1'), pantsDark = C('leaf_0'), copper = C('sun_2'), copperDark = C('sun_0');
  const hat = [[4, 17 + bob], [28, 17 + bob], [25, 23 + bob], [7, 23 + bob]];
  const crown = [[9, 14 + bob], [13, 10 + bob], [19, 10 + bob], [23, 14 + bob], [21, 19 + bob], [11, 19 + bob]];
  pts(c, crown, C('soil_3')); c.line(12, 14 + bob, 20, 14 + bob, C('soil_1')); c.poly(hat, C('soil_3')); c.outline(hat);
  // Hat leaf: twitches sideways on idle f3 (ART_DIRECTION §3) so idle f1 and f3
  // stay distinct even though both sit at bob 0.
  const leafTwitch = anim === 'idle' && f === 2 ? 1 : 0;
  c.line(8, 20 + bob, 23, 20 + bob, C('soil_1')); c.set(15 + leafTwitch, 11 + bob, C('leaf_2')); c.set(16 + leafTwitch, 10 + bob, C('leaf_3')); c.set(17 + leafTwitch, 11 + bob, C('leaf_1'));
  c.poly([[9, 22 + bob], [23, 22 + bob], [24, 34 + bob], [8, 34 + bob]], skin); c.outline([[9, 22 + bob], [23, 22 + bob], [24, 34 + bob], [8, 34 + bob]]);
  c.rect(10, 30 + bob, 13, 8, outfit); c.rect(11, 30 + bob, 11, 2, outfitLight); c.line(16, 31 + bob, 16, 37 + bob, C('petal_1'));
  const eyeX = facing === 'se' ? 19 : 13; c.set(eyeX, 27 + bob, C('outline_plum')); c.set(eyeX - dir, 27 + bob, C('outline_plum'));
  c.line(15, 30 + bob, 17, 30 + bob, C('petal_1'));
  let leftLeg = 10, rightLeg = 18;
  if (anim === 'walk' || anim === 'carry-walk') { leftLeg += [1, 0, -1, -1, 0, 1][f]; rightLeg += [-1, 0, 1, 1, 0, -1][f]; }
  if (anim === 'plant' || anim === 'tend/uproot') { c.rect(10, 36 + bob, 12, 5, pants); c.rect(8, 41 + bob, 7, 4, pantsDark); c.rect(18, 41 + bob, 7, 4, pantsDark); }
  else if (anim === 'nap') { c.rect(9, 38 + bob, 15, 5, pants); c.rect(7, 42 + bob, 18, 3, pantsDark); }
  else { c.rect(leftLeg, 36 + bob, 5, 9, pants); c.rect(rightLeg, 36 + bob, 5, 9, pantsDark); c.rect(leftLeg - 1, 44 + bob, 7, 3, C('soil_1')); c.rect(rightLeg - 1, 44 + bob, 7, 3, C('soil_1')); }
  const canX = facing === 'se' ? 22 : 4;
  // Water pours with a real can rotation: the can rises then tips 0-2 px while
  // the spout dips toward the soil, with spill droplets on the tipped frames.
  const tilt = anim === 'water' ? [0, 1, 2, 1][f] : 0;
  let canY = 30 + bob;
  if (anim === 'water') canY = 26 + bob + tilt;
  if (anim === 'celebrate') canY = 24 + bob;
  if (anim === 'carry-walk') { c.rect(11, 25 + bob, 10, 3, copperDark); c.ellipse(16, 22 + bob, 6, 5, C('sun_3')); c.outline([[10, 22 + bob], [22, 22 + bob], [20, 27 + bob], [12, 27 + bob]]); c.set(16, 21 + bob, C('cream_4')); }
  else {
    c.ellipse(canX, canY, 5, 4, copper); c.outline([[canX - 5, canY - 3], [canX + 4, canY - 3], [canX + 5, canY + 3], [canX - 4, canY + 4]]);
    c.line(canX + dir * 4, canY - 2, canX + dir * 8, canY - 7 + tilt * 2, copperDark, 2);
    c.line(canX - dir * 4, canY - 2, canX - dir * 7, canY - 7 - tilt, C('sun_1'), 1);
    if (tilt >= 1) {
      c.set(canX + dir * 3, canY + 3 + tilt, C('water_3'));
      c.set(canX + dir * 2, canY + 6 + tilt, C('water_4'));
      if (tilt === 2) { c.set(canX + dir * 4, canY + 5, C('water_3')); c.set(canX + dir * 1, canY + 9, C('water_2')); }
    }
  }
  if (anim === 'plant') {
    // Kneel-and-pat: the mound stays planted at ground level while the hand
    // pats down onto it and the seedling perks up on the later frames.
    const pat = [0, 2, 3, 1][f];
    c.rect(23, 38, 7, 3, C('soil_2'));
    c.poly([[26, 36], [30, 34], [29, 37]], C('leaf_2')); c.set(27, 35, C('leaf_4'));
    if (f >= 2) { c.set(28, 33, C('leaf_3')); c.set(26, 34, C('leaf_4')); }
    c.line(21, 30 + bob, 25, 33 + pat, skinShade, 2);
    c.rect(24, 34 + pat, 3, 2, skin);
  }
  if (anim === 'harvest') {
    // Pluck-and-hoist: the produce travels from the soil up to an overhead
    // hold (matching the carry pose), arm tracking it the whole way.
    const hx = [25, 23, 19, 16][f], hy = [36, 30, 25, 22][f];
    c.line(21, 30 + bob, hx - 1, hy + 3, skinShade, 2);
    c.ellipse(hx, hy, 4, 4, C('sun_3'));
    c.set(hx - 1, hy - 2, C('leaf_2')); c.set(hx + 2, hy - 2, C('leaf_3'));
  }
  if (anim === 'tend/uproot') {
    // Two-hand tug: tool and weed rock side to side, kicking up soil crumbs
    // on the heave frames.
    const rock = [0, 1, -1, 0][f];
    c.line(22, 31 + bob, 29 + rock, 34 + bob, copperDark, 2);
    c.line(21, 33 + bob, 27 + rock, 36 + bob, skinShade, 1);
    c.rect(27 + rock, 34 + bob, 4, 2, C('soil_2'));
    if (f === 1 || f === 2) { c.set(26 + rock, 38, C('soil_3')); c.set(30 + rock, 37, C('soil_2')); }
  }
  if (anim === 'ouch') {
    // Flinch: the body drops 2 px (bob) while the sting mark flares outward.
    const j = f === 1 ? 1 : 0;
    c.line(25 - j, 19 + j * 2, 29 + j, 23 + j * 2, C('alert_red'), 2);
    c.line(29 + j, 19 + j * 2, 25 - j, 23 + j * 2, C('alert_red'), 2);
    if (f === 1) { c.set(23, 18, C('sun_4')); c.set(31, 22, C('sun_4')); }
  }
  if (anim === 'celebrate' && f === 2) { c.line(8, 16, 4, 12, C('sun_3')); c.line(24, 16, 28, 12, C('sun_3')); }
  if (anim === 'nap') { c.set(26, 28 - f, C('water_3')); c.set(28, 25 - f * 2, C('water_3')); if (f === 1) c.set(30, 21, C('water_4')); }
  if (anim === 'garden-death') { c.ellipse(16, 45, 13, 2, C('rot_0', 110)); c.line(6 + f * 3, 30 + f, 2 + f * 2, 34 + f * 2, C('rot_3')); c.line(26 - f * 2, 26 + f, 30 - f, 31 + f * 2, C('rot_3')); if (f >= 2) { c.poly([[5, 18], [26, 18], [23, 23], [8, 23]], C('soil_2')); c.outline([[5, 18], [26, 18], [23, 23], [8, 23]]); } }
  return c;
}

const charAnims = { idle: 4, walk: 6, water: 4, plant: 4, harvest: 4, 'tend_uproot': 4, 'carry_walk': 6, nap: 2, ouch: 2, celebrate: 4, 'garden_death': 4 };
for (const facing of ['se', 'ne']) {
  for (const [animKey, count] of Object.entries(charAnims)) {
    const anim = ({ tend_uproot: 'tend/uproot', carry_walk: 'carry-walk', garden_death: 'garden-death' }[animKey] || animKey);
    const names = [];
    for (let i = 0; i < count; i++) {
      const name = `char_p1_${animKey}_${facing}_${String(i + 1).padStart(2, '0')}`;
      addFrame(name, 'character', 'char', drawCharacter(anim, facing, i), { direction: facing, timingMs: anim === 'walk' || anim === 'carry-walk' ? 100 : anim === 'idle' || anim === 'nap' ? 125 : 83, collision: { type: 'capsule', w: 12, h: 20 }, footprint: { tiles: 1, anchor: 'bottom-center' }, tags: ['character', animKey] });
      names.push(name);
    }
    addAnimation(`char_p1_${animKey}_${facing}`, 'char', names, anim === 'walk' || anim === 'carry-walk' ? 10 : anim === 'idle' || anim === 'nap' ? 8 : 12, facing, { collision: { type: 'capsule', w: 12, h: 20 }, footprint: { tiles: 1 } });
  }
}

function drawLeaf(c, x, y, color, side = 1, s = 1) {
  const p = [[x, y], [x + 7 * side * s, y - 5 * s], [x + 5 * side * s, y + 3 * s], [x + 1 * side * s, y + 5 * s]];
  spts(c, p, 1, x, y, C(color));
  c.line(x, y + 1, x + 5 * side * s, y - 3 * s, C('leaf_0'));
}
const plantSpecs = [
  { slug: 'sproutling', hook: 'sprout', body: 'leaf_3', accent: 'leaf_4' },
  { slug: 'dewdrop_radish', hook: 'radish', body: 'petal_2', accent: 'water_3' },
  { slug: 'sunpetal', hook: 'sun', body: 'sun_3', accent: 'sun_4' },
  { slug: 'puffbean', hook: 'bean', body: 'leaf_2', accent: 'leaf_4' },
  { slug: 'honeyroot', hook: 'root', body: 'sun_2', accent: 'amber' },
  { slug: 'glowcap', hook: 'cap', body: 'water_2', accent: 'glow_cyan' },
  { slug: 'prickleberry', hook: 'thorn', body: 'leaf_1', accent: 'petal_2' },
  { slug: 'chimebloom', hook: 'bell', body: 'water_2', accent: 'water_4' },
  { slug: 'emberchili', hook: 'chili', body: 'petal_1', accent: 'sun_3' },
  { slug: 'frostfern', hook: 'fern', body: 'frost_3', accent: 'frost_4' },
  { slug: 'moonmelon', hook: 'melon', body: 'cream_3', accent: 'cream_4' },
  { slug: 'crownrose', hook: 'rose', body: 'petal_2', accent: 'sun_3' },
];
function growScale(state) { return ({ seed: 0.22, s1: 0.48, s2: 0.7, s3: 0.88, s4: 1, s4b: 1.04, empowered: 1.04, wilt: 0.96, damaged: 1, husk: 1 })[state] || 1; }
function drawPlant(spec, state) {
  const c = new Canvas(32, 48);
  const s = growScale(state), baseY = 43;
  if (state === 'seed') {
    c.ellipse(16, 40, 4, 2, C('soil_2')); c.ellipse(16, 39, 2, 1, C('cream_3')); c.set(16, 35, C('leaf_2')); c.set(15, 34, C('leaf_3')); return c;
  }
  if (state === 'husk') {
    const husk = [[8, 40], [10, 28], [14, 31], [16, 23], [19, 31], [24, 27], [23, 41]];
    pts(c, husk, C('frost_2')); c.line(11, 35, 21, 30, C('rot_2')); c.line(12, 39, 23, 35, C('frost_1')); c.set(9, 42, C('rot_1')); c.set(23, 42, C('rot_1')); return c;
  }
  if (state === 'empowered') { c.circle(16, 29, 14, C('heal_mint', 85)); c.circle(16, 29, 12, C('glow_cyan', 45)); }
  const anchor = { x: 16, y: baseY };
  const leafColor = state === 'wilt' ? 'leaf_1' : spec.body;
  const accent = state === 'wilt' ? 'soil_3' : spec.accent;
  const droop = state === 'wilt' ? 4 : 0;
  const sc = (arr) => scaledPoints(arr, s, anchor.x, anchor.y);
  const leaf = (x, y, side = 1, color = 'leaf_2') => drawLeaf(c, 16 + (x - 16) * s, y + droop, color, side, s);
  const body = (arr, col = leafColor) => pts(c, sc(arr), C(col));
  switch (spec.hook) {
    case 'sprout':
      c.ellipse(16, 34 + droop, 8 * s, 7 * s, C(leafColor)); c.outline([[16 - 8 * s, 34 + droop], [16, 27 + droop], [16 + 8 * s, 34 + droop], [16, 41 + droop]]);
      leaf(15, 29, -1, 'leaf_4'); leaf(17, 28, 1, 'leaf_3'); face(c, 16, 33 + droop, state === 'wilt' ? 'sad' : 'happy', 3); break;
    case 'radish':
      leaf(13, 27, -1, 'leaf_2'); leaf(18, 27, 1, 'leaf_3'); body([[10, 32], [22, 32], [23, 38], [17, 43], [11, 38]], 'petal_2'); c.line(13, 35, 13, 38, C('petal_3')); c.line(19, 34, 19, 39, C('petal_1')); face(c, 16, 34, state === 'wilt' ? 'sad' : 'happy', 3); break;
    case 'sun':
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const x = 16 + Math.round(Math.cos(a) * 8 * s), y = 29 + Math.round(Math.sin(a) * 8 * s); c.ellipse(x, y, 3 * s, 5 * s, C('sun_3')); }
      c.circle(16, 29 + droop, 6 * s, C('sun_1')); c.circle(16, 29 + droop, 4 * s, C('sun_2')); face(c, 16, 28 + droop, state === 'wilt' ? 'sad' : 'happy', 2); c.line(16, 35, 16, 43, C('leaf_1'), 2); break;
    case 'bean':
      leaf(11, 32, -1, 'leaf_3'); leaf(21, 31, 1, 'leaf_2'); body([[8, 33], [13, 27], [23, 29], [24, 36], [19, 41], [11, 40]], 'leaf_2'); c.ellipse(18, 34, 5 * s, 6 * s, C('leaf_3')); c.set(21, 30, C(spec.accent)); face(c, 18, 33, state === 'wilt' ? 'sad' : 'happy', 3); break;
    case 'root':
      leaf(12, 27, -1, 'leaf_2'); leaf(17, 25, 1, 'leaf_3'); leaf(20, 28, 1, 'leaf_1'); body([[11, 29], [21, 30], [21, 37], [17, 43], [12, 38]], 'sun_2'); c.line(17, 31, 17, 40, C('amber'), 1); c.set(21, 32, C('amber')); c.set(22, 33, C('amber')); face(c, 16, 33, state === 'wilt' ? 'sad' : 'happy', 2); break;
    case 'cap': {
      // Growth stages scale around the soil anchor (identity at s4/s=1).
      const [[stemX, stemY]] = sc([[12, 34]]); const [[stemX2, stemY2]] = sc([[20, 42]]);
      c.rect(stemX, stemY, Math.max(2, stemX2 - stemX), Math.max(2, stemY2 - stemY), C('frost_3'));
      const [[hlX, hlY]] = sc([[13, 33]]); const [[hlX2, hlY2]] = sc([[19, 35]]);
      c.rect(hlX, hlY, Math.max(1, hlX2 - hlX), Math.max(1, hlY2 - hlY), C('frost_4'));
      const cap = [[7, 33], [10, 26], [14, 23], [22, 24], [25, 30], [23, 34]]; pts(c, sc(cap), C('water_1'));
      const [[l1x, l1y], [l2x, l2y]] = sc([[10, 30], [22, 28]]); c.line(l1x, l1y + droop, l2x, l2y + droop, C(accent));
      const [[d1x, d1y], [d2x, d2y]] = sc([[13, 27], [18, 25]]); c.set(d1x, d1y, C('glow_cyan')); c.set(d2x, d2y, C('pure_white'));
      face(c, 16, sc([[16, 36]])[0][1] + droop, state === 'wilt' ? 'sad' : 'happy', 2); break;
    }
    case 'thorn':
      c.circle(16, 33, 9 * s, C('leaf_1')); for (const [x, y] of [[10, 27], [22, 28], [8, 34], [24, 35], [13, 41], [20, 41]]) { c.line(x, y, x + (x < 16 ? -3 : 3), y - 2, C('leaf_4')); }
      c.circle(13, 32, 2, C('petal_2')); c.circle(20, 35, 2, C('petal_2')); face(c, 16, 31, state === 'wilt' ? 'sad' : 'happy', 3); break;
    case 'bell': {
      const [[stTopX, stTopY], [stBotX, stBotY]] = sc([[16, 25], [16, 39]]);
      c.line(stTopX, stTopY + droop, stBotX, stBotY, C('leaf_1'), 2);
      for (const x of [10, 16, 22]) { const b = [[x - 4, 30], [x + 4, 30], [x + 3, 38], [x, 41], [x - 3, 38]].map(([px, py]) => [px, py + droop]); pts(c, sc(b), C('water_2')); const [[cx, cy]] = sc([[x, 39 + droop]]); c.set(cx, cy, C('sun_3')); }
      face(c, 16, sc([[16, 31]])[0][1] + droop, state === 'wilt' ? 'sad' : 'happy', 3); break;
    }
    case 'chili':
      body([[10, 27], [18, 25], [22, 31], [21, 39], [16, 44], [11, 39], [13, 33]], 'petal_1'); leaf(14, 27, -1, 'leaf_2'); c.set(16, 31, C('sun_3')); c.set(18, 35, C('amber')); c.set(15, 38, C('sun_2')); face(c, 16, 32, state === 'wilt' ? 'sad' : 'happy', 2); break;
    case 'fern': {
      // Frond count and spread grow with stage (5 fronds at full size s=1).
      const fronds = Math.max(2, Math.round(5 * s));
      for (let i = 0; i < fronds; i++) { const y = 39 - i * 4; const [[baseX2, baseY2], [topX, topY]] = sc([[16, 42], [16, y]]); c.line(baseX2, baseY2, topX, topY + droop, C('frost_2'), 2); c.poly(sc([[16, y + 2], [9 - i, y - 2], [12 - i, y + 3]].map(([px, py]) => [px, py + droop])), C('frost_3')); c.poly(sc([[16, y + 1], [23 + i, y - 2], [20 + i, y + 3]].map(([px, py]) => [px, py + droop])), C('frost_4')); }
      face(c, 16, sc([[16, 36]])[0][1] + droop, state === 'wilt' ? 'sad' : 'happy', 2); break;
    }
    case 'melon':
      c.ellipse(16, 34, 10 * s, 8 * s, C('cream_3')); c.outline([[6, 34], [11, 27], [20, 26], [26, 34], [21, 42], [11, 42]]); c.line(11, 29, 14, 39, C('cream_2')); c.line(18, 27, 21, 40, C('cream_2')); leaf(10, 28, -1, 'leaf_2'); face(c, 16, 32, state === 'wilt' ? 'sad' : 'happy', 3); break;
    case 'rose':
      c.line(16, 31, 16, 43, C('leaf_1'), 2); leaf(12, 36, -1, 'leaf_2'); leaf(20, 38, 1, 'leaf_1'); for (let i = 0; i < 3; i++) c.ellipse(16 + (i - 1) * 4, 28 + (i % 2) * 2 + droop, 5 * s, 4 * s, C(i === 1 ? 'petal_3' : 'petal_2')); c.circle(16, 28 + droop, 3 * s, C('petal_1')); c.poly([[12, 23 + droop], [14, 19 + droop], [16, 22 + droop], [19, 19 + droop], [20, 24 + droop]], C('sun_3')); face(c, 16, 29 + droop, state === 'wilt' ? 'sad' : 'happy', 2); break;
  }
  if (state === 's4b') { sparkle(c, 7, 21, C('sun_4')); sparkle(c, 25, 25, C('pure_white')); }
  if (state === 'damaged') { c.line(7, 27, 11, 31, C('alert_red'), 2); c.line(11, 27, 7, 31, C('alert_red')); c.set(23, 38, C('soil_0')); }
  if (state === 'wilt') { c.set(25, 21, C('alert_red')); c.line(24, 18, 27, 21, C('alert_red')); c.line(27, 18, 24, 21, C('alert_red')); }
  return c;
}

const plantStates = ['seed', 's1', 's2', 's3', 's4', 's4b', 'empowered', 'wilt', 'damaged', 'husk'];
const plantFrameNames = [];
for (let i = 0; i < plantSpecs.length; i++) {
  const spec = plantSpecs[i];
  for (const state of plantStates) {
    const name = `plant_${spec.slug}_${state}`;
    const atlas = i < 6 ? 'plants_a' : 'plants_b';
    addFrame(name, 'plants', atlas, drawPlant(spec, state), { collision: { type: 'plant', w: 18, h: 12 }, footprint: { tiles: 1, anchor: 'bottom-center' }, tags: ['plant', spec.slug, state] });
    plantFrameNames.push(name);
  }
  const produce = new Canvas(24, 24);
  drawPlant({ ...spec }, 's4');
  // Small harvestable produce busts are separate so the economy can pop them without the plant body.
  const mini = drawPlant(spec, 's4');
  produce.blit(mini, -4, -12);
  addFrame(`produce_${spec.slug}`, 'plants', 'plants_b', produce, { anchorX: 12, anchorY: 23, tags: ['produce', spec.slug] });
}
const melonCarry = new Canvas(24, 24); melonCarry.ellipse(12, 13, 9, 7, C('cream_3')); melonCarry.outline([[3, 13], [8, 6], [17, 6], [21, 13], [17, 20], [7, 20]]); melonCarry.line(8, 8, 10, 18, C('cream_2')); melonCarry.line(15, 7, 17, 19, C('cream_2')); addFrame('plant_moonmelon_carried', 'plants', 'plants_b', melonCarry, { anchorX: 12, anchorY: 20, tags: ['plant', 'moonmelon', 'carry'] });
for (let i = 1; i <= 2; i++) { const d = new Canvas(32, 32); d.ellipse(16, 19, 10, 8, C('cream_3')); d.outline([[6, 19], [11, 11], [21, 11], [26, 19], [21, 27], [11, 27]]); sparkle(d, 8 + i * 8, 9 + i * 3, C('sun_4')); addFrame(`plant_moonmelon_dropped_f${i}`, 'plants', 'plants_b', d, { anchorX: 16, anchorY: 27, tags: ['plant', 'moonmelon', 'dropped'], timingMs: 140 }); }

for (let i = 0; i < plantSpecs.length; i++) {
  const spec = plantSpecs[i]; const atlas = i < 6 ? 'plants_a' : 'plants_b';
  addAnimation(`plant_${spec.slug}_growth`, atlas, ['s1', 's2', 's3', 's4', 's4b'].map(state => `plant_${spec.slug}_${state}`), 6, null, { loop: false, collision: { type: 'plant', w: 18, h: 12 }, footprint: { tiles: 1 } });
  addAnimation(`plant_${spec.slug}_condition`, atlas, ['s4', 'wilt', 'damaged', 'husk'].map(state => `plant_${spec.slug}_${state}`), 5, null, { loop: false, collision: { type: 'plant', w: 18, h: 12 }, footprint: { tiles: 1 } });
}

// Universal tile/structure set.
const uniFrames = [];
function addUni(name, canvas, opts = {}) { const f = addFrame(`tile_uni_${name}`, 'universal', 'tiles_universal', canvas, { anchorX: opts.anchorX ?? 16, anchorY: opts.anchorY ?? 31, tags: ['universal', ...(opts.tags || [])], collision: opts.collision || null }); uniFrames.push(f.name); return f; }
addUni('blob_shadow', blobShadow(24, 12), { anchorX: 12, anchorY: 6, tags: ['shadow'] });
for (const [name, style] of [['tilled_dry', 'dry'], ['tilled_wet', 'wet'], ['tilled_highlight', 'highlight'], ['seed_soil', 'seed'], ['blocked_cell', 'blocked'], ['entrance_marker', 'entrance'], ['spawn_marker', 'spawn'], ['expansion_outline', 'expansion']]) {
  const c = new Canvas(32, 32); iso(c, style === 'wet' ? 'marsh' : style === 'blocked' ? 'ashland' : 'meadow', 0, style === 'highlight');
  if (style === 'dry') { c.poly([[4, 24], [16, 16], [28, 24], [16, 31]], C('soil_1')); c.line(4, 24, 16, 31, C('soil_0')); c.line(16, 31, 28, 24, C('soil_0')); }
  if (style === 'wet') { c.poly([[4, 24], [16, 16], [28, 24], [16, 31]], C('soil_2')); c.set(14, 24, C('water_4')); c.set(19, 24, C('water_3')); }
  if (style === 'seed') { c.poly([[4, 24], [16, 16], [28, 24], [16, 31]], C('soil_1')); c.ellipse(16, 25, 2, 1, C('cream_3')); c.set(16, 22, C('leaf_2')); }
  if (style === 'blocked') { c.poly([[4, 24], [16, 16], [28, 24], [16, 31]], C('rot_1')); c.line(12, 22, 20, 28, C('outline_plum')); c.line(20, 22, 12, 28, C('outline_plum')); }
  if (style === 'entrance') { c.poly([[4, 24], [16, 16], [28, 24], [16, 31]], C('leaf_1')); c.line(10, 24, 16, 20, C('sun_3'), 2); c.line(16, 20, 22, 24, C('sun_3'), 2); }
  if (style === 'spawn') { c.poly([[4, 24], [16, 16], [28, 24], [16, 31]], C('leaf_2')); c.circle(16, 24, 4, C('bloom_pink', 180)); c.circle(16, 24, 2, C('pure_white')); }
  if (style === 'expansion') { c.poly([[4, 24], [16, 16], [28, 24], [16, 31]], C('leaf_1', 100)); for (const [x, y] of [[4, 24], [9, 21], [14, 18], [19, 19], [24, 22], [28, 24], [23, 27], [18, 30], [13, 29], [8, 27]]) c.set(x, y, C('cream_4')); }
  addUni(name, c, { tags: ['plot', style] });
}
const molehill = new Canvas(32, 32); iso(molehill, 'meadow', 2); molehill.ellipse(16, 23, 7, 5, C('soil_2')); molehill.outline([[9, 24], [12, 18], [18, 16], [24, 23], [22, 28], [11, 28]]); molehill.set(13, 22, C('soil_4')); addUni('molehill', molehill, { tags: ['plot', 'hazard', 'mole'] });
const iceChunk = new Canvas(32, 32); iso(iceChunk, 'frostfield', 1); iceChunk.poly([[16, 13], [23, 25], [16, 29], [9, 25]], C('frost_3')); iceChunk.outline([[16, 13], [23, 25], [16, 29], [9, 25]]); iceChunk.line(16, 14, 16, 27, C('frost_4')); iceChunk.set(12, 23, C('water_3')); addUni('ice_crystal_chunk', iceChunk, { tags: ['plot', 'resource', 'ice'] });
for (let stage = 1; stage <= 3; stage++) for (let f = 1; f <= 2; f++) { const c = new Canvas(32, 32); iso(c, 'shadegrove', stage + f); const tendrils = [[9, 25], [12, 23], [16, 25], [20, 22], [24, 25]]; for (let i = 0; i < stage + 1; i++) c.line(tendrils[i][0], tendrils[i][1], tendrils[i][0] + (f === 1 ? -2 : 2), tendrils[i][1] - 2, C('rot_3')); addUni(`rot_stage${stage}_f${f}`, c, { tags: ['rot', 'animated'] }); }
for (const [name, col] of [['edge_n', 'water_2'], ['edge_s', 'water_1'], ['edge_e', 'water_2'], ['edge_w', 'water_1'], ['corner_ne', 'water_3'], ['corner_nw', 'water_3'], ['corner_se', 'water_2'], ['corner_sw', 'water_2']]) for (let f = 1; f <= 2; f++) { const c = new Canvas(32, 32); c.poly([[0, 24], [16, 16], [32, 24], [16, 32]], C('leaf_2')); if (name.includes('n')) c.poly([[0, 24], [16, 16], [32, 24], [32, 18], [16, 10], [0, 18]], C(col)); if (name.includes('s')) c.poly([[0, 24], [16, 32], [32, 24], [32, 30], [16, 38], [0, 30]], C(col)); if (name.includes('e')) c.line(25, 20, 30, 23 + (f % 2), C('water_4'), 2); if (name.includes('w')) c.line(2, 23 + (f % 2), 7, 20, C('water_4'), 2); addUni(`${name}_f${f}`, c, { tags: ['water-edge', 'animated'] }); }
for (let f = 1; f <= 2; f++) { const c = new Canvas(32, 32); iso(c, 'marsh', f); c.ellipse(16, 24, 10, 5, C('water_1')); c.ellipse(16, 23, 7, 3, C('water_2')); c.set(12 + f, 23, C('water_4')); c.set(20 - f, 25, C('water_3')); addUni(`pond_f${f}`, c, { tags: ['pond', 'animated'] }); }
for (const [name, biome, col] of [['height_low', 'meadow', 'soil_1'], ['height_high', 'meadow', 'soil_3'], ['weather_rain', 'marsh', 'water_3'], ['weather_heat', 'sunscorch', 'sun_3'], ['weather_snow', 'frostfield', 'frost_4'], ['hazard_warning', 'ashland', 'alert_red']]) { const c = new Canvas(32, 32); iso(c, biome, 2); c.line(16, 16, 16, 8, C(col), 2); if (name === 'height_high') c.rect(14, 10, 4, 6, C('soil_2')); if (name === 'weather_rain') for (const x of [9, 16, 23]) c.line(x, 10, x - 2, 15, C('water_4')); if (name === 'weather_heat') c.circle(16, 12, 3, C('sun_4')); if (name === 'weather_snow') for (const [x, y] of [[10, 12], [21, 11], [16, 7]]) sparkle(c, x, y, C('frost_4')); if (name === 'hazard_warning') { c.line(16, 7, 11, 16, C('alert_red'), 2); c.line(16, 7, 21, 16, C('alert_red'), 2); c.line(11, 16, 21, 16, C('alert_red'), 2); } addUni(name, c, { tags: ['overlay', name] }); }
// Structures use their own native dimensions but share the universal atlas.
for (let f = 1; f <= 2; f++) { const c = new Canvas(32, 48); c.rect(6, 26, 20, 16, C('frost_2')); c.ellipse(16, 26, 12, 7, C('frost_3')); c.ellipse(16, 25, 8, 4, C('water_2')); c.rect(14, 17, 4, 9, C('soil_2')); c.set(15, 19 + f, C('water_4')); addFrame(`dev_well_f${f}`, 'universal', 'tiles_universal', c, { anchorX: 16, anchorY: 47, collision: { type: 'structure', w: 1, h: 1 }, tags: ['structure', 'well', 'animated'] }); }
const benchStates = ['happy', 'neutral', 'worried', 'alarm', 'asleep'];
for (const state of benchStates) { const c = new Canvas(64, 64); c.rect(10, 30, 44, 22, C('soil_2')); c.rect(7, 25, 50, 8, C('soil_3')); c.rect(14, 18, 36, 10, C('cream_3')); c.rect(20, 34, 24, 12, C('cream_4')); c.set(27, 39, C('outline_plum')); c.set(37, 39, C('outline_plum')); if (state === 'happy') c.line(29, 44, 35, 47, C('outline_plum'), 2); if (state === 'neutral') c.line(30, 45, 35, 45, C('outline_plum')); if (state === 'worried') c.line(30, 46, 35, 44, C('outline_plum')); if (state === 'alarm') { c.line(30, 46, 35, 42, C('alert_red'), 2); c.circle(52, 12, 4, C('alert_red')); } if (state === 'asleep') { c.line(26, 39, 28, 38, C('outline_plum')); c.line(36, 38, 38, 39, C('outline_plum')); c.set(48, 14, C('water_3')); c.set(53, 10, C('water_3')); } addFrame(`struct_potting_bench_${state}`, 'universal', 'tiles_universal', c, { anchorX: 32, anchorY: 63, collision: { type: 'structure', w: 2, h: 2 }, footprint: { tiles: 4 }, tags: ['structure', 'potting-bench', state] }); }
for (let f = 1; f <= 2; f++) { const blink = new Canvas(64, 64); blink.line(25, 39, 29, 38, C('outline_plum'), 2); blink.line(35, 38, 39, 39, C('outline_plum'), 2); if (f === 2) { blink.line(25, 39, 29, 39, C('outline_plum'), 2); blink.line(35, 39, 39, 39, C('outline_plum'), 2); } addFrame(`struct_potting_bench_blink_f${f}`, 'universal', 'tiles_universal', blink, { anchorX: 32, anchorY: 63, tags: ['structure', 'potting-bench', 'blink', 'overlay'] }); }
for (let f = 1; f <= 4; f++) { const c = new Canvas(64, 96); c.rect(10, 79, 44, 9, C('soil_1')); c.rect(24, 42, 16, 42, C('soil_2')); c.line(27, 47, 25 + f, 75, C('soil_1'), 2); c.poly([[7, 39], [18, 23 + (f % 2)], [31, 28], [46, 18 + ((f + 1) % 2)], [58, 40], [49, 54], [15, 54]], C('leaf_2')); c.outline([[7, 39], [18, 23 + (f % 2)], [31, 28], [46, 18 + ((f + 1) % 2)], [58, 40], [49, 54], [15, 54]]); c.poly([[17, 34], [25, 17], [34, 27], [46, 13 + (f % 2)], [52, 35], [39, 45], [24, 44]], C('leaf_1')); c.set(31, 27 + (f % 2), C('glow_cyan')); c.set(38, 33, C('leaf_4')); addFrame(`struct_world_tree_sway_f${f}`, 'universal', 'tiles_universal', c, { anchorX: 32, anchorY: 95, collision: { type: 'structure', w: 2, h: 2 }, footprint: { tiles: 4 }, tags: ['structure', 'world-tree', 'animated'] }); }
const sap = new Canvas(64, 96); sap.rect(27, 70, 9, 18, C('soil_2')); sap.poly([[20, 55], [31, 35], [44, 55], [36, 65], [25, 65]], C('leaf_3')); sap.outline([[20, 55], [31, 35], [44, 55], [36, 65], [25, 65]]); addFrame('struct_world_tree_sapling', 'universal', 'tiles_universal', sap, { anchorX: 32, anchorY: 95, collision: { type: 'structure', w: 2, h: 2 }, footprint: { tiles: 4 }, tags: ['structure', 'world-tree', 'sapling'] });
addAnimation('struct_world_tree_sway', 'tiles_universal', [1, 2, 3, 4].map(f => `struct_world_tree_sway_f${f}`), 4, null, { loop: true, collision: { type: 'structure', w: 2, h: 2 }, footprint: { tiles: 4 } });
addAnimation('struct_potting_bench_blink', 'tiles_universal', [1, 2].map(f => `struct_potting_bench_blink_f${f}`), 8, null, { loop: false, footprint: { tiles: 4 } });
for (let f = 1; f <= 2; f++) { const c = new Canvas(64, 64); c.rect(0, 0, 64, 64, C('night_indigo', 0)); c.circle(32, 32, 28, C('heal_mint', 60)); c.circle(32, 32, 22, C('glow_cyan', 55)); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + f * 0.1; sparkle(c, 32 + Math.round(Math.cos(a) * 24), 32 + Math.round(Math.sin(a) * 24), C('pure_white')); } addFrame(`vfx_world_tree_bloom_f${f}`, 'universal', 'tiles_universal', c, { anchorX: 32, anchorY: 32, tags: ['world-tree', 'bloom', 'animated'] }); }
for (let stage = 1; stage <= 3; stage++) addAnimation(`tile_uni_rot_stage${stage}`, 'tiles_universal', [1, 2].map(f => `tile_uni_rot_stage${stage}_f${f}`), 6, null, { loop: true });
for (const edge of ['edge_n', 'edge_s', 'edge_e', 'edge_w', 'corner_ne', 'corner_nw', 'corner_se', 'corner_sw']) addAnimation(`tile_uni_${edge}`, 'tiles_universal', [1, 2].map(f => `tile_uni_${edge}_f${f}`), 6, null, { loop: true });
addAnimation('tile_uni_pond', 'tiles_universal', ['tile_uni_pond_f1', 'tile_uni_pond_f2'], 6, null, { loop: true });
addAnimation('dev_well', 'tiles_universal', ['dev_well_f1', 'dev_well_f2'], 4, null, { loop: true });

// Biome ground, decor, and resource nodes.
const biomeDecor = {
  meadow: ['daisy', 'butterfly', 'hedge', 'pebble'], marsh: ['reeds', 'puddle', 'dragonfly', 'mangrove'], sunscorch: ['poppy', 'cracked_stone', 'cactus', 'heat_shrub'], shadegrove: ['giant_mushroom', 'moss_log', 'firefly', 'violet_bush'], frostfield: ['crystal', 'snowy_fern', 'ice_bush', 'frost_stone'], ashland: ['obsidian', 'ember_shard', 'charcoal_stump', 'ember_grass'],
};
const biomeNode = { meadow: 'daisy_cluster', marsh: 'reed_clump', sunscorch: 'clay_cache', shadegrove: 'mushroom_ring', frostfield: 'ice_crystal', ashland: 'ember_vent' };
function drawDecor(biome, slug, f = 1) {
  const c = new Canvas(32, 48); const base = biome === 'sunscorch' ? 'sun_2' : biome === 'frostfield' ? 'frost_3' : biome === 'ashland' ? 'soil_2' : biome === 'shadegrove' ? 'rot_2' : biome === 'marsh' ? 'water_2' : 'leaf_2';
  c.ellipse(16, 42, 10, 3, C(base, 170));
  if (slug === 'daisy' || slug === 'daisy_cluster') { c.line(16, 41, 16, 25, C('leaf_1'), 2); for (const [x, y] of [[12, 27], [20, 30], [16, 22]]) { c.circle(x, y, 3, C('cream_4')); c.set(x, y, C('sun_2')); } }
  else if (slug === 'butterfly' || slug === 'dragonfly') { c.line(16, 35, 16, 28, C('outline_plum')); c.ellipse(12, 29, 4, 3, C(slug === 'butterfly' ? 'petal_2' : 'water_3')); c.ellipse(20, 29, 4, 3, C(slug === 'butterfly' ? 'sun_3' : 'glow_cyan')); c.set(16, 28, C('cream_4')); }
  else if (slug === 'reeds') { for (const x of [9, 14, 19, 24]) { c.line(x, 42, x + (x % 2 ? -2 : 2), 20 + (x % 3) * 3, C('leaf_2'), 2); c.set(x + (x % 2 ? -2 : 2), 20 + (x % 3) * 3, C('leaf_3')); } }
  else if (slug === 'puddle') { c.ellipse(16, 38, 12, 5, C('water_1')); c.ellipse(16, 36, 8, 2, C('water_3')); c.set(11 + f, 36, C('water_4')); }
  else if (slug === 'mangrove' || slug === 'moss_log' || slug === 'charcoal_stump') { c.poly([[7, 40], [10, 29], [25, 27], [28, 40]], C(slug === 'charcoal_stump' ? 'soil_1' : 'soil_2')); c.outline([[7, 40], [10, 29], [25, 27], [28, 40]]); c.set(15, 31, C(base)); c.set(20, 30, C(base)); }
  else if (slug === 'poppy') { c.line(16, 42, 16, 28, C('leaf_1'), 2); c.circle(16, 25, 5, C('petal_2')); c.circle(16, 25, 2, C('sun_2')); }
  else if (slug === 'cracked_stone' || slug === 'frost_stone' || slug === 'obsidian') { c.poly([[7, 40], [10, 29], [22, 26], [27, 36], [22, 43]], C(slug === 'obsidian' ? 'rot_0' : slug === 'frost_stone' ? 'frost_2' : 'soil_2')); c.outline([[7, 40], [10, 29], [22, 26], [27, 36], [22, 43]]); c.line(15, 30, 14, 36, C('outline_plum')); c.line(14, 36, 20, 38, C('outline_plum')); }
  else if (slug === 'cactus' || slug === 'heat_shrub' || slug === 'violet_bush' || slug === 'ice_bush' || slug === 'ember_grass') { c.line(16, 42, 16, 25, C(base), 3); c.line(16, 33, 9, 28, C(base), 3); c.line(16, 35, 23, 30, C(base), 3); if (slug === 'ember_grass') c.set(16, 24, C('sun_3')); if (slug === 'ice_bush') c.set(16, 23, C('frost_4')); }
  else if (slug === 'giant_mushroom') { c.rect(13, 31, 7, 12, C('frost_3')); c.ellipse(16, 29, 11, 7, C('rot_3')); c.set(11, 27, C('glow_cyan')); c.set(20, 30, C('cream_4')); }
  else if (slug === 'firefly') { c.line(16, 40, 16 + (f === 1 ? -3 : 3), 28, C('leaf_1')); c.circle(16 + (f === 1 ? -3 : 3), 27, 2, C('glow_cyan')); }
  else if (slug === 'violet_bush') { c.circle(12, 34, 6, C('rot_2')); c.circle(21, 35, 6, C('rot_3')); c.set(12, 32, C('petal_4')); c.set(21, 33, C('petal_4')); }
  else if (slug === 'crystal') { const p = [[16, 17], [24, 38], [16, 43], [8, 38]]; pts(c, p, C('frost_3')); c.line(16, 17, 16, 39, C('frost_4')); c.set(13, 34, C('water_3')); }
  else if (slug === 'snowy_fern') { for (let i = 0; i < 4; i++) { c.line(16, 42, 16, 25 + i * 3, C('frost_2'), 2); c.line(16, 30 + i * 3, 10, 28 + i * 3, C('frost_4')); c.line(16, 33 + i * 3, 22, 30 + i * 3, C('frost_3')); } }
  else if (slug === 'ember_shard') { c.poly([[16, 18], [22, 40], [16, 44], [10, 40]], C('soil_1')); c.line(16, 20, 16, 39, C('sun_2'), 2); c.set(17, 29, C('amber')); }
  return c;
}
function drawNode(biome, f) {
  const c = new Canvas(32, 32); iso(c, biome, f + 1); const n = biomeNode[biome];
  if (n === 'daisy_cluster') { for (const [x, y] of [[10, 22], [16, 19], [22, 23]]) { c.circle(x, y, 3, C('cream_4')); c.set(x, y, C('sun_2')); } }
  if (n === 'reed_clump') { for (const x of [11, 16, 21]) c.line(x, 27, x + (f === 1 ? -2 : 2), 17, C('leaf_3'), 2); }
  if (n === 'clay_cache') { c.circle(16, 23, 6, C('sun_1')); c.line(12, 21, 20, 26, C('sun_3')); }
  if (n === 'mushroom_ring') { for (const x of [9, 16, 23]) { c.ellipse(x, 23, 4, 3, C('rot_3')); c.rect(x - 1, 23, 2, 5, C('frost_3')); } }
  if (n === 'ice_crystal') { c.poly([[16, 16], [23, 25], [16, 30], [9, 25]], C('frost_3')); c.line(16, 17, 16, 28, C('frost_4')); }
  if (n === 'ember_vent') { c.circle(16, 24, 7, C('soil_1')); c.circle(16, 22, 3, C(f === 1 ? 'sun_2' : 'alert_red')); c.set(16, 16, C('sun_3')); }
  return c;
}
for (const biome of Object.keys(biomeDecor)) {
  for (let i = 1; i <= 4; i++) addFrame(`tile_${biome}_ground_${i}`, 'tiles', `tiles_${biome}`, groundSprite(biome, i), { anchorX: 16, anchorY: 31, collision: { type: 'ground', walkable: true }, tags: ['tile', biome, 'ground', 'variant'] });
  for (const slug of biomeDecor[biome]) for (let f = 1; f <= 1; f++) addFrame(`tile_${biome}_decor_${slug}`, 'tiles', `tiles_${biome}`, drawDecor(biome, slug, f), { anchorX: 16, anchorY: 47, collision: { type: 'decor', walkable: true }, tags: ['tile', biome, 'decor', slug] });
  for (let f = 1; f <= 2; f++) addFrame(`tile_${biome}_node_${biomeNode[biome]}_f${f}`, 'tiles', `tiles_${biome}`, drawNode(biome, f), { anchorX: 16, anchorY: 31, collision: { type: 'resource-node', walkable: true }, tags: ['tile', biome, 'resource-node', 'animated'] });
}
for (const biome of Object.keys(biomeDecor)) addAnimation(`tile_${biome}_node_${biomeNode[biome]}`, `tiles_${biome}`, [1, 2].map(f => `tile_${biome}_node_${biomeNode[biome]}_f${f}`), 5, null, { loop: true, collision: { type: 'resource-node', walkable: true } });

// Automation devices.
const deviceSpecs = {
  sprinkler_totem: ['water_2', 'sun_2'], drip_line: ['soil_2', 'water_2'], seed_slinger: ['soil_3', 'leaf_2'], compost_bin: ['soil_1', 'leaf_1'], scarecrow: ['soil_2', 'petal_2'], bloom_beacon: ['rot_2', 'glow_cyan'],
};
function drawDevice(slug, active) {
  const c = new Canvas(32, 48); const [body, accent] = deviceSpecs[slug];
  c.rect(7, 34, 18, 8, C('soil_1')); c.rect(10, 21, 12, 15, C(body)); c.outline([[10, 21], [22, 21], [22, 36], [10, 36]]); c.rect(12, 24, 8, 3, C(accent));
  if (slug === 'sprinkler_totem') { c.rect(14, 13, 4, 10, C('soil_2')); c.ellipse(16, 12, 6, 3, C(accent)); if (active) { c.line(10, 10, 6, 7, C('water_3')); c.line(22, 10, 26, 7, C('water_3')); } }
  if (slug === 'drip_line') { c.line(3, 28, 29, 28, C(accent), 2); c.set(6, 29, C('water_4')); c.set(16, 29, C('water_4')); c.set(26, 29, C('water_4')); if (active) { for (const x of [6, 16, 26]) { c.set(x, 31, C('water_3')); c.set(x, 33, C('water_4')); } c.set(11, 30, C('water_2')); c.set(21, 30, C('water_2')); } }
  if (slug === 'seed_slinger') { c.rect(13, 14, 6, 8, C('soil_3')); c.ellipse(16, 13, 5, 3, C('leaf_2')); if (active) { c.set(26, 17, C('leaf_4')); c.set(28, 15, C('leaf_3')); } }
  if (slug === 'compost_bin') { c.rect(8, 24, 16, 14, C('soil_2')); c.line(9, 25, 23, 25, C('soil_4'), 2); if (active) { c.circle(16, 30, 3, C('leaf_2')); c.set(15, 29, C('pure_white')); } }
  if (slug === 'scarecrow') { c.line(16, 10, 16, 40, C('soil_2'), 2); c.line(8, 21, 24, 21, C('soil_2'), 2); c.rect(11, 12, 10, 10, C('petal_2')); c.set(14, 16, C('outline_plum')); c.set(18, 16, C('outline_plum')); if (active) { c.line(10, 18, 5, 14, C('soil_2')); c.line(22, 18, 27, 14, C('soil_2')); } }
  if (slug === 'bloom_beacon') { c.circle(16, 18, 8, C(active ? 'glow_cyan' : 'rot_2', active ? 120 : 255)); c.circle(16, 18, 4, C(active ? 'pure_white' : 'amber')); if (active) { for (const [x, y] of [[7, 9], [25, 9], [7, 27], [25, 27]]) sparkle(c, x, y, C('heal_mint')); } } return c;
}
for (const slug of Object.keys(deviceSpecs)) for (const state of ['idle', 'active']) addFrame(`dev_${slug}_${state}`, 'devices', 'devices', drawDevice(slug, state === 'active'), { anchorX: 16, anchorY: 47, collision: { type: 'device', w: 1, h: 1 }, footprint: { tiles: 1 }, tags: ['device', slug, state] });
for (const slug of Object.keys(deviceSpecs)) addAnimation(`dev_${slug}_state`, 'devices', [`dev_${slug}_idle`, `dev_${slug}_active`], 4, null, { loop: true, collision: { type: 'device', w: 1, h: 1 }, footprint: { tiles: 1 } });
for (const f of [1, 2]) { const c = new Canvas(32, 32); c.line(3, 17, 29, 17, C('soil_2'), 3); for (const x of [7, 16, 25]) { c.set(x, 18, C('water_3')); c.set(x, 19 + f, C('water_4')); } addFrame(`dev_drip_line_hose_f${f}`, 'devices', 'devices', c, { anchorX: 16, anchorY: 17, collision: { type: 'hose', w: 1, h: 1 }, tags: ['device', 'drip-line', 'hose', 'animated'] }); }
function drawMini(slug, facing, f, variant = 'empty', grab = false) {
  const c = new Canvas(24, 24); const flip = facing === 'se' ? 1 : -1;
  if (slug === 'harvest_gnome') { c.ellipse(12, 19, 7, 2, C('outline_plum', 90)); c.rect(8, 10, 8, 8, C('petal_2')); c.circle(12, 8, 5, C('cream_3')); c.poly([[7, 6], [12, 1], [18, 6]], C('petal_1')); c.set(10, 8, C('outline_plum')); c.set(14, 8, C('outline_plum')); c.rect(8 + (f % 2) * 2, 18, 4, 3, C('soil_1')); c.rect(14 - (f % 2) * 2, 18, 4, 3, C('soil_1')); if (grab) { c.ellipse(18, 14, 4, 3, C('sun_3')); c.set(19, 12, C('leaf_2')); } }
  else { c.ellipse(12, 18, 9, 3, C('outline_plum', 100)); c.rect(5, 9, 14, 8, C('frost_2')); c.rect(8, 6, 8, 5, C('frost_3')); c.circle(10, 12, 1, C('outline_plum')); c.circle(15, 12, 1, C('outline_plum')); c.rect(f % 2 ? 5 : 4, 17, 15, 3, C('soil_1')); c.set(12, 7, variant === 'loaded' ? C('sun_3') : C('water_2')); if (variant === 'loaded') c.circle(12, 13, 3, C('cream_3')); }
  return c;
}
for (const facing of ['se', 'ne']) { for (let f = 1; f <= 4; f++) addFrame(`dev_harvest_gnome_walk_${facing}_${String(f).padStart(2, '0')}`, 'devices', 'devices', drawMini('harvest_gnome', facing, f), { anchorX: 12, anchorY: 20, direction: facing, timingMs: 125, tags: ['device', 'harvest-gnome', 'walk'] }); for (let gf = 1; gf <= 2; gf++) addFrame(`dev_harvest_gnome_grab_${facing}_${String(gf).padStart(2, '0')}`, 'devices', 'devices', drawMini('harvest_gnome', facing, gf, 'empty', true), { anchorX: 12, anchorY: 20, direction: facing, timingMs: 180, tags: ['device', 'harvest-gnome', 'grab'] }); }
for (const facing of ['se', 'ne']) for (const variant of ['empty', 'loaded']) for (let f = 1; f <= 4; f++) addFrame(`dev_barrow_bot_roll_${facing}_${variant}_${String(f).padStart(2, '0')}`, 'devices', 'devices', drawMini('barrow_bot', facing, f, variant), { anchorX: 12, anchorY: 20, direction: facing, timingMs: 100, tags: ['device', 'barrow-bot', 'roll', variant] });
for (const facing of ['se', 'ne']) {
  addAnimation(`dev_harvest_gnome_walk_${facing}`, 'devices', Array.from({ length: 4 }, (_, i) => `dev_harvest_gnome_walk_${facing}_${String(i + 1).padStart(2, '0')}`), 8, facing, { loop: true });
  addAnimation(`dev_harvest_gnome_grab_${facing}`, 'devices', Array.from({ length: 2 }, (_, i) => `dev_harvest_gnome_grab_${facing}_${String(i + 1).padStart(2, '0')}`), 6, facing, { loop: false });
  for (const variant of ['empty', 'loaded']) addAnimation(`dev_barrow_bot_roll_${facing}_${variant}`, 'devices', Array.from({ length: 4 }, (_, i) => `dev_barrow_bot_roll_${facing}_${variant}_${String(i + 1).padStart(2, '0')}`), 10, facing, { loop: true });
}

// Hazard actors and friendly critters.
function drawAphid(f) { const c = new Canvas(16, 16); c.ellipse(8, 9, 5, 3, C('leaf_1')); c.circle(4 + f, 6, 2, C('leaf_3')); c.set(6, 8, C('outline_plum')); c.set(10, 8, C('outline_plum')); if (f > 2) { c.circle(8, 8, 6, C('alert_red', 100)); c.line(4, 4, 12, 12, C('alert_red')); c.line(12, 4, 4, 12, C('alert_red')); } return c; }
for (let f = 1; f <= 4; f++) addFrame(`haz_aphid_${f <= 2 ? 'crawl' : 'squash'}_${String(f <= 2 ? f : f - 2).padStart(2, '0')}`, 'hazards', 'hazards', drawAphid(f), { anchorX: 8, anchorY: 12, tags: ['hazard', 'aphid', f <= 2 ? 'crawl' : 'squash'] });
function drawCrow(anim, f) { const c = new Canvas(32, 32); const flap = f % 2; if (anim === 'fly') { c.ellipse(16, 17, 5, 4, C('outline_plum')); c.poly([[13, 15], [4, flap ? 8 : 12], [11, 19]], C('rot_2')); c.poly([[19, 15], [28, flap ? 8 : 12], [21, 19]], C('rot_2')); c.set(19, 16, C('sun_3')); } else { c.ellipse(16, 18, 6, 7, C('rot_1')); c.poly([[10, 13], [22, 13], [24, 22], [8, 22]], C('rot_2')); c.poly([[22, 17], [29, 18], [22, 20]], C('sun_2')); c.set(18, 16, C('pure_white')); c.set(19, 16, C('outline_plum')); if (f === 2) c.line(23, 21, 25, 27, C('sun_1')); } return c; }
for (let f = 1; f <= 4; f++) addFrame(`haz_crow_fly_${String(f).padStart(2, '0')}`, 'hazards', 'hazards', drawCrow('fly', f), { anchorX: 16, anchorY: 24, timingMs: 120, tags: ['hazard', 'crow', 'fly'] });
for (let f = 1; f <= 2; f++) addFrame(`haz_crow_peck_${String(f).padStart(2, '0')}`, 'hazards', 'hazards', drawCrow('peck', f), { anchorX: 16, anchorY: 24, timingMs: 180, tags: ['hazard', 'crow', 'peck'] });
for (let f = 1; f <= 2; f++) { const s = new Canvas(16, 8); s.ellipse(8, 4, 7, 2, C('outline_plum', 90)); addFrame(`haz_hail_shadow_${String(f).padStart(2, '0')}`, 'hazards', 'hazards', s, { anchorX: 8, anchorY: 4, tags: ['hazard', 'hail', 'shadow'] }); const h = new Canvas(8, 8); h.poly([[4, 0], [7, 4], [4, 8], [1, 4]], C(f === 1 ? 'frost_4' : 'water_3')); h.outline([[4, 0], [7, 4], [4, 8], [1, 4]]); addFrame(`haz_hailstone_${f === 1 ? 'fall' : 'shatter'}_01`, 'hazards', 'hazards', h, { anchorX: 4, anchorY: 7, tags: ['hazard', 'hail', f === 1 ? 'fall' : 'shatter'] }); }
function drawMole(anim, f) { const c = new Canvas(24, 24); c.ellipse(12, 17, 8, 5, C('soil_2')); c.circle(9, 14, 4, C('soil_3')); c.set(8, 13, C('outline_plum')); c.set(11, 13, C('outline_plum')); c.poly([[18, 17], [23, 19], [18, 20]], C('petal_2')); if (anim === 'emerge') c.rect(4, 20 - f * 3, 16, 4, C('soil_1')); if (anim === 'smug') { c.set(8, 12, C('sun_3')); c.line(15, 13, 19, 11, C('outline_plum')); } return c; }
addFrame('haz_mole_emerge_01', 'hazards', 'hazards', drawMole('emerge', 1), { anchorX: 12, anchorY: 21, tags: ['hazard', 'mole', 'emerge'] }); addFrame('haz_mole_emerge_02', 'hazards', 'hazards', drawMole('emerge', 2), { anchorX: 12, anchorY: 21, tags: ['hazard', 'mole', 'emerge'] }); addFrame('haz_mole_smug_01', 'hazards', 'hazards', drawMole('smug', 1), { anchorX: 12, anchorY: 21, tags: ['hazard', 'mole', 'smug'] });
const drought = new Canvas(24, 24); drought.circle(12, 12, 9, C('sun_2')); drought.line(8, 16, 16, 8, C('alert_red'), 2); drought.set(11, 6, C('sun_4')); addFrame('haz_drought_snap_icon', 'hazards', 'hazards', drought, { anchorX: 12, anchorY: 12, tags: ['hazard', 'drought', 'icon'] });
const rotBloom = new Canvas(32, 32); rotBloom.circle(16, 20, 8, C('rot_3')); for (const [x, y] of [[16, 6], [7, 19], [25, 19], [12, 28], [21, 28]]) rotBloom.set(x, y, C('rot_4')); addFrame('haz_rot_bloom_burst_01', 'hazards', 'hazards', rotBloom, { anchorX: 16, anchorY: 24, tags: ['hazard', 'rot-bloom'] });
function bee(f) { const c = new Canvas(16, 16); c.ellipse(8, 9, 4, 3, C('sun_3')); c.line(5, 7, 11, 7, C('outline_plum')); c.circle(5, 5 + f, 3, C('water_4', 190)); c.circle(11, 5 + (2 - f), 3, C('water_4', 190)); c.set(7, 9, C('outline_plum')); return c; }
for (let f = 1; f <= 2; f++) addFrame(`crit_bee_f${f}`, 'hazards', 'hazards', bee(f), { anchorX: 8, anchorY: 11, tags: ['critter', 'bee', 'animated'] });
for (let f = 1; f <= 2; f++) { const c = new Canvas(8, 8); c.poly([[1, 4], [4, 1 + f], [7, 4], [4, 7 - f]], C('leaf_3')); c.set(4, 4, C('sun_3')); addFrame(`crit_puffbean_seed_f${f}`, 'hazards', 'hazards', c, { anchorX: 4, anchorY: 7, tags: ['critter', 'puffbean-seed', 'animated'] }); }
addAnimation('haz_aphid_crawl', 'hazards', ['haz_aphid_crawl_01', 'haz_aphid_crawl_02'], 8, null, { loop: true });
addAnimation('haz_aphid_squash', 'hazards', ['haz_aphid_squash_01', 'haz_aphid_squash_02'], 12, null, { loop: false });
addAnimation('haz_crow_fly', 'hazards', frameNameList('haz_crow_fly', 4), 8, null, { loop: true });
addAnimation('haz_crow_peck', 'hazards', frameNameList('haz_crow_peck', 2), 6, null, { loop: true });
addAnimation('haz_mole_emerge', 'hazards', ['haz_mole_emerge_01', 'haz_mole_emerge_02'], 8, null, { loop: false });
addAnimation('crit_bee', 'hazards', ['crit_bee_f1', 'crit_bee_f2'], 8, null, { loop: true });
addAnimation('crit_puffbean_seed', 'hazards', ['crit_puffbean_seed_f1', 'crit_puffbean_seed_f2'], 8, null, { loop: true });

// Icons are intentionally drawn, never substituted with font glyphs.
const cardSlugs = ['long_arms', 'deep_roots', 'big_can', 'swift_boots', 'rich_compost', 'thrifty_pockets', 'morning_dew', 'green_fingers', 'pocket_sprinkler', 'shoo', 'chain_harvest', 'golden_hour', 'mulch_layer', 'bee_line', 'overplanter', 'twin_seeds', 'storm_cellar', 'bloom_bank', 'photosynthesis_overdrive', 'gnome_union', 'perennial_pact', 'rot_alchemy', 'symphony_of_chimes', 'second_wind', 'crown_of_seasons', 'world_tree_seed'];
function drawIcon(slug, index, type = 'card') {
  const c = new Canvas(24, 24); const colors = ['leaf_2', 'water_2', 'sun_2', 'petal_2']; const base = colors[index % colors.length];
  c.circle(12, 12, 10, C('outline_plum')); c.circle(12, 12, 8, C(base));
  if (slug.includes('arms') || slug.includes('boots') || slug.includes('fingers')) { c.line(5, 15, 18, 7, C('cream_4'), 2); c.circle(6, 16, 2, C('cream_4')); c.circle(19, 6, 2, C('cream_4')); }
  else if (slug.includes('roots') || slug.includes('compost') || slug.includes('mulch') || slug.includes('perennial')) { c.line(12, 6, 12, 16, C('leaf_4'), 2); c.line(12, 14, 7, 19, C('leaf_3')); c.line(12, 14, 17, 19, C('leaf_3')); }
  else if (slug.includes('water') || slug.includes('dew') || slug.includes('sprinkler')) { c.poly([[12, 5], [17, 12], [12, 19], [7, 12]], C('water_4')); c.set(12, 10, C('glow_cyan')); }
  else if (slug.includes('hour') || slug.includes('golden') || slug.includes('crown') || slug.includes('sun')) { c.circle(12, 12, 4, C('sun_3')); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.set(12 + Math.round(Math.cos(a) * 7), 12 + Math.round(Math.sin(a) * 7), C('sun_4')); } }
  else if (slug.includes('bee') || slug.includes('chime') || slug.includes('union')) { c.circle(12, 12, 4, C('sun_3')); c.line(8, 10, 16, 10, C('outline_plum')); c.line(8, 14, 16, 14, C('outline_plum')); c.ellipse(8, 8, 3, 2, C('water_4')); c.ellipse(16, 8, 3, 2, C('water_4')); }
  else if (slug.includes('rot') || slug.includes('overplanter')) { c.circle(12, 13, 5, C('rot_3')); c.line(12, 5, 12, 10, C('rot_4'), 2); c.set(8, 12, C('alert_red')); }
  else if (slug.includes('seed') || slug.includes('pact')) { c.ellipse(12, 14, 5, 7, C('leaf_3')); c.line(12, 8, 12, 5, C('leaf_4')); c.line(12, 6, 8, 4, C('leaf_4')); }
  else if (slug.includes('harvest') || slug.includes('chain') || slug.includes('bank')) { c.circle(12, 12, 5, C('bloom_pink')); c.set(12, 8, C('sun_4')); c.set(16, 12, C('pure_white')); c.set(12, 16, C('sun_3')); }
  else if (slug.includes('wind') || slug.includes('storm') || slug.includes('defense') || slug === 'shoo') { c.line(6, 17, 18, 7, C('cream_4'), 2); c.line(6, 7, 18, 17, C('cream_4'), 2); c.circle(12, 12, 2, C('heal_mint')); }
  else { c.circle(12, 12, 4, C('cream_4')); c.set(11, 11, C('outline_plum')); c.set(14, 11, C('outline_plum')); }
  return c;
}
for (let i = 0; i < cardSlugs.length; i++) addFrame(`icon_card_${cardSlugs[i]}`, 'icons', 'icons', drawIcon(cardSlugs[i], i), { anchorX: 12, anchorY: 12, tags: ['icon', 'card', cardSlugs[i]] });
for (let i = 0; i < Object.keys(deviceSpecs).length + 2; i++) { const slug = [...Object.keys(deviceSpecs), 'harvest_gnome', 'barrow_bot'][i]; addFrame(`icon_device_${slug}`, 'icons', 'icons', drawIcon(slug, i, 'device'), { anchorX: 12, anchorY: 12, tags: ['icon', 'device', slug] }); }
for (let i = 0; i < plantSpecs.length; i++) { const c = drawPlant(plantSpecs[i], 's2'); const ic = new Canvas(24, 24); ic.blit(c, -4, -17); addFrame(`icon_seed_${plantSpecs[i].slug}`, 'icons', 'icons', ic, { anchorX: 12, anchorY: 12, tags: ['icon', 'seed', plantSpecs[i].slug] }); }
for (const [slug, size] of [['bloom', 24], ['amber', 24], ['bloom', 16], ['amber', 16]]) { const c = new Canvas(size, size); const r = Math.floor(size * 0.34); c.circle(size / 2, size / 2, r, C(slug === 'bloom' ? 'bloom_pink' : 'amber')); for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; c.circle(size / 2 + Math.round(Math.cos(a) * r * 0.55), size / 2 + Math.round(Math.sin(a) * r * 0.55), Math.max(1, Math.floor(size / 10)), C(slug === 'bloom' ? 'petal_4' : 'sun_4')); } c.outline([[size / 2, size * 0.12], [size * 0.82, size / 2], [size / 2, size * 0.88], [size * 0.18, size / 2]]); addFrame(`icon_currency_${slug}_${size}`, 'icons', 'icons', c, { anchorX: size / 2, anchorY: size / 2, tags: ['icon', 'currency', slug, `${size}px`] }); }
const emoteSlugs = ['alert', 'thirst', 'bloom', 'panic', 'bee', 'thumbs_up', 'run', 'celebrate'];
for (let i = 0; i < emoteSlugs.length; i++) { const c = new Canvas(16, 16); const slug = emoteSlugs[i]; if (slug === 'alert' || slug === 'panic') { c.poly([[8, 1], [15, 14], [1, 14]], C(slug === 'alert' ? 'sun_3' : 'alert_red')); c.set(7, 6, C('outline_plum')); c.rect(7, 9, 2, 3, C('outline_plum')); } else if (slug === 'thirst') { c.poly([[8, 1], [13, 7], [8, 14], [3, 7]], C('water_3')); } else if (slug === 'bloom') { c.circle(8, 8, 5, C('bloom_pink')); for (const [x, y] of [[8, 1], [14, 8], [8, 15], [2, 8]]) c.set(x, y, C('petal_4')); } else if (slug === 'bee') { c.circle(8, 8, 4, C('sun_3')); c.line(5, 7, 11, 7, C('outline_plum')); c.ellipse(4, 5, 3, 2, C('water_4')); c.ellipse(12, 5, 3, 2, C('water_4')); } else if (slug === 'thumbs_up') { c.rect(6, 6, 5, 8, C('cream_3')); c.rect(10, 3, 4, 8, C('cream_4')); c.set(13, 2, C('cream_4')); } else if (slug === 'run') { c.line(5, 13, 11, 6, C('cream_4'), 2); c.line(11, 6, 14, 11, C('cream_4'), 2); c.line(11, 9, 5, 9, C('cream_4'), 2); } else { for (const [x, y] of [[8, 2], [8, 14], [2, 8], [14, 8]]) sparkle(c, x, y, C('sun_4')); c.circle(8, 8, 3, C('bloom_pink')); } addFrame(`emote_${slug}`, 'icons', 'icons', c, { anchorX: 8, anchorY: 8, tags: ['icon', 'emote', slug] }); }
for (const slug of ['water', 'plant', 'harvest', 'shovel']) { const c = new Canvas(24, 24); c.circle(12, 12, 9, C('cream_4', 100)); if (slug === 'water') { c.poly([[12, 4], [17, 11], [12, 18], [7, 11]], C('water_3')); } if (slug === 'plant') { c.ellipse(12, 14, 4, 6, C('leaf_2')); c.line(12, 8, 12, 13, C('leaf_4')); } if (slug === 'harvest') { c.circle(12, 13, 5, C('sun_3')); c.line(12, 5, 12, 9, C('leaf_2'), 2); } if (slug === 'shovel') { c.line(8, 5, 17, 18, C('soil_3'), 2); c.poly([[13, 16], [19, 18], [16, 21], [11, 19]], C('soil_2')); } c.outline([[3, 12], [12, 3], [21, 12], [12, 21]]); addFrame(`ui_cursor_${slug}`, 'ui', 'ui', c, { anchorX: 12, anchorY: 12, tags: ['cursor', slug] }); }
const statusIcons = ['thirst', 'wilt', 'rot', 'vitality', 'hazard', 'rescue', 'automation', 'targeting'];
for (let i = 0; i < statusIcons.length; i++) {
  const slug = statusIcons[i]; const c = new Canvas(24, 24); c.circle(12, 12, 10, C('outline_plum')); c.circle(12, 12, 8, C(i % 2 ? 'petal_2' : 'water_2'));
  if (slug === 'thirst') c.poly([[12, 4], [17, 12], [12, 19], [7, 12]], C('water_4'));
  if (slug === 'wilt') { c.line(12, 5, 10, 18, C('leaf_1'), 2); c.poly([[11, 12], [5, 9], [7, 15]], C('leaf_2')); c.poly([[11, 15], [18, 12], [18, 17]], C('leaf_1')); }
  if (slug === 'rot') { c.circle(12, 14, 5, C('rot_3')); c.line(12, 5, 12, 10, C('rot_4'), 2); c.set(9, 13, C('alert_red')); }
  if (slug === 'vitality') { c.poly([[12, 4], [18, 9], [16, 18], [12, 21], [8, 18], [6, 9]], C('leaf_3')); c.line(12, 7, 12, 18, C('leaf_0')); }
  if (slug === 'hazard') { c.poly([[12, 4], [20, 19], [4, 19]], C('alert_red')); c.rect(11, 9, 2, 6, C('cream_4')); c.set(11, 17, C('cream_4')); }
  if (slug === 'rescue') { c.circle(12, 12, 5, C('heal_mint')); c.line(7, 12, 17, 12, C('outline_plum'), 2); c.line(12, 7, 12, 17, C('outline_plum'), 2); }
  if (slug === 'automation') { c.circle(12, 12, 6, C('soil_3')); c.circle(12, 12, 2, C('glow_cyan')); for (let a = 0; a < 4; a++) c.set(12 + (a % 2 ? 7 : -7), 12 + (a < 2 ? -7 : 7), C('sun_3')); }
  if (slug === 'targeting') { c.line(5, 12, 19, 12, C('pure_white')); c.line(12, 5, 12, 19, C('pure_white')); c.circle(12, 12, 5, C('pure_white', 0)); c.outline([[5, 5], [9, 5], [9, 7], [7, 7], [7, 9], [5, 9]]); c.outline([[19, 5], [15, 5], [15, 7], [17, 7], [17, 9], [19, 9]]); }
  addFrame(`icon_status_${slug}`, 'icons', 'icons', c, { anchorX: 12, anchorY: 12, tags: ['icon', 'status', slug] });
}

// UI chrome: all artwork is blank of text so the renderer can localize labels.
function uiFrame(name, draw, w = 48, h = 48, tags = []) { const c = new Canvas(w, h); draw(c); return addFrame(`ui_${name}`, 'ui', 'ui', c, { anchorX: Math.floor(w / 2), anchorY: Math.floor(h / 2), tags: ['ui', ...tags] }); }
uiFrame('panel_9slice', c => { c.rect(0, 0, 48, 48, C('cream_0')); c.rect(3, 3, 42, 42, C('cream_3')); c.rect(6, 6, 36, 36, C('cream_4')); c.outline([[0, 0], [48, 0], [48, 48], [0, 48]], C('outline_plum'), 2); for (const [x, y] of [[4, 4], [43, 4], [4, 43], [43, 43]]) c.set(x, y, C('sun_3')); }, 48, 48, ['panel', '9-slice']);
for (const state of ['normal', 'pressed']) uiFrame(`button_${state}`, c => { c.rect(2, 4, 44, 40, C(state === 'pressed' ? 'cream_2' : 'cream_3')); c.rect(5, 7, 38, 32, C(state === 'pressed' ? 'cream_3' : 'cream_4')); c.outline([[2, 4], [46, 4], [46, 44], [2, 44]], C('outline_plum'), 2); if (state === 'pressed') c.line(8, 37, 40, 37, C('soil_2')); }, 48, 48, ['button', state]);
for (const state of ['empty', 'selected', 'locked', 'danger']) uiFrame(`slot_${state}`, c => { c.rect(3, 3, 42, 42, C(state === 'danger' ? 'petal_1' : state === 'locked' ? 'soil_2' : 'cream_1')); c.rect(6, 6, 36, 36, C(state === 'selected' ? 'sun_3' : 'cream_4')); c.outline([[3, 3], [45, 3], [45, 45], [3, 45]], C(state === 'danger' ? 'alert_red' : 'outline_plum'), 2); if (state === 'locked') { c.rect(18, 19, 12, 11, C('outline_plum')); c.rect(20, 15, 8, 8, C('outline_plum')); } }, 48, 48, ['slot', state]);
for (const [rarity, border] of [['common', 'leaf_2'], ['rare', 'water_2'], ['epic', 'sun_2'], ['legendary', 'petal_2']]) {
  const c = new Canvas(96, 128); c.rect(0, 0, 96, 128, C('outline_plum')); c.rect(3, 3, 90, 122, C(border)); c.rect(7, 7, 82, 114, C('cream_4')); c.rect(10, 10, 76, 8, C(border)); c.rect(10, 110, 76, 8, C(border)); for (const [x, y] of [[7, 7], [89, 7], [7, 121], [89, 121]]) c.circle(x, y, 3, C('sun_3')); addFrame(`ui_card_frame_${rarity}`, 'ui', 'ui', c, { anchorX: 48, anchorY: 127, tags: ['ui', 'card-frame', 'rarity', rarity] });
}
const target = new Canvas(32, 32); target.line(4, 16, 12, 16, C('pure_white')); target.line(20, 16, 28, 16, C('pure_white')); target.line(16, 4, 16, 12, C('pure_white')); target.line(16, 20, 16, 28, C('pure_white')); target.circle(16, 16, 5, C('heal_mint', 150)); addFrame('ui_target_marker', 'ui', 'ui', target, { anchorX: 16, anchorY: 16, tags: ['ui', 'targeting', 'selection'] });
for (const side of ['left', 'mid', 'right']) uiFrame(`quota_bar_${side}`, c => { c.rect(side === 'left' ? 4 : 0, 16, side === 'mid' ? 48 : 44, 16, C('soil_0')); c.rect(side === 'left' ? 7 : 3, 19, side === 'mid' ? 42 : 38, 10, C('leaf_1')); c.line(7, 20, 41, 20, C('leaf_3')); }, 48, 48, ['quota', side]);
for (let f = 1; f <= 4; f++) uiFrame(`quota_shimmer_f${f}`, c => { c.set(8 + f * 6, 23, C('pure_white')); c.set(9 + f * 6, 23, C('sun_4')); }, 48, 48, ['quota', 'shimmer', 'animated']);
for (const state of ['full', 'amber', 'red']) uiFrame(`vitality_leaf_${state}`, c => { c.poly([[24, 8], [32, 16], [24, 30], [16, 16]], C(state === 'full' ? 'leaf_3' : state === 'amber' ? 'sun_3' : 'alert_red')); c.line(24, 10, 24, 27, C('leaf_0')); }, 48, 48, ['vitality', state]);
for (let i = 1; i <= 6; i++) uiFrame(`hazard_forecast_${i}`, c => { c.circle(24, 24, 14, C(i % 2 ? 'sun_2' : 'rot_2')); c.set(24, 17, C('cream_4')); c.line(24, 21, 24, 30, C('outline_plum'), 2); }, 48, 48, ['hazard-forecast', String(i)]);
uiFrame('droplet_arrow', c => { c.poly([[24, 6], [36, 24], [24, 42], [12, 24]], C('water_3')); c.line(24, 14, 24, 33, C('water_0'), 2); }, 48, 48, ['off-screen', 'warning']);
uiFrame('room_code_plaque', c => { c.rect(3, 12, 42, 24, C('soil_2')); c.rect(7, 16, 34, 16, C('cream_4')); c.outline([[3, 12], [45, 12], [45, 36], [3, 36]], C('outline_plum'), 2); for (let x = 12; x < 36; x += 7) c.rect(x, 22, 3, 3, C('bloom_pink')); }, 48, 48, ['room', 'code']);
for (let f = 1; f <= 3; f++) uiFrame(`festival_bell_f${f}`, c => { c.rect(19, 12, 10, 22, C('sun_2')); c.ellipse(24, 35, 10, 5, C('sun_3')); c.set(24 + (f === 2 ? 3 : f === 3 ? -3 : 0), 40, C('outline_plum')); c.line(14, 18, 34, 18, C('sun_4')); }, 48, 48, ['festival-bell', 'animated']);
for (const size of ['mobile', 'compact', 'number_backplate', 'badge', 'generation_frame', 'reward_frame', 'room_code_ornament', 'cursor_focus']) uiFrame(size, c => { c.rect(4, 4, 40, 40, C('cream_3')); c.outline([[4, 4], [44, 4], [44, 44], [4, 44]], C('outline_plum'), 2); c.set(12, 12, C('sun_3')); c.set(36, 36, C('bloom_pink')); }, 48, 48, ['chrome', size]);
addAnimation('ui_quota_shimmer', 'ui', [1, 2, 3, 4].map(f => `ui_quota_shimmer_f${f}`), 12, null, { loop: true });
addAnimation('ui_festival_bell', 'ui', [1, 2, 3].map(f => `ui_festival_bell_f${f}`), 8, null, { loop: false });

// VFX exact frame budget from ART_DIRECTION §9.
const vfxCounts = { petal_fountain: 6, droplet_splash: 4, water_arc: 4, soil_darken_stain: 1, mature_sparkle: 4, stage_up_leaf_ring: 4, rescue_phew: 4, rot_burst: 6, compost_chomp_dust: 4, beacon_pulse: 6, bell_shockwave: 4, zzz_bubble: 2, thirst_droplet_bubble: 2, wilt_exclamation_bubble: 2, heat_shimmer: 3, breath_fog: 2, confetti: 4 };
function drawVfx(slug, f) {
  const size = slug === 'beacon_pulse' ? 64 : 32; const c = new Canvas(size, size); const cx = size / 2, cy = size / 2; const p = Math.max(1, f);
  if (slug === 'petal_fountain' || slug === 'confetti') { for (let i = 0; i < 7; i++) { const x = (i * 7 + f * 4) % (size - 4) + 2, y = size - 5 - ((i * 5 + f * 6) % (size - 8)); c.set(x, y, C(i % 2 ? 'petal_3' : 'bloom_pink')); c.set(x + 1, y - 1, C(i % 2 ? 'sun_3' : 'pure_white')); } }
  else if (slug === 'droplet_splash' || slug === 'water_arc' || slug === 'thirst_droplet_bubble') { c.poly([[cx, 4], [cx + 6, 14], [cx, 23], [cx - 6, 14]], C('water_3')); c.set(cx - 2 + f, 14, C('water_4')); c.set(cx + 5, 20 - f, C('glow_cyan')); }
  else if (slug === 'soil_darken_stain') { c.ellipse(16, 22, 10, 4, C('soil_0', 170)); }
  else if (slug === 'mature_sparkle' || slug === 'stage_up_leaf_ring') { const r = 5 + f * 2; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; sparkle(c, cx + Math.round(Math.cos(a) * r), cy + Math.round(Math.sin(a) * r), C(i % 2 ? 'sun_4' : 'heal_mint')); } }
  else if (slug === 'rescue_phew') { c.circle(16, 18, 7, C('heal_mint', 120)); c.set(12, 17, C('outline_plum')); c.set(19, 17, C('outline_plum')); c.line(14, 22, 18, 22, C('outline_plum')); c.set(22 + f, 8, C('water_3')); }
  else if (slug === 'rot_burst') { c.circle(16, 19, 4 + f, C('rot_3', 110)); for (const [x, y] of [[6, 8], [25, 7], [7, 28], [26, 28], [16, 5]]) c.set(x + (f % 2), y, C('rot_4')); }
  else if (slug === 'compost_chomp_dust') { for (let i = 0; i < 6; i++) c.set(5 + i * 4, 24 - ((i + f) % 3) * 3, C(i % 2 ? 'soil_3' : 'leaf_3')); }
  else if (slug === 'beacon_pulse') { c.circle(cx, cy, 8 + f * 4, C('heal_mint', 80)); c.circle(cx, cy, 5 + f * 2, C('glow_cyan', 80)); }
  else if (slug === 'bell_shockwave') { c.circle(cx, cy, 5 + f * 3, C('sun_3', 90)); c.circle(cx, cy, 3 + f * 2, C('sun_4', 120)); }
  else if (slug === 'zzz_bubble') { c.set(8, 18 - f * 3, C('water_3')); c.set(14, 12 - f * 2, C('water_3')); c.set(21, 7 - f, C('water_3')); }
  else if (slug === 'wilt_exclamation_bubble') { const o = f === 2 ? -1 : 0; c.circle(16, 13 + o, 7, C('cream_4')); c.rect(15, 8 + o, 2, 7, C('alert_red')); c.set(15, 18 + o, C('alert_red')); if (f === 2) { c.set(17, 18 + o, C('alert_red')); } }
  else if (slug === 'heat_shimmer') { c.line(8 + f * 2, 26, 10 + f * 2, 11, C('sun_4', 120), 2); c.line(18, 27, 20, 10 + f, C('sun_3', 120), 2); }
  else if (slug === 'breath_fog') { c.ellipse(15 + f * 2, 18 - f * 2, 7, 4, C('frost_4', 120)); c.ellipse(22 + f, 13 - f, 4, 3, C('frost_3', 90)); }
  return c;
}
for (const [slug, count] of Object.entries(vfxCounts)) for (let f = 1; f <= count; f++) addFrame(`vfx_${slug}_f${f}`, 'vfx', 'vfx', drawVfx(slug, f), { anchorX: Math.floor((slug === 'beacon_pulse' ? 64 : 32) / 2), anchorY: Math.floor((slug === 'beacon_pulse' ? 64 : 32) / 2), timingMs: 83, tags: ['vfx', slug, 'animated'] });
for (const [slug, count] of Object.entries(vfxCounts)) addAnimation(`vfx_${slug}`, 'vfx', Array.from({ length: count }, (_, i) => `vfx_${slug}_f${i + 1}`), 12, null, { loop: false });

// Brand/app-icon family: a crisp mark that can sit over the generated key art.
function drawBrand(size) {
  const c = new Canvas(size, size, C('night_indigo'));
  const s = size / 32;
  const q = n => n * s;
  c.circle(q(16), q(17), q(11), C('outline_plum'));
  c.circle(q(16), q(17), q(9), C('cream_3'));
  c.poly([[q(5), q(12)], [q(27), q(12)], [q(24), q(17)], [q(8), q(17)]], C('soil_3'));
  c.outline([[q(5), q(12)], [q(27), q(12)], [q(24), q(17)], [q(8), q(17)]], C('outline_plum'), Math.max(1, Math.round(s)));
  c.poly([[q(13), q(9)], [q(16), q(3)], [q(20), q(9)], [q(18), q(12)], [q(14), q(12)]], C('leaf_2'));
  c.outline([[q(13), q(9)], [q(16), q(3)], [q(20), q(9)], [q(18), q(12)], [q(14), q(12)]], C('outline_plum'), Math.max(1, Math.round(s)));
  c.set(q(13), q(18), C('outline_plum')); c.set(q(19), q(18), C('outline_plum'));
  c.line(q(14), q(22), q(18), q(22), C('petal_1'), Math.max(1, Math.round(s / 2)));
  c.ellipse(q(25), q(22), q(4), q(3), C('sun_2')); c.outline([[q(21), q(20)], [q(28), q(20)], [q(29), q(25)], [q(22), q(25)]], C('outline_plum'), Math.max(1, Math.round(s)));
  c.line(q(28), q(21), q(31), q(17), C('sun_0'), Math.max(1, Math.round(s / 2)));
  return c;
}
for (const size of [16, 32, 64, 180, 512]) addFrame(`app_icon_${size}`, 'brand', 'brand', drawBrand(size), { anchorX: Math.floor(size / 2), anchorY: Math.floor(size / 2), tags: ['brand', 'app-icon', `${size}px`] });
const titleMark = new Canvas(256, 64);
titleMark.blit(drawBrand(64), 0, 0);
titleMark.blit(drawBrand(48), 77, 8);
titleMark.blit(drawBrand(48), 131, 8);
titleMark.blit(drawBrand(48), 185, 8);
titleMark.line(71, 54, 190, 54, C('sun_3'), 2);
addFrame('title_mark_ornament', 'brand', 'brand', titleMark, { anchorX: 128, anchorY: 56, tags: ['brand', 'title-treatment', 'ornament', 'no-text'] });

// Player palette-swap spec is machine-readable even though only P1 is authored.
const outfitIndexSwap = { sourceRamp: 'petal', outfitIndices: ['petal_0', 'petal_1', 'petal_2', 'petal_3', 'petal_4'], player2: 'water', player3: 'sun', player4: 'rot', authoredFacing: ['se', 'ne'], mirrorFacing: { sw: 'se-horizontal-mirror', nw: 'ne-horizontal-mirror' } };

// Deterministic atlas packing, 1 px padding, no rotation, fixed POT canvas.
function packAtlas(atlasName, list) {
  const c = new Canvas(1024, 1024);
  const metaFrames = {};
  let x = 1, y = 1, rowH = 0;
  for (const f of list.slice().sort((a, b) => a.name.localeCompare(b.name))) {
    if (x + f.w + 1 > 1024) { x = 1; y += rowH + 1; rowH = 0; }
    if (y + f.h + 1 > 1024) throw new Error(`Atlas overflow: ${atlasName} at ${f.name}`);
    c.blit(f.canvas, x, y);
    metaFrames[f.name] = { frame: { x, y, w: f.w, h: f.h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: f.w, h: f.h }, sourceSize: { w: f.w, h: f.h }, pivot: { x: f.anchorX / f.w, y: f.anchorY / f.h }, anchorX: f.anchorX, anchorY: f.anchorY, collision: f.collision, footprint: f.footprint, tags: f.tags, direction: f.direction, timingMs: f.timingMs };
    x += f.w + 1; rowH = Math.max(rowH, f.h);
  }
  const meta = { frames: metaFrames, meta: { app: 'Plantboy Asset Forge', version: VERSION, image: `${atlasName}.png`, format: 'RGBA PNG-32', size: { w: 1024, h: 1024 }, scale: '1', filter: 'nearest', padding: 1, allowRotation: false, palette: 'Plantboy 48' }, animations: {} };
  for (const [name, anim] of Object.entries(animations)) if (anim.atlas === atlasName) meta.animations[name] = anim;
  writePng(path.join(ATLAS, `${atlasName}.png`), c);
  fs.writeFileSync(path.join(ATLAS, `${atlasName}.json`), JSON.stringify(meta, null, 2) + '\n');
  fs.copyFileSync(path.join(ATLAS, `${atlasName}.png`), path.join(PUBLIC, 'atlases', `${atlasName}.png`));
  fs.copyFileSync(path.join(ATLAS, `${atlasName}.json`), path.join(PUBLIC, 'atlases', `${atlasName}.json`));
  const publicSpriteDir = path.join(PUBLIC, 'sprites');
  for (const f of list) {
    const out = path.join(publicSpriteDir, f.category);
    fs.mkdirSync(out, { recursive: true });
    fs.copyFileSync(path.join(SRC, f.category, `${f.name}.png`), path.join(out, `${f.name}.png`));
    if (f.category === 'brand') {
      fs.mkdirSync(path.join(PUBLIC, 'brand'), { recursive: true });
      fs.copyFileSync(path.join(SRC, f.category, `${f.name}.png`), path.join(PUBLIC, 'brand', `${f.name}.png`));
    }
  }
  return { name: atlasName, frameCount: list.length, file: `art/atlas/${atlasName}.png`, json: `art/atlas/${atlasName}.json`, size: [1024, 1024] };
}

// Frame-diff gate: a multi-frame animation whose consecutive frames are
// pixel-identical is a frozen animation — the exact bug that shipped the
// static character actions. Fail the build loudly instead of shipping it.
const frameByName = new Map(frames.map((f) => [f.name, f]));
const staticPairs = [];
for (const [animName, anim] of Object.entries(animations)) {
  for (let i = 0; i + 1 < anim.frames.length; i++) {
    const a = frameByName.get(anim.frames[i]);
    const b = frameByName.get(anim.frames[i + 1]);
    if (!a || !b) continue; // missing frames fail later in the runtime manifest builder
    if (a.w === b.w && a.h === b.h && Buffer.compare(Buffer.from(a.canvas.data), Buffer.from(b.canvas.data)) === 0) {
      staticPairs.push(`${animName}: ${anim.frames[i]} == ${anim.frames[i + 1]}`);
    }
  }
}
if (staticPairs.length) {
  for (const pair of staticPairs) console.error(`FRAME-DIFF GATE: consecutive frames are pixel-identical -> ${pair}`);
  throw new Error(`Frame-diff gate failed: ${staticPairs.length} consecutive pixel-identical frame pair(s). Every multi-frame animation must visibly animate; fix the draw functions or the authored overrides.`);
}

const atlasSummaries = [];
for (const [atlasName, list] of groups.entries()) atlasSummaries.push(packAtlas(atlasName, list));

// Contact sheets: one image per category for quick art direction review.
function contactSheet(name, list, cell = 64, cols = 16) {
  const rows = Math.max(1, Math.ceil(list.length / cols)); const c = new Canvas(cols * cell, rows * cell, C('night_indigo'));
  list.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((f, i) => {
    const ox = (i % cols) * cell, oy = Math.floor(i / cols) * cell;
    c.rect(ox, oy, cell, cell, C('night_indigo'));
    const scale = Math.max(1, Math.floor(Math.min((cell - 8) / f.w, (cell - 8) / f.h)));
    const dw = f.w * scale, dh = f.h * scale;
    c.blit(f.canvas, ox + Math.floor((cell - dw) / 2), oy + Math.floor((cell - dh) / 2), scale);
    c.rect(ox, oy, cell, 2, C(['leaf_2', 'water_2', 'sun_2', 'petal_2'][i % 4]));
  });
  writePng(path.join(CONTACT, `${name}.png`), c);
  return `art/contact-sheets/${name}.png`;
}
const contactSheets = [];
for (const [atlasName, list] of groups.entries()) contactSheets.push(contactSheet(atlasName, list));

// Frozen palette files.
fs.writeFileSync(path.join(PALETTE, 'plantboy48.hex'), paletteEntries.map(([name, hex]) => `${hex} ${name}`).join('\n') + '\n');
fs.writeFileSync(path.join(PALETTE, 'plantboy48.gpl'), [
  'GIMP Palette', 'Name: Plantboy 48', 'Columns: 8', '# Original project palette — 48 colors', ...paletteEntries.map(([name, hex]) => `${hex.slice(1, 3)} ${hex.slice(3, 5)} ${hex.slice(5, 7)}\t${name}`), '',
].join('\n'));

// Machine-readable project manifest. It includes every native frame and keeps the
// two AI-generated reference/key-art sources separate from gameplay atlases.
const assetEntries = {};
for (const f of frames) assetEntries[f.name] = { original: true, category: f.category, atlas: f.atlas, path: f.path, dimensions: [f.w, f.h], anchor: [f.anchorX, f.anchorY], direction: f.direction, timingMs: f.timingMs, collision: f.collision, footprint: f.footprint, tags: f.tags, generation: f.authored ? 'externally authored pixel art conformed by bin/conform-authored-art.mjs (override in art/src-authored)' : 'deterministic native pixel pass derived from the imagegen Plantboy look-lock' };
assetEntries.plantboy_style_lock = { original: true, category: 'reference', path: 'art/reference/plantboy_style_lock.png', generation: 'OpenAI imagegen built-in tool', purpose: 'approved look-lock reference' };
assetEntries.plantboy_key_art = { original: true, category: 'brand', path: 'public/assets/brand/plantboy_key_art.webp', generation: 'OpenAI imagegen built-in tool', dimensions: [1774, 887], format: 'WebP', purpose: 'website key art; no gameplay import' };
assetEntries.plantboy_key_art_source = { original: true, category: 'reference', path: 'art/reference/plantboy_key_art_source.png', generation: 'OpenAI imagegen built-in tool', purpose: 'lossless source retained for future crops; no gameplay import' };
const counts = {};
for (const f of frames) counts[f.category] = (counts[f.category] || 0) + 1;
const manifest = {
  assetVersion: VERSION,
  project: 'Plantboy',
  originalProjectAssets: true,
  copyright: 'All generated and forged assets are original for Plantboy. No third-party characters, logos, text, or copyrighted material are included.',
  sourceReference: 'art/reference/plantboy_style_lock.png',
  generation: { tool: 'OpenAI built-in imagegen + deterministic pixel forge', sourcePromptRole: 'cohesive style lock and key-art reference', nativePass: 'art/tools/build_assets.js' },
  geometry: { projection: 'top-down isometric 2:1', groundTile: [32, 32], groundDiamond: [32, 16], elevationStep: 8, sprite: [32, 48], character: [32, 48], structure: [64, 64], worldTree: [64, 96], icon: [24, 24], emote: [16, 16], vfx: [32, 32], beaconPulse: [64, 64], anchors: { tile: [16, 31], sprite: [16, 47], structure: [32, 63] }, zoom: [2, 3, 4], filter: 'nearest-neighbor' },
  palette: { name: 'Plantboy 48', count: 48, gpl: 'art/palette/plantboy48.gpl', hex: 'art/palette/plantboy48.hex', lighting: 'NW top-left 45 degrees', outline: '#2b1b33' },
  counts: { nativeFrames: frames.length, ...counts, atlases: atlasSummaries.length, contactSheets: contactSheets.length },
  artDirectionBudget: { character: 80, universal: 34, plantsCore: 87, biomeCore: 78, devicesCore: 34, hazardsCore: 22, iconsUiCore: 86, vfx: 62, statedTotal: 483, extensions: 'seed/empowered/damaged plant states, explicit produce busts, weather/height/spawn overlays, and additional device mini frames are included as additive integration assets' },
  atlases: atlasSummaries,
  animations,
  playerPaletteSwaps: outfitIndexSwap,
  assets: assetEntries,
  contactSheets,
  constraints: { transparent: 'native frames are transparent RGBA PNG-32; shadows are separate', pixelAccuracy: 'no anti-aliasing; integer/native coordinates only', text: 'no text is baked into gameplay/UI art', runtime: 'renderer should use nearest-neighbor at integer zooms and z-sort by anchor sy' },
  integrationNotes: ['Author SE and NE facings; mirror for SW/NW at runtime.', 'Player 2/3/4 outfit ramps are index swaps described in playerPaletteSwaps.', 'Use frame anchors from atlas JSON; collision and footprint are data, not baked pixels.', 'Use WebP key art only for non-pixel presentation surfaces; keep gameplay sprites as PNG.', 'Externally-authored frames dropped into art/src-authored/<category>/<frame>.png (conformed via bin/conform-authored-art.mjs) override the procedural draw at build time; see ART_IMPORT.md.'],
};
fs.writeFileSync(path.join(ROOT, 'ASSET_MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log(JSON.stringify({ version: VERSION, frames: frames.length, authoredOverrides: authoredCount, counts, atlases: atlasSummaries.map(a => `${a.name}:${a.frameCount}`), contacts: contactSheets.length }, null, 2));
