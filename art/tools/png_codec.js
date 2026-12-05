'use strict';

/*
 * Minimal dependency-free PNG codec for the Plantboy art pipeline.
 *
 * decodePng: reads 8-bit-per-channel PNGs (color types 0/2/4/6) plus indexed
 * PNGs (color type 3 at bit depths 1/2/4/8, with optional tRNS) into flat RGBA.
 * Interlaced (Adam7) and 16-bit images are rejected with actionable errors —
 * re-export those as plain 8-bit non-interlaced PNG.
 *
 * encodePng: writes the canonical Plantboy frame format — RGBA PNG-32,
 * filter 0, non-interlaced — matching art/tools/build_assets.js output.
 */

const zlib = require('zlib');

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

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

function decodePng(buf, label = 'image') {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error(`${label}: not a PNG file (bad signature)`);
  }
  let pos = 8;
  let ihdr = null;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      ihdr = {
        w: data.readUInt32BE(0), h: data.readUInt32BE(4),
        depth: data[8], colorType: data[9], compression: data[10], filter: data[11], interlace: data[12],
      };
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  if (!ihdr) throw new Error(`${label}: missing IHDR chunk`);
  const { w, h, depth, colorType, interlace } = ihdr;
  if (!w || !h) throw new Error(`${label}: zero-sized image`);
  if (interlace !== 0) throw new Error(`${label}: interlaced (Adam7) PNG is unsupported — re-export as non-interlaced`);
  const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const channels = channelsByType[colorType];
  if (channels === undefined) throw new Error(`${label}: unsupported PNG color type ${colorType}`);
  if (colorType === 3) {
    if (![1, 2, 4, 8].includes(depth)) throw new Error(`${label}: unsupported palette bit depth ${depth}`);
    if (!palette) throw new Error(`${label}: indexed PNG is missing its PLTE chunk`);
  } else if (depth !== 8) {
    throw new Error(`${label}: unsupported bit depth ${depth} — re-export as 8-bit PNG`);
  }
  if (!idat.length) throw new Error(`${label}: missing IDAT data`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bitsPerPixel = channels * depth;
  const bytesPerRow = Math.ceil((w * bitsPerPixel) / 8);
  const bpp = Math.max(1, bitsPerPixel >> 3);
  if (raw.length < (bytesPerRow + 1) * h) throw new Error(`${label}: truncated PNG pixel data`);

  // Unfilter into scanlines.
  const lines = Buffer.alloc(bytesPerRow * h);
  let prev = Buffer.alloc(bytesPerRow);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (bytesPerRow + 1)];
    const line = raw.subarray(y * (bytesPerRow + 1) + 1, (y + 1) * (bytesPerRow + 1));
    const out = lines.subarray(y * bytesPerRow, (y + 1) * bytesPerRow);
    for (let x = 0; x < bytesPerRow; x++) {
      const rawByte = line[x];
      const left = x >= bpp ? out[x - bpp] : 0;
      const up = prev[x];
      const upLeft = x >= bpp ? prev[x - bpp] : 0;
      let value;
      switch (filter) {
        case 0: value = rawByte; break;
        case 1: value = rawByte + left; break;
        case 2: value = rawByte + up; break;
        case 3: value = rawByte + ((left + up) >> 1); break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
          value = rawByte + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
          break;
        }
        default: throw new Error(`${label}: invalid PNG filter type ${filter}`);
      }
      out[x] = value & 0xff;
    }
    prev = out;
  }

  // Expand to RGBA.
  const data = new Uint8Array(w * h * 4);
  const readIndex = (line, x) => {
    if (depth === 8) return line[x];
    const perByte = 8 / depth;
    const byte = line[Math.floor(x / perByte)];
    const shift = 8 - depth * ((x % perByte) + 1);
    return (byte >> shift) & ((1 << depth) - 1);
  };
  for (let y = 0; y < h; y++) {
    const line = lines.subarray(y * bytesPerRow, (y + 1) * bytesPerRow);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (colorType === 6) {
        data[o] = line[x * 4]; data[o + 1] = line[x * 4 + 1]; data[o + 2] = line[x * 4 + 2]; data[o + 3] = line[x * 4 + 3];
      } else if (colorType === 2) {
        data[o] = line[x * 3]; data[o + 1] = line[x * 3 + 1]; data[o + 2] = line[x * 3 + 2]; data[o + 3] = 255;
      } else if (colorType === 4) {
        const g = line[x * 2];
        data[o] = g; data[o + 1] = g; data[o + 2] = g; data[o + 3] = line[x * 2 + 1];
      } else if (colorType === 0) {
        const g = line[x];
        data[o] = g; data[o + 1] = g; data[o + 2] = g; data[o + 3] = 255;
      } else {
        const idx = readIndex(line, x);
        if (idx * 3 + 2 >= palette.length) throw new Error(`${label}: palette index ${idx} out of range`);
        data[o] = palette[idx * 3]; data[o + 1] = palette[idx * 3 + 1]; data[o + 2] = palette[idx * 3 + 2];
        data[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  }
  return { w, h, data };
}

function encodePng(w, h, data) {
  if (data.length !== w * h * 4) throw new Error(`encodePng: expected ${w * h * 4} RGBA bytes, got ${data.length}`);
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4);
    row[0] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(row, 1);
    rows.push(row);
  }
  const chunk = (type, body) => {
    const tb = Buffer.from(type);
    const full = Buffer.concat([tb, body]);
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    full.copy(out, 4);
    out.writeUInt32BE(crc32(full), 8 + body.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

module.exports = { decodePng, encodePng };
