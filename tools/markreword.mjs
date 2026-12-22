#!/usr/bin/env node
/*
 * Reword the mark's baked wording band so the mark reads the same as the hero crest ring.
 *
 * The owner asked (2026-12-22): "Fix the logo wording mismatch so the hero mark reads the
 * same as the ring around it." The ring (index.html .crest__ring) reads BROWNHUB STUDIO /
 * INTELLECTUAL DEZIGNS in block caps in the site's own face (Hanken Grotesk 800). Every
 * wording-bearing PNG bakes the OLD wording as curves: "BROWN HUB" with a red final B and
 * a lowercase "...intellectual dezigns..." tagline with decorative dots and a rule. The
 * vector masters bake the text as paths too, so this is raster surgery, per asset:
 *
 *   1. measure — the disc is the largest white component that does not touch the canvas
 *      edge; findBands reads the wording bands from the measured anatomy of all six
 *      assets (flat caps band, tagline block, the old oversized B's head) and each
 *      band's brown, red and overall ink colours are modal-sampled from its own
 *      pixels. Nothing is assumed from another asset: maskable-512 carries a smaller
 *      disc, logo.png its own framing.
 *   2. render — clear the wording in two phases inside the disc (0.985R, so the disc's
 *      own edge and the cream field outside are never touched): the whole chord from
 *      the flat caps top down past the tagline, then the old B's head out of the rows
 *      between its arrival and the caps top, right of a split that keeps the
 *      monogram's own fade. Then the two ring strings are drawn char by char at a
 *      measured size with tracking, caps fitted to the flat band's old box and clamped
 *      to the disc chord. The red accent stays on the final B of BROWNHUB, where the
 *      old mark put it.
 *   3. assert — nothing above the old head, nothing left of the split in the head
 *      rows, nothing below the tagline and nothing outside the disc may change; the
 *      wording bands must change, and the new line 1 must still paint the red accent.
 *
 * The face is the site's self-hosted Hanken Grotesk, embedded into the surgery page as a
 * data URI because a file:// font fetch is CORS-blocked. CoreText cannot read woff2, so
 * the drawing happens in Blink, the same engine that paints the ring.
 *
 *   node tools/markreword.mjs --measure      geometry of all six assets, no writes
 *   node tools/markreword.mjs                candidates into --out (default outdir), repo untouched
 *   node tools/markreword.mjs --apply        copy the verified candidates onto the real assets
 */
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = (() => {
  const a = process.argv.find((x) => x.startsWith("--out="));
  return a ? a.slice(6) : join(ROOT, "out-markreword");
})();
const APPLY = process.argv.includes("--apply");
const MEASURE_ONLY = process.argv.includes("--measure");
const SCAN = process.argv.includes("--scan");

const ASSETS = [
  "images/logo.png",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/store-1024.png",
];
const L1 = "BROWNHUB STUDIO";
const L2 = "INTELLECTUAL DEZIGNS";
const RED_AT = 7; // the final B of BROWNHUB keeps the old mark's red accent
const TRACK1 = 0.08, TRACK2 = 0.12; // em tracking, echoing the ring's tracked caps

const fail = (m) => { console.error("FAIL " + m); process.exit(1); };

/* logo.png stamps gAMA+cHRM but no sRGB chunk, so Chrome applies them strictly
   on canvas decode and every ink px shifts 3-6 from its stored value before
   re-encode. Drop colour-profile chunks so decode is the stored sRGB bytes 1:1
   (the five icon assets carry only the sRGB stamp and already decode exact). */
const PROFILE_CHUNKS = new Set(["gAMA", "cHRM", "iCCP", "sBIT"]);
function stripProfileChunks(buf) {
  let p = 8;
  const parts = [buf.subarray(0, 8)];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8);
    if (!PROFILE_CHUNKS.has(type)) parts.push(buf.subarray(p, p + 12 + len));
    p += 12 + len;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

/* ---------------------------------------------------------------- PNG decode (crest.mjs's, inline) */
function pngPixels(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a png");
  let p = 8, w = 0, h = 0, ct = 0, idat = [];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (ct !== 6 && ct !== 2 && ct !== 0) throw new Error("unsupported colour type " + ct);
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * ch, out = Buffer.alloc(h * stride);
  let prev = Buffer.alloc(stride), o = 0;
  for (let y = 0; y < h; y++) {
    const ft = raw[o++], line = raw.subarray(o, o + stride); o += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0;
      let v = line[x];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  return { w, h, ch, data: out };
}

/* ---------------------------------------------------------------- page-side surgery script
   One page holds the font and all six images; Node calls measure()/render() per asset. */
const PAGE = (assetsJs, fontB64) => `<!doctype html><meta charset="utf-8">
<style>@font-face{font-family:HG;font-weight:800;font-style:normal;
src:url(data:font/woff2;base64,${fontB64}) format("woff2")}</style>
<script>
const IMGS = {};
window.boot = async () => {
  const srcs = ${assetsJs};
  await Promise.all(Object.entries(srcs).map(([n, u]) => new Promise((res, rej) => {
    const i = new Image(); i.onload = () => { IMGS[n] = i; res(); }; i.onerror = () => rej(new Error("img " + n));
    i.src = u;
  })));
  await document.fonts.load('800 100px HG');
  if (!document.fonts.check('800 20px HG')) throw new Error("Hanken Grotesk 800 did not load");
  return Object.keys(IMGS).length;
};
const WHITEISH = (r, g, b) => Math.min(r, g, b) >= 236 && (Math.max(r, g, b) - Math.min(r, g, b)) <= 10;
/* real ink only: the disc's own AA edge against the cream field passes through light
   blends that must never be cleared or counted as letters */
const INKISH = (r, g, b) => Math.min(r, g, b) < 232;
const L1 = ${JSON.stringify(L1)};
const L2 = ${JSON.stringify(L2)};
const RED_AT = ${RED_AT};

function pixels(img) {
  const w = img.naturalWidth, h = img.naturalHeight;
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return { d: ctx.getImageData(0, 0, w, h).data, w, h };
}

/* The disc: measured from the four axis rays, not detected. The --scan forensics settled
   the real structure: there is NO ink ring around the disc (the old enclosed-white flood
   leaked straight through it and only letter counters survived), every asset is a centred
   composition on a square canvas, and an opaque canvas (no transparency anywhere) carries
   one uniform cream field (255,251,247) up to the disc's AA edge while the transparent
   canvas (logo.png) carries the disc full-bleed to the canvas edge. So each axis ray is
   walked inward from the canvas edge, counting "outside" pixels — transparent, or within
   ±2 per channel of the measured field. The tolerance is ±2 because icon-192's disc white
   (254,254,254) sits only 3/3/8 from the field; one step looser and the walk never stops.
   The four insets must agree on a centred, round disc or the asset is refused. */
function findDisc(P) {
  const { d, w, h } = P;
  const band = Math.max(1, Math.round(0.01 * Math.max(w, h)));
  const rs = [], gs = [], bs = [];
  let alphaMin = 255;
  for (let i = 3; i < d.length; i += 4) if (d[i] < alphaMin) alphaMin = d[i];
  for (let y = 0; y < h; y++) {
    const xEdge = y < band || y >= h - band;
    for (let x = 0; x < w; x++) {
      if (!xEdge && x >= band && x < w - band) continue;
      const j = (y * w + x) * 4;
      if (d[j + 3] > 200) { rs.push(d[j]); gs.push(d[j + 1]); bs.push(d[j + 2]); }
    }
  }
  const median = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
  /* any transparency at all means the disc runs to the canvas edge (logo.png full-bleed):
     its border ring would sample the disc's own white and pose as the field */
  const FIELD = alphaMin >= 250 ? [median(rs), median(gs), median(bs)] : null;
  const isOutside = (x, y) => {
    const j = (y * w + x) * 4;
    if (d[j + 3] < 250) return true;
    if (!FIELD) return false;
    return Math.abs(d[j] - FIELD[0]) <= 2 && Math.abs(d[j + 1] - FIELD[1]) <= 2 && Math.abs(d[j + 2] - FIELD[2]) <= 2;
  };
  const inset = (ex, ey, dx, dy) => {
    let n = 0;
    for (;;) {
      const x = ex + dx * n, y = ey + dy * n;
      if (x < 0 || y < 0 || x >= w || y >= h || !isOutside(x, y)) break;
      n++;
    }
    return n;
  };
  const dL = inset(0, h >> 1, 1, 0), dR = inset(w - 1, h >> 1, -1, 0);
  const dU = inset(w >> 1, 0, 0, 1), dD = inset(w >> 1, h - 1, 0, -1);
  const x0 = dL, x1 = w - 1 - dR, y0 = dU, y1 = h - 1 - dD;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const Rx = (x1 - x0 + 1) / 2, Ry = (y1 - y0 + 1) / 2;
  if (Math.abs(dL - dR) > 3 || Math.abs(dU - dD) > 3)
    throw new Error("disc insets disagree: left " + dL + " right " + dR + " up " + dU + " down " + dD + " — the composition is not centred");
  if (Math.abs(Rx - Ry) > 3)
    throw new Error("disc is not round: " + (2 * Rx) + "x" + (2 * Ry) + " px");
  if (Math.abs(cx - (w - 1) / 2) > 3 || Math.abs(cy - (h - 1) / 2) > 3)
    throw new Error("disc is off-centre: c " + cx + "," + cy + " on a " + w + "x" + h + " canvas");
  // modal white of the deep interior — the clear fill derives from the artifact
  const tally = new Map();
  for (let y = Math.round(cy - Ry / 2); y <= Math.round(cy + Ry / 2); y += 2) {
    for (let x = Math.round(cx - Rx / 2); x <= Math.round(cx + Rx / 2); x += 2) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const j = (y * w + x) * 4;
      if (d[j + 3] > 128 && WHITEISH(d[j], d[j + 1], d[j + 2])) {
        const k = (d[j] >> 3) + "," + (d[j + 1] >> 3) + "," + (d[j + 2] >> 3);
        tally.set(k, (tally.get(k) || 0) + 1);
      }
    }
  }
  let mk = "", mn = 0;
  for (const [k, n] of tally) if (n > mn) { mn = n; mk = k; }
  if (!mk) throw new Error("the disc's deep interior holds no white — the geometry is wrong");
  const fill = mk.split(",").map((v) => (parseInt(v) << 3) + 4);
  return { cx, cy, R: (Rx + Ry) / 2, fill, field: FIELD,
    insets: { left: dL, right: dR, up: dU, down: dD }, parts: [] };
}

/* The wording bands, v4 — from the measured anatomy of all six assets (colour x-run
   probes, 2026-12-22): the monogram (red b bowl, brown H taper and leg) fades out
   around cy+0.38R; the flat caps band "BROWNHUB" (brown letters, oversized red final
   B whose head pokes ABOVE the flat top) sits under it with no empty-row gap; a 2-13
   row gap; then the grey tagline (dots, italic lowercase, right-side rule) runs to
   the bottommost ink. So, per asset, refusing loudly at every step:
     b2     = the bottommost ink block, single-row dips folded in; it must be grey
              (warm share < 0.25) or the bottom of this asset is not a tagline.
     b1.b   = the first inked row above the tagline gap (may be a sparse AA row —
              logo.png's is 4 px, store-1024's 14).
     flatT  = the flat caps top: walk up from the caps band while ink >= thr,
              thr = 0.45 x the band's own peak ink (peaks 68-306 against valleys of
              8-41 — the valley holds only the old B head's strokes).
     head   = the old B head: the first row in [flatT-0.12R .. flatT-1] with redNeed
              strong-red px at x >= zoneL = capsL + 0.6 capsW (bowl and taper never
              reach that far right, and the leg is brown until the head arrives);
              splitX = the midpoint between the head's left edge and the last
              monogram ink left of it — phase 2 of the clear starts there. */
function findBands(P, disc) {
  const { d, w, h } = P;
  const k = w / 1024;
  const need = Math.max(2, Math.round(3 * k));
  const redNeed = Math.max(2, Math.round(0.02 * disc.R));
  const isRed = (r, g) => r - g > 110 && r > 150;
  const isWarm = (r, g) => r - g > 25;
  const rows = [];
  for (let y = Math.max(0, Math.floor(disc.cy - disc.R)); y < Math.min(h, Math.ceil(disc.cy + disc.R)); y++) {
    const dy = y - disc.cy;
    const half = Math.sqrt(Math.max(0, disc.R * disc.R - dy * dy)) * 0.97;
    let ink = 0, warm = 0, minX = w, maxX = -1;
    for (let x = Math.max(0, Math.floor(disc.cx - half)); x <= Math.min(w - 1, Math.ceil(disc.cx + half)); x++) {
      const j = (y * w + x) * 4;
      if (d[j + 3] > 128 && INKISH(d[j], d[j + 1], d[j + 2])) {
        ink++;
        if (isWarm(d[j], d[j + 1])) warm++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    rows.push({ y, ink, warm, minX, maxX });
  }
  const chord = (y) => {
    const dy = y - disc.cy;
    const half = Math.sqrt(Math.max(0, disc.R * disc.R - dy * dy)) * 0.97;
    return [Math.max(0, Math.floor(disc.cx - half)), Math.min(w - 1, Math.ceil(disc.cx + half))];
  };
  const rowAt = (y) => rows[y - rows[0].y];

  if (!rows.length || !rows.some((r) => r.ink >= need)) throw new Error("no ink inside the disc");

  /* b2: from the bottommost inked row upward; one sub-need row folds in, two in a row
     end the block — icon-192's caps/tagline gap is exactly two rows. */
  let e = rows.length - 1;
  while (e >= 0 && rows[e].ink < need) e--;
  const b2 = { t: rows[e].y, b: rows[e].y, l: rows[e].minX, r: rows[e].maxX };
  let dip = 0;
  for (let i = e - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.ink >= need) {
      b2.t = r.y; if (r.minX < b2.l) b2.l = r.minX; if (r.maxX > b2.r) b2.r = r.maxX;
      dip = 0;
    } else if (++dip >= 2) break;
  }
  let b2n = 0, b2w = 0;
  for (let q = b2.t; q <= b2.b; q++) { const r = rowAt(q); b2n += r.ink; b2w += r.warm; }
  const b2warm = b2n ? b2w / b2n : 1;
  if (b2warm >= 0.25)
    throw new Error("the disc's bottommost ink block y" + b2.t + "-" + b2.b + " is warm (" +
      (b2warm * 100).toFixed(0) + "%) — expected the grey tagline at the bottom");

  /* b1.b: the first inked row above the tagline gap */
  let y = b2.t - 1;
  while (y >= rows[0].y && rowAt(y).ink < need) y--;
  if (y < rows[0].y) throw new Error("no band above the tagline");
  const b1b = y;

  /* flatT: the flat caps top. The threshold comes from the band's own peak, and the walk
     starts at the band's first full row — b1.b itself may be a sparse AA row. */
  const winH = Math.round(0.16 * disc.R);
  let peak = 0;
  for (let q = Math.max(0, b1b - winH - rows[0].y); q <= b1b - rows[0].y; q++) if (rows[q].ink > peak) peak = rows[q].ink;
  const thr = Math.max(need, 0.45 * peak);
  let capsBot = b1b;
  while (capsBot >= rows[0].y && rowAt(capsBot).ink < thr) capsBot--;
  if (capsBot < rows[0].y || b1b - capsBot > 3)
    throw new Error("caps band bottom y" + b1b + " sits " + (b1b - capsBot) + " rows above its own ink — not a caps band (thr " + Math.round(thr) + ", peak " + peak + ")");
  let flatT = capsBot;
  while (flatT - 1 >= rows[0].y && rowAt(flatT - 1).ink >= thr) flatT--;
  if (b1b - flatT + 1 < Math.max(2, Math.round(2 * k)))
    throw new Error("flat caps band y" + flatT + "-" + b1b + " is degenerate (thr " + Math.round(thr) + ", peak " + peak + ")");

  /* caps span, then the head zone */
  let capsL = w, capsR = -1;
  for (let q = flatT; q <= b1b; q++) {
    const r = rowAt(q);
    if (r.ink >= need) { if (r.minX < capsL) capsL = r.minX; if (r.maxX > capsR) capsR = r.maxX; }
  }
  if (capsR < capsL) throw new Error("the flat caps band holds no inked rows");
  const capsW = capsR - capsL + 1;
  const zoneL = capsL + 0.6 * capsW;
  const zoneTop = flatT - Math.round(0.12 * disc.R);
  const redAt = (y, xL) => {
    const [xa, xb] = chord(y);
    let n = 0, mx = w;
    for (let x = Math.max(Math.ceil(xL), xa); x <= xb; x++) {
      const j = (y * w + x) * 4;
      if (d[j + 3] > 128 && INKISH(d[j], d[j + 1], d[j + 2]) && isRed(d[j], d[j + 1])) { n++; if (x < mx) mx = x; }
    }
    return { n, mx };
  };
  let headT = -1;
  for (let q = Math.max(rows[0].y, zoneTop); q <= flatT - 1; q++) {
    if (redAt(q, zoneL).n >= redNeed) { headT = q; break; }
  }
  if (headT < 0)
    throw new Error("no red head found in rows " + zoneTop + "-" + (flatT - 1) + " at x>=" + Math.round(zoneL) + " (redNeed " + redNeed + ")");
  let headLeft = w;
  for (let q = headT; q <= flatT - 1; q++) {
    const rc = redAt(q, zoneL);
    if (rc.n && rc.mx < headLeft) headLeft = rc.mx;
  }
  /* prevRight: the monogram's right edge. The head carries an anti-aliased fringe that
     hugs headLeft, so "last ink left of the head" would catch the head itself; instead
     walk left and accept the first ink separated from the head by a >=3px white run. */
  let prevRight = -1;
  for (let q = Math.max(rows[0].y, zoneTop); q <= flatT - 1; q++) {
    const [xa] = chord(q);
    let gap = 0;
    for (let x = headLeft - 1; x >= xa; x--) {
      const j = (q * w + x) * 4;
      if (d[j + 3] > 128 && INKISH(d[j], d[j + 1], d[j + 2])) {
        if (gap >= 3) { if (x > prevRight) prevRight = x; break; }
        gap = 0;
      } else gap++;
    }
  }
  const splitX = Math.floor((prevRight + headLeft) / 2);
  if (headLeft < zoneL) throw new Error("head left x" + headLeft + " sits left of the head zone x" + Math.round(zoneL));
  const gapW = headLeft - prevRight - 1;
  if (gapW < Math.max(3, Math.round(0.06 * capsW)))
    throw new Error("the gap between monogram and head is " + gapW + " px — too narrow to split safely");
  if (prevRight < capsL) throw new Error("monogram ink right of the caps start — anatomy unexpected");
  let zInk = 0, zRed = 0;
  for (let q = headT; q <= flatT - 1; q++) {
    const [xa, xb] = chord(q);
    for (let x = Math.max(Math.ceil(splitX), xa); x <= xb; x++) {
      const j = (q * w + x) * 4;
      if (d[j + 3] > 128 && INKISH(d[j], d[j + 1], d[j + 2])) { zInk++; if (isRed(d[j], d[j + 1])) zRed++; }
    }
  }
  if (zRed / Math.max(1, zInk) < 0.5)
    throw new Error("head zone right of split x" + splitX + " is only " + ((100 * zRed) / Math.max(1, zInk)).toFixed(0) +
      "% strong-red (" + zRed + "/" + zInk + ") — not the red head");

  const bands = [
    { t: flatT, b: b1b, l: capsL, r: capsR, h: b1b - flatT + 1, w: capsW },
    { t: b2.t, b: b2.b, l: b2.l, r: b2.r, h: b2.b - b2.t + 1, w: b2.r - b2.l + 1 },
  ];
  const flat = { flatT, capsBot, b1b, peak, thr: Math.round(thr), capsL, capsR, zoneL: Math.round(zoneL),
    zoneTop, headT, headLeft, prevRight, splitX, redNeed, b2warm: Number(b2warm.toFixed(2)) };
  return { bands, runs: bands.map((r) => ({ ...r })), flat };
}

function bandColours(P, band) {
  const { d, w } = P;
  const brown = new Map(), red = new Map(), all = new Map();
  for (let y = band.t; y <= band.b; y++) {
    for (let x = band.l; x <= band.r; x++) {
      const j = (y * w + x) * 4;
      const r = d[j], g = d[j + 1], b = d[j + 2];
      if (WHITEISH(r, g, b) || d[j + 3] <= 128) continue;
      const k = (r >> 3) + "," + (g >> 3) + "," + (b >> 3);
      all.set(k, (all.get(k) || 0) + 1);
      if (r - g > 110 && r > 150) red.set(k, (red.get(k) || 0) + 1); else brown.set(k, (brown.get(k) || 0) + 1);
    }
  }
  const modal = (m) => { let mk = "", mn = 0; for (const [k, n] of m) if (n > mn) { mn = n; mk = k; }
    return mk ? mk.split(",").map((v) => (parseInt(v) << 3) + 4) : null; };
  return { brown: modal(brown), red: modal(red), all: modal(all), nBrown: [...brown.values()].reduce((a, b) => a + b, 0), nRed: [...red.values()].reduce((a, b) => a + b, 0) };
}

window.measure = async (name) => {
  const P = pixels(IMGS[name]);
  let alphaMin = 255, alphaMax = 0, soft = 0;
  for (let i = 3; i < P.d.length; i += 4) { const a = P.d[i]; if (a < alphaMin) alphaMin = a; if (a > alphaMax) alphaMax = a; if (a > 0 && a < 255) soft++; }
  const disc = findDisc(P);
  const fb = findBands(P, disc);
  const bands = fb.bands.map((b) => ({ ...b, colours: bandColours(P, b) }));
  return { name, w: P.w, h: P.h, alphaMin, alphaMax, softAlphaPx: soft, disc, runs: fb.runs, flat: fb.flat, bands };
};

/* edge forensics: each centre ray walked from the canvas edge INWARD to the centre,
   run-length encoded (runs merged within ±2/channel), so the disc boundary is read
   from the artifact before any detector is trusted against it */
window.scan = (name) => {
  const P = pixels(IMGS[name]);
  const { d, w, h } = P;
  const px = (x, y) => [d[(y * w + x) * 4], d[(y * w + x) * 4 + 1], d[(y * w + x) * 4 + 2], d[(y * w + x) * 4 + 3]];
  const ray = (ex, ey, dx, dy) => {
    const steps = Math.max(Math.abs(ex - (w >> 1)), Math.abs(ey - (h >> 1))) + 1;
    const runs = [];
    let prev = null;
    for (let s = 0; s < steps; s++) {
      const x = Math.min(w - 1, Math.max(0, ex + dx * s));
      const y = Math.min(h - 1, Math.max(0, ey + dy * s));
      const p = px(x, y);
      if (prev && Math.abs(p[0] - prev.c[0]) <= 2 && Math.abs(p[1] - prev.c[1]) <= 2 &&
          Math.abs(p[2] - prev.c[2]) <= 2 && Math.abs(p[3] - prev.c[3]) <= 2) {
        prev.n++;
      } else {
        if (prev) runs.push(prev);
        prev = { n: 1, c: p };
      }
    }
    if (prev) runs.push(prev);
    return runs.map((r) => r.n + "x" + r.c.join(",")).join(" ");
  };
  return {
    w, h,
    right: ray(w - 1, h >> 1, -1, 0),
    left: ray(0, h >> 1, 1, 0),
    down: ray(w >> 1, h - 1, 0, -1),
    up: ray(w >> 1, 0, 0, 1),
  };
};

window.render = async (name, geo, opt) => {
  const img = IMGS[name];
  const w = img.naturalWidth, h = img.naturalHeight;
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const P = pixels(img);
  const k = w / 1024;
  const pad = Math.max(2, Math.round(3 * k));
  const [b1, b2] = geo.bands;
  const F = geo.flat;
  /* phase 1 starts AT the flat caps top — the monogram's own fade above it must survive,
     so nothing is padded above. phase 2 takes the old B's head out of the rows between
     its arrival and the caps top, right of the split that keeps the monogram's fade. */
  const clearTop = Math.max(0, b1.t), clearBot = Math.min(h - 1, b2.b + pad);
  const fill = geo.disc.fill;
  const id = ctx.getImageData(0, 0, w, h);
  const R2 = Math.pow(geo.disc.R * 0.985, 2);
  for (let y = clearTop; y <= clearBot; y++) {
    const dy = y - geo.disc.cy;
    for (let x = Math.max(0, Math.floor(geo.disc.cx - geo.disc.R)); x <= Math.min(w - 1, Math.ceil(geo.disc.cx + geo.disc.R)); x++) {
      const dx = x - geo.disc.cx;
      if (dx * dx + dy * dy > R2) continue;
      const j = (y * w + x) * 4;
      if (INKISH(id.data[j], id.data[j + 1], id.data[j + 2])) {
        id.data[j] = fill[0]; id.data[j + 1] = fill[1]; id.data[j + 2] = fill[2]; id.data[j + 3] = 255;
      }
    }
  }
  for (let y = Math.max(0, F.headT); y < clearTop; y++) {
    const dy = y - geo.disc.cy;
    for (let x = Math.max(0, Math.floor(geo.disc.cx - geo.disc.R)); x <= Math.min(w - 1, Math.ceil(geo.disc.cx + geo.disc.R)); x++) {
      if (x < F.splitX) continue;
      const dx = x - geo.disc.cx;
      if (dx * dx + dy * dy > R2) continue;
      const j = (y * w + x) * 4;
      if (INKISH(id.data[j], id.data[j + 1], id.data[j + 2])) {
        id.data[j] = fill[0]; id.data[j + 1] = fill[1]; id.data[j + 2] = fill[2]; id.data[j + 3] = 255;
      }
    }
  }
  ctx.putImageData(id, 0, 0);

  const chord = (y) => {
    const dy = Math.min(Math.abs(y - geo.disc.cy), geo.disc.R - 1);
    return 2 * Math.sqrt(geo.disc.R * geo.disc.R - dy * dy);
  };
  const capH = (s) => { ctx.font = '800 ' + s + 'px HG'; return ctx.measureText("H").actualBoundingBoxAscent; };
  const totalAt = (s, str, tr) => { ctx.font = '800 ' + s + 'px HG'; let t = 0;
    for (const c of str) t += ctx.measureText(c).width; return t + tr * s * (str.length - 1); };
  // solve size from width, clamp to the band's own cap height, one refinement pass
  const fit = (str, tr, targetW, maxCapH) => {
    let s = targetW / totalAt(100, str, tr) * 100;
    s = Math.min(s, maxCapH / capH(100) * 100);
    const corrected = targetW / totalAt(s, str, tr) * s;
    if (corrected < s) s = corrected;
    return s;
  };
  const drawTracked = (str, size, tr, cx, baseline, colFn) => {
    ctx.font = '800 ' + size + 'px HG'; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    const ws = [...str].map((c) => ctx.measureText(c).width), trp = tr * size;
    const total = ws.reduce((a, b) => a + b, 0) + trp * (str.length - 1);
    let x = cx - total / 2;
    [...str].forEach((c, i) => { ctx.fillStyle = colFn(i); ctx.fillText(c, x, baseline); x += ws[i] + trp; });
    return { left: Math.round(cx - total / 2), right: Math.round(cx + total / 2) };
  };
  const css = (c) => "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
  const brown = b1.colours.brown || [177, 125, 64];
  const red = b1.colours.red || brown;
  const l2col = b2.colours.all || b1.colours.red || brown;

  const targetW1 = Math.min(b1.w * 1.04, 0.92 * chord(Math.min(h - 1, b1.b)));
  const targetW2 = Math.min(b2.w, 0.90 * chord(Math.min(h - 1, b2.b)));
  const s1 = fit(L1, ${TRACK1}, targetW1, b1.h);
  const s2 = fit(L2, ${TRACK2}, targetW2, b2.h);
  const cap1 = capH(s1), cap2 = capH(s2);
  const base1 = b1.t + (b1.h - cap1) / 2 + cap1;
  const base2 = b2.t + (b2.h - cap2) / 2 + cap2;
  const e1 = drawTracked(L1, s1, ${TRACK1}, geo.disc.cx, base1, (i) => css(i === ${RED_AT} ? red : brown));
  const e2 = drawTracked(L2, s2, ${TRACK2}, geo.disc.cx, base2, () => css(l2col));
  ctx.putImageData(ctx.getImageData(0, 0, w, h), 0, 0); // settle
  return { dataUrl: cv.toDataURL("image/png"), clearTop, clearBot, headT: F.headT, splitX: F.splitX,
    s1: Math.round(s1 * 10) / 10, s2: Math.round(s2 * 10) / 10, e1, e2 };
};
</script>`;

/* ---------------------------------------------------------------- chrome session (crest.mjs's rail) */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withChrome(fn) {
  const profile = mkdtempSync(join(tmpdir(), "markreword-"));
  const fontB64 = readFileSync(join(ROOT, "fonts/hanken-grotesk-latin.woff2")).toString("base64");
  const assetsJs = JSON.stringify(Object.fromEntries(ASSETS.map((p) =>
    [p, "data:image/png;base64," + stripProfileChunks(readFileSync(join(ROOT, p))).toString("base64")])));
  const page = join(profile, "page.html");
  writeFileSync(page, PAGE(assetsJs, fontB64));

  let chrome, ws, nextId = 0;
  const pending = new Map();
  const onMessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const w = pending.get(m.id); pending.delete(m.id);
      m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result); }
  };
  const send = (method, params) => new Promise((res, rej) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error("CDP " + method + " timeout")); }, 60000);
    pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } });
    try { ws.send(JSON.stringify({ id, method, params: params || {} })); }
    catch (e) { clearTimeout(timer); pending.delete(id); rej(e); }
  });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("page threw: " + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  try {
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new",
      "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
      "--allow-file-access-from-files", "--window-size=600,400", "about:blank",
    ], { stdio: "ignore", detached: true });
    const portFile = join(profile, "DevToolsActivePort");
    let real = 0;
    for (let i = 0; i < 80 && !real; i++) { await sleep(150);
      try { real = Number(readFileSync(portFile, "utf8").split("\n")[0].trim()); } catch (e) {} }
    if (!real) throw new Error("chrome never wrote its DevToolsActivePort");
    const target = (await (await fetch(`http://127.0.0.1:${real}/json/list`)).json()).find((p) => p.type === "page");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = onMessage;
      setTimeout(() => rej(new Error("devtools socket never opened")), 15000); });
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Page.navigate", { url: "file://" + page });
    for (let i = 0; i < 100; i++) { if (await ev("document.readyState==='complete'?1:0")) break; await sleep(100); }
    const n = await ev("window.boot()");
    if (n !== ASSETS.length) throw new Error("booted " + n + " of " + ASSETS.length + " assets");
    await fn(ev);
  } finally {
    try { ws && ws.close(); } catch (e) {}
    if (chrome && chrome.pid) {
      try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) { try { chrome.kill("SIGKILL"); } catch (e2) {} }
      await sleep(300);
    }
    try { rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

/* ---------------------------------------------------------------- run */
const RUNS = ASSETS.map((p) => ({ path: p, name: p.split("/").pop().replace(".png", "") }));

await withChrome(async (ev) => {
  mkdirSync(OUT, { recursive: true });
  let failures = 0;
  for (const run of RUNS) {
    if (SCAN) {
      const s = await ev(`window.scan(${JSON.stringify(run.path)})`);
      console.log(`\n== ${run.path} ${s.w}x${s.h}`);
      for (const k of ["right", "left", "down", "up"]) console.log(`   ${k}: ${s[k]}`);
      continue;
    }
    let geo;
    try { geo = await ev(`window.measure(${JSON.stringify(run.path)})`); }
    catch (e) { console.log(`\n== ${run.path}\n   !! ${e.message}`); failures++; continue; }
    console.log(`\n== ${run.path}  ${geo.w}x${geo.h}  alpha ${geo.alphaMin}..${geo.alphaMax}` +
      (geo.softAlphaPx ? `  SOFT-ALPHA px: ${geo.softAlphaPx}` : ""));
    console.log("   disc:", JSON.stringify({ cx: Math.round(geo.disc.cx), cy: Math.round(geo.disc.cy), R: Math.round(geo.disc.R), fill: geo.disc.fill, field: geo.disc.field }));
    console.log("   edge insets:", JSON.stringify(geo.disc.insets));
    console.log("   flat:", JSON.stringify(geo.flat));
    console.log("   ink runs:", geo.runs.map((r) => `y${r.t}-${r.b} x${r.l}-${r.r} (${r.w}x${r.h})`).join("  "));
    if (geo.bands.length < 2) { console.log("   !! fewer than two wording bands — refusing this asset"); failures++; continue; }
    for (const [i, b] of geo.bands.entries()) {
      const c = b.colours;
      console.log(`   band${i + 1}: y${b.t}-${b.b} (${b.w}x${b.h}) brown=${c.brown} red=${c.red} all=${c.all} (brownPx=${c.nBrown} redPx=${c.nRed})`);
    }
    if (MEASURE_ONLY) continue;
    const out = await ev(`window.render(${JSON.stringify(run.path)}, ${JSON.stringify(geo)})`);
    writeFileSync(join(OUT, run.name + ".png"), Buffer.from(out.dataUrl.split(",")[1], "base64"));

    // assertions, in pixels, from the two decoded rasters
    const oldP = pngPixels(readFileSync(join(ROOT, run.path)));
    const newP = pngPixels(readFileSync(join(OUT, run.name + ".png")));
    if (oldP.w !== newP.w || oldP.h !== newP.h) { console.log("   !! size changed"); failures++; continue; }
    const changed = (y0, y1, x0, x1) => {
      let n = 0, maxd = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * oldP.w + x) * oldP.ch, j = (y * newP.w + x) * newP.ch;
        const dd = Math.max(Math.abs(oldP.data[i] - newP.data[j]), Math.abs(oldP.data[i + 1] - newP.data[j + 1]), Math.abs(oldP.data[i + 2] - newP.data[j + 2]));
        if (dd > 2) { n++; if (dd > maxd) maxd = dd; }
      }
      return { n, maxd };
    };
    const above = changed(0, out.headT, 0, oldP.w);                    // nothing above the old head moves
    const kept = changed(out.headT, out.clearTop, 0, out.splitX);      // the monogram's fade left of the split stays
    const head = changed(out.headT, out.clearTop, out.splitX, oldP.w); // the head clear (informational)
    const band = changed(out.clearTop, out.clearBot + 1, 0, oldP.w);   // the wording bands
    const below = changed(out.clearBot + 1, oldP.h, 0, oldP.w);        // nothing below the tagline moves
    let spill = 0;
    const R2 = Math.pow(geo.disc.R * 0.99, 2);
    for (let y = 0; y < oldP.h; y++) for (let x = 0; x < oldP.w; x++) {
      const i = (y * oldP.w + x) * oldP.ch, j = (y * newP.w + x) * newP.ch;
      const dd = Math.max(Math.abs(oldP.data[i] - newP.data[j]), Math.abs(oldP.data[i + 1] - newP.data[j + 1]), Math.abs(oldP.data[i + 2] - newP.data[j + 2]));
      if (dd > 2) { const dx = x - geo.disc.cx, dy = y - geo.disc.cy; if (dx * dx + dy * dy > R2) spill++; }
    }
    // the red accent must still paint in line 1's rows
    let redNew = 0;
    const b1 = geo.bands[0];
    for (let y = b1.t; y <= b1.b; y++) for (let x = 0; x < newP.w; x++) {
      const j = (y * newP.w + x) * newP.ch;
      if (newP.data[j] - newP.data[j + 1] > 110 && newP.data[j] > 150 && newP.data[j + 3] > 128) redNew++;
    }
    console.log(`   assert: above ${above.n} (max d${above.maxd}) | kept-left ${kept.n} | head-zone ${head.n} px cleared | in-band ${band.n} (max d${band.maxd})` +
      ` | below ${below.n} | spill outside disc ${spill} | red px in line1 ${redNew}` +
      ` | sizes s1=${out.s1} s2=${out.s2} extents ${JSON.stringify(out.e1)}/${JSON.stringify(out.e2)}`);
    if (above.n > 0 || kept.n > 0 || spill > 0 || band.n < 1 || below.n > 0 || redNew < 1) failures++;
  }
  console.log(SCAN
    ? `\n==== markreword --scan: ${RUNS.length} rays dumped, no candidates written ====`
    : `\n==== markreword: ${RUNS.length - failures}/${RUNS.length} clean, candidates in ${OUT} ====`);
  if (failures) process.exitCode = 1;
});

if (APPLY) {
  for (const run of RUNS) {
    copyFileSync(join(OUT, run.name + ".png"), join(ROOT, run.path));
    console.log("applied " + run.path);
  }
}
