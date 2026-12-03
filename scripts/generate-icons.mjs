import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();

// CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

// Signed distance functions in normalized 512x512 space
function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function blendPixel(buf, idx, r, g, b, alpha) {
  if (alpha <= 0) return;
  const a = Math.min(1, Math.max(0, alpha));
  const inv = 1 - a;
  buf[idx] = Math.round(buf[idx] * inv + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a);
  buf[idx + 3] = Math.round(Math.min(255, buf[idx + 3] + 255 * a * (1 - buf[idx + 3] / 255)));
}

function renderIcon(size, opaque = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = 512 / size;
  const aa = 0.85 * scale;

  const colBgOuter = hexToRgb('#15803d');
  const colBgInner = hexToRgb('#161513');
  const colCard = hexToRgb('#1c1a18');
  const colCardStroke = hexToRgb('#2f2b26');
  const colWallet = hexToRgb('#262421');
  const colEmerald = hexToRgb('#15803d');
  const colEmeraldBright = hexToRgb('#4cc38a');
  const colCream = hexToRgb('#efe9de');

  const cov = (d) => Math.max(0, Math.min(1, 0.5 - d / aa));
  const strokeCov = (d, halfWidth) => cov(Math.abs(d) - halfWidth);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) * scale;
      const py = (y + 0.5) * scale;
      const idx = (y * size + x) * 4;

      // 1. Outer emerald-rimmed Warm Ledger badge (512x512, rx=108)
      const dOuter = sdRoundedBox(px, py, 256, 256, 256, 256, 108);
      const aOuter = opaque ? 1 : cov(dOuter);
      if (aOuter <= 0) continue;

      // Base dark ledger background
      rgba[idx] = colBgInner[0];
      rgba[idx + 1] = colBgInner[1];
      rgba[idx + 2] = colBgInner[2];
      rgba[idx + 3] = Math.round(255 * aOuter);

      // Subtle emerald outer border ring
      if (!opaque) {
        const dOuterRing = Math.abs(dOuter + 6) - 6;
        blendPixel(rgba, idx, ...colBgOuter, cov(dOuterRing) * aOuter);
      }

      // 2. Inner ledger card (52..460, rx=82)
      const dCard = sdRoundedBox(px, py, 256, 256, 204, 204, 82);
      blendPixel(rgba, idx, ...colCard, cov(dCard) * aOuter);
      blendPixel(rgba, idx, ...colCardStroke, strokeCov(dCard, 2.5) * aOuter);

      // 3. Wallet body (112..400 x 138..374, rx=36)
      const dWallet = sdRoundedBox(px, py, 256, 256, 144, 118, 36);
      blendPixel(rgba, idx, ...colWallet, cov(dWallet) * aOuter);

      // Emerald top band inside wallet (clipped to wallet)
      const aWallet = cov(dWallet);
      if (aWallet > 0) {
        const dTopBand = py - 196;
        if (dTopBand < aa) {
          blendPixel(rgba, idx, ...colEmerald, cov(dTopBand) * aWallet * 0.28 * aOuter);
        }
      }

      // Wallet stroke (#4cc38a)
      blendPixel(rgba, idx, ...colEmeraldBright, strokeCov(dWallet, 5) * aOuter);

      // 4. Horizontal ledger divider at y=196, x=112..400
      const dDivider = sdSegment(px, py, 116, 196, 396, 196) - 4.5;
      blendPixel(rgba, idx, ...colEmeraldBright, cov(dDivider) * aOuter);

      // 5. Ledger lines on the left/start (164..236 at y=266, 164..214 at y=304)
      const dLine1 = sdSegment(px, py, 164, 266, 236, 266) - 5.5;
      blendPixel(rgba, idx, ...colCream, cov(dLine1) * aOuter);

      const dLine2 = sdSegment(px, py, 164, 304, 214, 304) - 5.5;
      blendPixel(rgba, idx, ...colCream, cov(dLine2) * aOuter);

      // 6. Wallet clasp (288..410 x 234..308, rx=20)
      const dClasp = sdRoundedBox(px, py, 349, 271, 61, 37, 20);
      blendPixel(rgba, idx, ...colBgInner, cov(dClasp) * aOuter);
      blendPixel(rgba, idx, ...colEmeraldBright, strokeCov(dClasp, 4.5) * aOuter);

      // 7. Clasp dot (cx=324, cy=271, r=13)
      const dDot = sdCircle(px, py, 324, 271, 13);
      blendPixel(rgba, idx, ...colEmeraldBright, cov(dDot) * aOuter);
    }
  }

  return encodePNG(size, size, rgba);
}

const targets = [
  { file: path.join(ROOT, 'assets', 'icon-512.png'), size: 512, opaque: false },
  { file: path.join(ROOT, 'assets', 'icon-1024.png'), size: 1024, opaque: true },
  { file: path.join(ROOT, 'assets', 'icon-192.png'), size: 192, opaque: false },
  { file: path.join(ROOT, 'public', 'icon-512.png'), size: 512, opaque: false },
  { file: path.join(ROOT, 'public', 'icon-192.png'), size: 192, opaque: false },
  { file: path.join(ROOT, 'public', 'apple-touch-icon.png'), size: 180, opaque: true },
];

const cache = new Map();

for (const { file, size, opaque } of targets) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const cacheKey = `${size}:${opaque ? 'opaque' : 'alpha'}`;
  if (!cache.has(cacheKey)) {
    cache.set(cacheKey, renderIcon(size, opaque));
  }
  fs.writeFileSync(file, cache.get(cacheKey));
  console.log(`Generated ${path.relative(ROOT, file)} (${size}x${size}, ${cache.get(cacheKey).length} bytes)`);
}
