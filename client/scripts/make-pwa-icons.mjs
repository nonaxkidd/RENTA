// Generates the RENTA app icons (Swiss palette: green #245b43 square, white "R." mark).
// No dependencies: shapes are rasterized here with 4x4 supersampling and written as PNG.
// Run from client/: node scripts/make-pwa-icons.mjs
//
// Output (client/public):
//   pwa-192.png, pwa-512.png    manifest icons, purpose "any"
//   pwa-maskable-512.png        manifest icon, purpose "maskable" (mark inside the 80% safe zone)
//   apple-touch-icon.png        180x180, opaque (iOS fills transparency with black)
// favicon.svg uses the same geometry (MARK_* below) — keep them in sync.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const GREEN = [0x24, 0x5b, 0x43];
const WHITE = [0xff, 0xff, 0xff];

// The mark in a 110 x 100 unit box: stem, bowl (top bar, middle bar, right half ring), leg, square period.
const MARK_WIDTH = 110;
const MARK_HEIGHT = 100;
const LEG = [
  [30, 50],
  [52, 50],
  [86, 100],
  [64, 100],
];

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function insideMark(x, y) {
  if (x < 0 || y < 0 || x > MARK_WIDTH || y > MARK_HEIGHT) return false;
  if (x <= 18) return true; // stem
  if (x <= 50 && (y <= 18 || (y >= 42 && y <= 60))) return true; // top and middle bars
  if (x >= 50 && y <= 60) {
    const d = Math.hypot(x - 50, y - 30);
    if (d >= 12 && d <= 30) return true; // bowl
  }
  if (insidePolygon(x, y, LEG)) return true;
  if (x >= 92 && y >= 82) return true; // period
  return false;
}

/** markHeightRatio = mark height as a share of the icon size. */
function renderIcon(size, markHeightRatio) {
  const scale = (size * markHeightRatio) / MARK_HEIGHT;
  const offsetX = (size - MARK_WIDTH * scale) / 2;
  const offsetY = (size - MARK_HEIGHT * scale) / 2;
  const samples = 4;
  const raw = Buffer.alloc((size * 3 + 1) * size);

  for (let py = 0; py < size; py += 1) {
    const row = py * (size * 3 + 1);
    raw[row] = 0; // filter: none
    for (let px = 0; px < size; px += 1) {
      let hits = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = (px + (sx + 0.5) / samples - offsetX) / scale;
          const y = (py + (sy + 0.5) / samples - offsetY) / scale;
          if (insideMark(x, y)) hits += 1;
        }
      }
      const coverage = hits / (samples * samples);
      const i = row + 1 + px * 3;
      for (let c = 0; c < 3; c += 1) raw[i + c] = Math.round(GREEN[c] + (WHITE[c] - GREEN[c]) * coverage);
    }
  }
  return encodePng(size, raw);
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB (opaque)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const out = (name) => new URL(`../public/${name}`, import.meta.url);

// "any" icons: mark at half the icon height.
writeFileSync(out("pwa-192.png"), renderIcon(192, 0.5));
writeFileSync(out("pwa-512.png"), renderIcon(512, 0.5));
// Maskable: the mark's corners must stay inside the safe-zone circle (radius 40% of the size).
// Half-diagonal of the mark = hypot(55, 50) units ≈ 74.3 → at 0.42 × 512 / 100 per unit ≈ 160 px < 204.8 px.
writeFileSync(out("pwa-maskable-512.png"), renderIcon(512, 0.42));
writeFileSync(out("apple-touch-icon.png"), renderIcon(180, 0.46));

console.log("Wrote pwa-192.png, pwa-512.png, pwa-maskable-512.png and apple-touch-icon.png to client/public.");
