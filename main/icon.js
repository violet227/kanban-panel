// Draws the app/tray icon in code (a dark rounded square with three white kanban columns), so
// the repository carries no binary image. Minimal PNG encoder: RGBA, one IDAT, zlib deflate.
const zlib = require('zlib');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5);
      raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function insideRoundRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.max(x0 + r, Math.min(x1 - r, x));
  const cy = Math.max(y0 + r, Math.min(y1 - r, y));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

const BAR = [247, 247, 248];
const TILE = [24, 24, 27];
const SAMPLES = 4; // 4 × 4 samples per pixel: smooth edges at the 256 px exe icon size

/** PNG buffer of the icon at `size` px. */
function iconPng(size) {
  const s = size / 32;
  const bars = [
    [7, 8, 11, 24], // left column: tall
    [14, 8, 18, 19], // middle
    [21, 8, 25, 14], // right: short (work moving to done)
  ];
  const colourAt = (x, y) => {
    if (bars.some(([x0, y0, x1, y1]) => insideRoundRect(x, y, x0 * s, y0 * s, x1 * s, y1 * s, 1.4 * s))) return BAR;
    if (insideRoundRect(x, y, 1 * s, 1 * s, 31 * s, 31 * s, 7 * s)) return TILE;
    return null;
  };
  return encodePng(size, (px, py) => {
    const sum = [0, 0, 0];
    let hits = 0;
    for (let i = 0; i < SAMPLES; i++) {
      for (let j = 0; j < SAMPLES; j++) {
        const c = colourAt(px - 0.5 + (i + 0.5) / SAMPLES, py - 0.5 + (j + 0.5) / SAMPLES);
        if (!c) continue;
        hits++;
        for (let k = 0; k < 3; k++) sum[k] += c[k];
      }
    }
    if (!hits) return [0, 0, 0, 0];
    return [...sum.map((v) => Math.round(v / hits)), Math.round((255 * hits) / (SAMPLES * SAMPLES))];
  });
}

module.exports = { iconPng };
