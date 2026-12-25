import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function roundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function inZhongGlyph(u, v) {
  // Minimal geometric Red Dragon (中) motif centered at (0.5, 0.5)
  const dx = u - 0.5;
  const dy = v - 0.49;
  const bar = Math.abs(dx) < 0.028 && dy > -0.175 && dy < 0.19;
  const outer = roundedRect(dx, dy, 0, -0.015, 0.145, 0.088, 0.018);
  const inner = roundedRect(dx, dy, 0, -0.015, 0.095, 0.044, 0.008);
  const box = outer < 0 && inner > 0;
  return bar || box;
}

function renderPNG(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const bg = [0x2d, 0x4f, 0x43];
  const bgDark = [0x1f, 0x39, 0x30];
  const tileBack = [0x2d, 0x6b, 0x52];
  const tileEdge = [0xd8, 0xd0, 0xbf];
  const tileFace = [0xfc, 0xfa, 0xf3];
  const tileLine = [0xc4, 0xba, 0xa6];
  const red = [0xb8, 0x2e, 0x24];
  const ss = 2;

  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let rA = 0, gA = 0, bA = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const t = Math.min(1, Math.hypot(u - 0.5, v - 0.5) / 0.72);
          let col = [
            bg[0] + (bgDark[0] - bg[0]) * t * 0.55,
            bg[1] + (bgDark[1] - bg[1]) * t * 0.55,
            bg[2] + (bgDark[2] - bg[2]) * t * 0.55
          ];
          // Soft drop shadow
          if (roundedRect(u - 0.018, v - 0.036, 0.5, 0.53, 0.25, 0.34, 0.055) < 0) {
            col = [col[0] * 0.58, col[1] * 0.58, col[2] * 0.58];
          }
          // Jade green back base
          const dBack = roundedRect(u, v, 0.5, 0.53, 0.255, 0.33, 0.058);
          if (dBack < 0) col = tileBack;
          // Ivory middle thickness layer
          const dMid = roundedRect(u, v, 0.5, 0.505, 0.255, 0.33, 0.058);
          if (dMid < 0) col = tileEdge;
          // Ivory crisp top face
          const dFace = roundedRect(u, v, 0.5, 0.48, 0.25, 0.325, 0.054);
          if (dFace < 0) {
            col = dFace > -0.012 ? tileLine : tileFace;
            if (inZhongGlyph(u, v)) col = red;
          }
          // Top-left red dot accent
          if (Math.hypot(u - 0.32, v - 0.23) < 0.025) col = red;
          // Subtle gold rim indicator
          rA += col[0]; gA += col[1]; bA += col[2];
        }
      }
      const off = y * (size * 3 + 1) + 1 + x * 3;
      raw[off] = Math.round(rA / (ss * ss));
      raw[off + 1] = Math.round(gA / (ss * ss));
      raw[off + 2] = Math.round(bA / (ss * ss));
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync(`icons/app-${n}.png`, renderPNG(n));
}
console.log('Generated icons: 180, 192, 512');
