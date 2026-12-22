// Paste a mark asset into an og card's measured badge disc, in place.
//
// The og cards are flat JPEGs: their badge wording is baked pixels, so a mark
// reword leaves them stale. Rebuilding a card would re-derive every already
// verified fact on it (headline, tagline, phone lines, photo tiles) from a
// generator that no longer exists. This pastes instead: the disc geometry
// survived the reword untouched, so only the circle is replaced.
//
// The badge is a single area resample from the source square straight onto the
// card grid, so a half-pixel centre needs no second resample. logo.png is a disc
// tangent to its own edges with transparent corners, so its alpha is the circle
// mask and no clip is applied.
//
// Intermediate PNGs, because Node has no JPEG codec:
//   sips -s format png images/og-image.jpg --out /tmp/ogbadge/og-image.png
//   node tools/ogbadge.mjs --card ... --logo ... --out ... --cx ... --cy ... --R ...
//   sips -s format jpeg -s formatOptions 78 .../out.png --out images/og-image.jpg
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";

function decodePng(buf) {
  let o = 8, w = 0, h = 0, bd = 0, ct = 0;
  const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString("ascii", o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
    else if (type === "IDAT") idat.push(data);
    o += 12 + len;
    if (type === "IEND") break;
  }
  if (bd !== 8 || (ct !== 2 && ct !== 6)) throw new Error(`unsupported png: depth ${bd} colour ${ct}`);
  const ch = ct === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const O = (y * w + x) * 4, S = x * ch;
      out[O] = cur[S]; out[O + 1] = cur[S + 1]; out[O + 2] = cur[S + 2];
      out[O + 3] = ch === 4 ? cur[S + 3] : 255;
    }
    prev = cur;
  }
  return { data: out, w, h };
}

const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return (buf) => {
    let c = ~0;
    for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  };
})();

// RGB, no alpha, no gAMA/cHRM/sRGB: an untagged raster keeps every engine on
// sRGB by convention instead of letting a chunk shift the ink it is told to trust.
function encodePng(rgb, w, h) {
  const chunks = [];
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(CRC(body));
    chunks.push(len, body, crc);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  chunks.push(sig);
  chunk("IHDR", ihdr);
  const stride = w * 3, raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, d = y * (stride + 1) + 1 + x * 3;
      raw[d] = rgb[s]; raw[d + 1] = rgb[s + 1]; raw[d + 2] = rgb[s + 2];
    }
  }
  chunk("IDAT", deflateSync(raw, { level: 9 }));
  chunk("IEND", Buffer.alloc(0));
  return Buffer.concat(chunks);
}

function arg(name, dflt) {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : dflt;
}

const cardPath = arg("card"), logoPath = arg("logo"), outPath = arg("out");
if (!cardPath || !logoPath || !outPath) {
  throw new Error("usage: --card <png> --logo <png> --out <png> --cx <n> --cy <n> --R <n> [--white r,g,b]");
}
const cx = parseFloat(arg("cx")), cy = parseFloat(arg("cy")), R = parseFloat(arg("R"));
if (!Number.isFinite(cx) || !Number.isFinite(cy) || !(R > 3)) throw new Error("bad geometry");
// A card's own baked white. og-catalog's badge sits on a saturated red field and
// reads 245,233,234 there, so a pure 255 badge would glow brighter than the card
// it lands on. Weighted by luminance so dark ink keeps its brand hue.
const white = arg("white") ? arg("white").split(",").map(Number) : null;

const card = decodePng(readFileSync(cardPath));
const logo = decodePng(readFileSync(logoPath));
const L = logo.data, LW = logo.w;
if (logo.w !== logo.h) throw new Error("the mark must be square: its disc is tangent to its own edges");

const x0 = Math.floor(cx - R), y0 = Math.floor(cy - R);
const x1 = Math.ceil(cx + R), y1 = Math.ceil(cy + R);
if (x0 < 0 || y0 < 0 || x1 > card.w || y1 > card.h) throw new Error("disc leaves the card");

const src = (i) => {
  let r = L[i], g = L[i + 1], b = L[i + 2];
  if (white) {
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const t = Math.min(1, Math.max(0, (lum - 0.55) / 0.45));
    r += (r * (white[0] / 255) - r) * t;
    g += (g * (white[1] / 255) - g) * t;
    b += (b * (white[2] / 255) - b) * t;
  }
  return [r, g, b];
};

let touched = 0;
for (let py = y0; py < y1; py++) {
  // card pixel [py, py+1) mapped into logo rows
  const syA = (py - (cy - R)) * (LW / (2 * R)), syB = syA + LW / (2 * R);
  const iy0 = Math.max(0, Math.floor(syA)), iy1 = Math.min(LW - 1, Math.ceil(syB) - 1);
  for (let px = x0; px < x1; px++) {
    const sxA = (px - (cx - R)) * (LW / (2 * R)), sxB = sxA + LW / (2 * R);
    const ix0 = Math.max(0, Math.floor(sxA)), ix1 = Math.min(LW - 1, Math.ceil(sxB) - 1);
    let pr = 0, pg = 0, pb = 0, pa = 0, wsum = 0;
    for (let iy = iy0; iy <= iy1; iy++) {
      const fy = Math.min(syB, iy + 1) - Math.max(syA, iy);
      if (fy <= 0) continue;
      for (let ix = ix0; ix <= ix1; ix++) {
        const fx = Math.min(sxB, ix + 1) - Math.max(sxA, ix);
        if (fx <= 0) continue;
        const wgt = fx * fy, i = (iy * LW + ix) * 4, a = L[i + 3] / 255, [sr, sg, sb] = src(i);
        pr += sr * a * wgt; pg += sg * a * wgt; pb += sb * a * wgt;
        pa += a * wgt; wsum += wgt;
      }
    }
    if (wsum === 0) continue;
    const alpha = pa / wsum;
    if (alpha <= 0) continue;
    const j = (py * card.w + px) * 4;
    if (alpha >= 1) {
      card.data[j] = pr / pa; card.data[j + 1] = pg / pa; card.data[j + 2] = pb / pa;
    } else {
      const inv = 1 - alpha;
      card.data[j] = (pr / wsum) + card.data[j] * inv;
      card.data[j + 1] = (pg / wsum) + card.data[j + 1] * inv;
      card.data[j + 2] = (pb / wsum) + card.data[j + 2] * inv;
    }
    touched++;
  }
}

writeFileSync(outPath, encodePng(card.data, card.w, card.h));
const dMax = Math.round(2 * R);
console.log(`${outPath}: badge d=${dMax} centre=${cx},${cy} R=${R} px=${touched} card=${card.w}x${card.h}${white ? " white=" + white.join(",") : ""}`);
