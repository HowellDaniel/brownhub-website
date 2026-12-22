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

/* Two plates, because the mark ships in two compositions:
   disc  — the wording sits inside a round white plate, so clearing means painting the
           plate's own fill back and the clear area is clipped to 0.985R.
   clear — the downloadable lockups (images/brand) are ink on transparency, cut out of
           tools/logo-master.pdf by tools/logomaster.swift. There is no plate to paint
           back: clearing means erasing to alpha 0, and the only boundary the artwork
           has is its own opaque footprint. That is wider than its ink: the old B's
           knockout halo is white and runs two columns past the last brown stroke. */
const ASSETS = [
  { path: "images/logo.png" },
  { path: "icons/apple-touch-icon.png" },
  { path: "icons/icon-192.png" },
  { path: "icons/icon-512.png" },
  { path: "icons/maskable-512.png" },
  { path: "icons/store-1024.png" },
  { path: "images/brand/brownhub-logo-512.png", plate: "clear" },
  { path: "images/brand/brownhub-logo-1024.png", plate: "clear" },
];
/* The six disc assets are already reworded, and findBands refuses to measure new art (no
   old red head to find), so a run over the whole list would fail on six of eight. --assets
   narrows a run to the stale ones by path substring; --apply only ever copies what ran. */
const ONLY = (process.argv.find((x) => x.startsWith("--assets=")) || "").slice(9)
  .split(",").map((s) => s.trim()).filter(Boolean);
const SELECT = ONLY.length ? ASSETS.filter((a) => ONLY.some((s) => a.path.includes(s))) : ASSETS;
if (!SELECT.length) throw new Error("--assets matched none of " + ASSETS.map((a) => a.path).join(" "));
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

/* ---------------------------------------------------------------- the raster donor
   The two downloadable lockups are ink on transparency cut straight from the vector master,
   and in that composition the monogram's brown leg runs DOWN THROUGH the old oversized red B,
   which is painted over it and whose transparent stroke bites a white halo out of it. The rows
   the reword must repaint are precisely the rows the lockup cannot see for itself, so a blind
   rectangle erase leaves the leg ending twenty-odd rows early with a notch on top and leaves
   the halo's opaque white sitting in the file.

   icons/favicon-512.png is the monogram alone from the favicon ladder: the same artwork, never
   occluded. It is the shape oracle for the head zone. It supplies SHAPE and ALPHA only — the
   colour always comes from the lockup's own modal brown, because the favicon's own ink is not
   guaranteed to be the lockup's. The donor is already anti-aliased (2,757 px between alpha 9
   and 246 at 512), so the heal pays the donor's alpha rather than a hard silhouette; a hard one
   grows the healed leg a harder edge than the leg above it and the seam shows.

   Both lockups are an integer multiple of the donor's 512 (1x and 2x, proven by the stem-width
   solve below), which is why no vector render step is needed — and why the vector master stays
   out of this file entirely. tools/logo-master.svg still bakes the OLD wording and its .fil2
   leaks red into any class-hide render, so it could not be the donor even if we wanted one. */
const DONOR = "icons/favicon-512.png";
const DONOR_IOU = 0.95;

/* ---------------------------------------------------------------- page-side surgery script
   One page holds the font and all six images; Node calls measure()/render() per asset. */
const PAGE = (assetsJs, fontB64, donorJs) => `<!doctype html><meta charset="utf-8">
<style>@font-face{font-family:HG;font-weight:800;font-style:normal;
src:url(data:font/woff2;base64,${fontB64}) format("woff2")}</style>
<script>
const IMGS = {};
let DONORP = null;
window.boot = async () => {
  const srcs = ${assetsJs};
  await Promise.all(Object.entries(srcs).map(([n, u]) => new Promise((res, rej) => {
    const i = new Image(); i.onload = () => { IMGS[n] = i; res(); }; i.onerror = () => rej(new Error("img " + n));
    i.src = u;
  })));
  /* the donor is pinned by its own geometry, not by its filename: the whole solve assumes a 512
     monogram so both lockups land on an integer scale. A resampled donor still decodes fine and
     would silently heal the leg at the wrong size. */
  const d = await new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(pixels(i)); i.onerror = () => rej(new Error("donor image failed"));
    i.src = ${donorJs};
  });
  if (d.w !== 512 || d.h !== 512) throw new Error("donor is " + d.w + "x" + d.h + ", not the 512 monogram the heal scales from");
  let dOpaque = 0;
  for (let i = 3; i < d.d.length; i += 4) if (d.d[i] > 128) dOpaque++;
  if (dOpaque < 40000) throw new Error("donor holds only " + dOpaque + " opaque px — that is not the monogram alone");
  DONORP = d;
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

/* ---------------------------------------------------------------- the head-zone heal
   Landmarks. The monogram's crossbar is the topmost warm run of any width right of xFrom, and
   the stem below it is the first narrower run of steady width after it. The STEM is the scale
   and translation reference, never the crossbar: the crossbar's left end is where the monogram
   fades out, so seeding from it lands the search on the wrong feature (measured IoU 59.6%).
   The width threshold is relative to the image, not absolute — an absolute px gate that suits a
   512 file finds no bar at all once the same artwork is the 2x arm (measured: scale 0.7541,
   IoU 7.0%). */
const isRedPx = (P, x, y) => { const j = (y * P.w + x) * 4;
  return P.d[j + 3] > 128 && P.d[j] - P.d[j + 1] > 110 && P.d[j] > 150; };
/* Warm only for LANDMARKS. For the heal's own keep/repaint decision this is not enough: the old
   B's pink edge blends survive it (a (244,139,142) pixel reads warm yet is plainly not the leg),
   which is why own() below measures distance to the asset's modal brown instead. */
const isWarmPx = (P, x, y) => { const j = (y * P.w + x) * 4;
  return P.d[j + 3] > 128 && P.d[j] - P.d[j + 1] > 25 && !isRedPx(P, x, y); };
/* any non-white ink: the alignment gate's own yardstick. Deliberately NOT warm||red, because a
   hue test would quietly drop whatever else the mark carries and inflate the agreement. */
const inkPx = (P, x, y) => { const j = (y * P.w + x) * 4;
  return P.d[j + 3] > 128 && Math.min(P.d[j], P.d[j + 1], P.d[j + 2]) < 232; };
function warmRun(P, y, xFrom) {
  let x0 = -1, x1 = -1, gap = 0;
  for (let x = xFrom; x < P.w; x++) {
    if (isWarmPx(P, x, y)) { if (x0 < 0) x0 = x; x1 = x; gap = 0; }
    else if (x0 >= 0 && ++gap > 2) break;
  }
  return x0 < 0 ? null : { x0, x1, w: x1 - x0 + 1 };
}
function monogram(P, xFrom) {
  const wide = Math.round(P.w * 0.18);
  let bar = null;
  for (let y = 0; y < P.h && !bar; y++) {
    const r = warmRun(P, y, xFrom);
    if (!r || r.w < wide) continue;
    let y1 = y;
    while (y1 + 1 < P.h) { const n = warmRun(P, y1 + 1, xFrom); if (n && n.w >= wide) y1++; else break; }
    bar = { y0: y, y1, x0: r.x0, x1: r.x1 };
  }
  if (!bar) throw new Error("no crossbar right of x" + xFrom + " at width>=" + wide);
  let stem = null;
  for (let y = bar.y1 + 1; y < P.h; y++) {
    const r = warmRun(P, y, xFrom);
    if (!r || r.w >= wide) continue;
    stem = { y0: y, y1: y, w: r.w, x0: r.x0, x1: r.x1 };
    for (let z = y + 1; z < P.h; z++) { const n = warmRun(P, z, xFrom); if (n && Math.abs(n.w - stem.w) <= 1) stem.y1 = z; else break; }
    break;
  }
  if (!stem) throw new Error("no stem band after the crossbar");
  return { bar, stem };
}

/* Solve the donor's placement from the mark's own geometry, then refuse if it is not trusted.
   The window is the whole monogram above headT, so the gate measures agreement across the body
   of the mark rather than a few rows. */
function donorFit(T, splitX, headT) {
  const ds = monogram(DONORP, Math.round(DONORP.w * 0.7));
  const ts = monogram(T, splitX + 4);
  const s = ts.stem.w / ds.stem.w;
  const monTop = ts.bar.y0;
  const strict = (x, y, dx, dy) => donorView(s, dx, dy).strict(x, y);
  const probe = (dx, dy) => {
    let both = 0, onlyT = 0, onlyD = 0;
    for (let y = monTop; y < headT; y++) for (let x = 0; x < T.w; x++) {
      const t = inkPx(T, x, y), d = strict(x, y, dx, dy);
      if (t && d) both++; else if (t) onlyT++; else if (d) onlyD++;
    }
    return { iou: both / Math.max(1, both + onlyT + onlyD), both, onlyT, onlyD };
  };
  /* seeded from the stem's own top-left corner, never from the crossbar */
  const seedX = ts.stem.x0 - Math.round(ds.stem.x0 * s), seedY = ts.stem.y0 - Math.round(ds.stem.y0 * s);
  let best = { dx: seedX, dy: seedY, iou: -1 };
  for (let oy = -16; oy <= 16; oy++) for (let ox = -16; ox <= 16; ox++) {
    const dx = seedX + ox, dy = seedY + oy, iou = probe(dx, dy).iou;
    if (iou > best.iou) best = { dx, dy, iou };
  }
  return { ...best, ...probe(best.dx, best.dy), s, monTop, ts, ds };
}

/* One mapping between the two files, shared by every consumer: without it a later tweak to the
   scale or the offset lands in one of the three passes and not the others, which is how an
   alignment gate passes over a heal that is still in the wrong place. */
function donorView(s, dx, dy) {
  const alpha = (x, y) => { const vx = Math.round((x - dx) / s), vy = Math.round((y - dy) / s);
    return vx >= 0 && vy >= 0 && vx < DONORP.w && vy < DONORP.h ? DONORP.d[(vy * DONORP.w + vx) * 4 + 3] : 0; };
  const strict = (x, y) => alpha(x, y) > 128;
  return { alpha, strict,
    near: (x, y) => { for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (strict(x + ox, y + oy)) return true; return false; },
    interior: (x, y) => strict(x - 1, y) && strict(x + 1, y) && strict(x, y - 1) && strict(x, y + 1) };
}
/* is this pixel, as it stands in the buffer being worked, still the asset's own brown? A hue test
   is not enough here — see isWarmPx. The worst of the old B's edge blends, (244,139,142), sits 78
   off the leg's own (176,124,64) on its furthest channel, so TOL 40 rejects it outright. */
const TOL = 40;
const ownBrown = (buf, w, x, y, mk) => { const j = (y * w + x) * 4;
  return buf[j + 3] > 128 && Math.max(Math.abs(buf[j] - mk[0]), Math.abs(buf[j + 1] - mk[1]), Math.abs(buf[j + 2] - mk[2])) <= TOL; };
/* A second, stricter test for the pixels the donor says sit inside the leg. TOL answers "is this
   brown", which is the right question at a shape's edge and the wrong one in a flat fill: the leg
   is one exact colour, so an in-fill pixel merely close to it is a blend that will read as a
   hairline. This is how the old knockout's top row survived — (180,131,75), 22 L1 off the fill and
   under every colour threshold in the rig, sitting as a single row in the middle of a flat leg
   where the white it blended with has just been erased. */
const exactInk = (buf, w, x, y, mk) => { const j = (y * w + x) * 4;
  return buf[j + 3] > 128 && buf[j] === mk[0] && buf[j + 1] === mk[1] && buf[j + 2] === mk[2]; };

/* The heal itself. Every pixel of the head zone right of the split gets exactly one of five
   answers, and each is counted so a silent regression shows as a number moving:
     paint      donor covers it fully, asset already had ink there -> repainted at donor alpha
     paintFill  donor covers it fully, asset was bare -> the leg extends into rows the halo hid
     ramp       donor covers it with partial alpha -> the donor's own AA edge, not a hard cut
     wipe       donor covers nothing here -> transparency (the old B's head and its white halo)
     wipeSoft   same, but the survivor held soft alpha -> invisible to a "> 128" test, and it
                flattens as a pale fringe of the halo that was just erased beside it
     keepOwn    already the leg's exact fill deep inside the donor -> left untouched. Not "close to
                the fill": a near-miss inside a flat fill is a blend row, and it shows as a hairline. */
function healHead(id, T, fit, mk, splitX, xHi, healTop, clearTop) {
  const D = donorView(fit.s, fit.dx, fit.dy), buf = id.data;
  const cnt = { paint: 0, paintFill: 0, ramp: 0, wipe: 0, wipeSoft: 0, keepOwn: 0 };
  for (let y = healTop; y < clearTop; y++) for (let x = splitX; x <= xHi; x++) {
    const j = (y * T.w + x) * 4, op = buf[j + 3] > 128, a = D.alpha(x, y), isOwn = ownBrown(buf, T.w, x, y, mk);
    if (a > 0) {
      if (a >= 250 && isOwn && exactInk(buf, T.w, x, y, mk)) { cnt.keepOwn++; continue; }
      buf[j] = mk[0]; buf[j + 1] = mk[1]; buf[j + 2] = mk[2]; buf[j + 3] = a;
      if (a < 250) cnt.ramp++; else if (op) cnt.paint++; else cnt.paintFill++;
      continue;
    }
    if (isOwn && D.near(x, y)) continue;
    /* Nothing soft can reach that exemption: ownBrown requires alpha > 128. So a donor-denied
       pixel here is halo rim whatever its alpha, and clearing only the opaque ones used to leave
       67 near-white rows one step below the gate on the 512 lockup, 47 on the 1024. */
    if (buf[j + 3] > 0) { buf[j + 3] = 0; if (op) cnt.wipe++; else cnt.wipeSoft++; }
  }
  return cnt;
}

/* The knockout halo is a block of opaque white, so its top edge arrives as a row of near-white
   pixels at alpha around 15. headZoneTop cannot see them (its test is on opaque ink) and widening
   that walk would let the heal repaint rows above the mark that are already correct, which is the
   one invariant the "nothing above moved" window exists to hold. So the rim is removed on its own
   terms instead: a clear plate's ink is brown or red, never near-white, and the donor carries no
   pale pixel at any alpha, so a pale survivor cannot be artwork the heal wanted there. */
function paleRimClear(id, T, splitX, xHi, healTop) {
  const buf = id.data; let n = 0, top = healTop, bot = healTop - 1;
  for (let y = 0; y < healTop; y++) for (let x = splitX; x <= xHi; x++) {
    const j = (y * T.w + x) * 4;
    if (buf[j + 3] === 0 || INKISH(buf[j], buf[j + 1], buf[j + 2])) continue;
    buf[j + 3] = 0; n++; if (y < top) top = y; if (y > bot) bot = y;
  }
  return { n, top, bot };
}

/* The asset's own paint, from the un-occluded part of its leg: the modal warm brown inside the
   stem box the landmark pass just found. Anything else (a palette constant, the donor's colour)
   would make the healed leg a different brown from the leg above it. */
function stemBrown(T, stem) {
  const tally = new Map();
  for (let y = stem.y0; y <= stem.y1; y++) for (let x = stem.x0; x <= stem.x1; x++) {
    if (!isWarmPx(T, x, y)) continue;
    const j = (y * T.w + x) * 4, k = T.d[j] + "," + T.d[j + 1] + "," + T.d[j + 2];
    tally.set(k, (tally.get(k) || 0) + 1);
  }
  if (!tally.size) throw new Error("the leg's stem box y" + stem.y0 + "-" + stem.y1 + " x" + stem.x0 + "-" + stem.x1 + " holds no warm ink to copy");
  return [...tally].sort((a, b) => b[1] - a[1])[0];
}

/* healTop: the halo usually begins a few rows above the head the band detector found, so walk up
   from headT while each row still has material work to do. "Material" means the donor covers it,
   the leg's exact fill does NOT, the asset is opaque there, and it is not on the donor's edge —
   four conditions, because any one alone is satisfied by ordinary AA noise. The second test has to
   be exactness rather than the TOL hue window, or a row that is brown-but-blended reads as done and
   the walk stops below it: that is how y669 on the 1024 lockup stayed outside the healed band. */
function headZoneTop(id, T, fit, mk, splitX, xHi, headT) {
  const D = donorView(fit.s, fit.dx, fit.dy), buf = id.data;
  const need = (y) => { let n = 0;
    for (let x = splitX; x <= xHi; x++) {
      if (!D.strict(x, y) || !D.interior(x, y)) continue;
      const j = (y * T.w + x) * 4;
      if (buf[j + 3] > 128 && !exactInk(buf, T.w, x, y, mk)) n++;
    }
    return n; };
  let top = headT;
  for (let y = headT - 1; y >= 0; y--) { if (need(y) < 3) break; top = y; }
  return top;
}

/* The head zone measured AFTER both passes have run, on the buffer that is about to be written.
   Kept in the page rather than re-derived in Node so it reads the same TOL and the same donor
   mapping the heal used — an assertion built from a second copy of the offsets would happily
   agree with a heal that drifted. Three defects it can see and the blind rectangle could not:
     offBrown  anything left that is not the leg's own brown (the old B's blends, the halo rim)
     missInk   the donor covering a row the output left bare (a leg cut short)
     white     opaque white surviving anywhere in the zone (the knockout halo itself)
     softStray  donor-denied pixel left at soft alpha (the halo rim a "> 128" test walks past)
     flatOff   an opaque pixel well inside the donor's leg that is not the fill EXACTLY. offBrown
               cannot see this class: it allows TOL 40, and the erase band's blend rows sit around
               22 L1 off, which is invisible in a flat field and unmistakable as a hairline. */
function headGate(id, T, fit, mk, splitX, xHi, healTop, clearTop) {
  const D = donorView(fit.s, fit.dx, fit.dy), buf = id.data;
  const g = { healPx: 0, opaque: 0, offBrown: 0, offBox: null, white: 0, red: 0, missInk: 0, donorPx: 0, softStray: 0, flatOff: 0, flatBox: null };
  let box = null, fbox = null;
  for (let y = healTop; y < clearTop; y++) for (let x = splitX; x <= xHi; x++) {
    g.healPx++;
    const j = (y * T.w + x) * 4, op = buf[j + 3] > 128, strict = D.strict(x, y);
    const [r, gg, b] = [buf[j], buf[j + 1], buf[j + 2]];
    if (strict) g.donorPx++;
    if (strict && !op) g.missInk++;
    if (!op && buf[j + 3] > 0 && D.alpha(x, y) === 0) g.softStray++;
    if (!op) continue;
    g.opaque++;
    if (Math.min(r, gg, b) >= 232) g.white++;
    if (r - gg > 110 && r > 150) g.red++;
    if (D.interior(x, y) && (r !== mk[0] || gg !== mk[1] || b !== mk[2])) {
      g.flatOff++;
      fbox = fbox ? { x0: Math.min(fbox.x0, x), x1: Math.max(fbox.x1, x), y0: Math.min(fbox.y0, y), y1: Math.max(fbox.y1, y) }
        : { x0: x, x1: x, y0: y, y1: y };
    }
    if (!ownBrown(buf, T.w, x, y, mk)) {
      g.offBrown++;
      box = box ? { x0: Math.min(box.x0, x), x1: Math.max(box.x1, x), y0: Math.min(box.y0, y), y1: Math.max(box.y1, y) }
        : { x0: x, x1: x, y0: y, y1: y };
    }
  }
  g.offBox = box;
  g.flatBox = fbox;
  return g;
}

/* Opaque white across the whole finished file is asserted Node-side, on the decoded output PNG
   rather than on the page's working buffer: the count has to describe the bytes that will ship,
   and the page buffer is still pre-text when the heal finishes. */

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

/* The clear plate — no disc to find. tools/logomaster.swift cuts the lockup out of the
   vector master by scaling the page around the measured ink box, so the artwork arrives as
   ink on transparency with the canvas centred on it. That makes the artwork's own footprint
   the only boundary the file owns: it becomes the row window, the row span, and the spill gate.
   Refused if the box touches a canvas edge (a clipped mark cannot bound anything). It is
   NOT required to be centred: the old tagline trails a decorative rule to the right, so the
   rule — not the lettering — sets the box's right edge. The offset is reported as a fact and
   the drawing axis comes from the caps band, which is the row the new wording replaces.

   The footprint is measured on OPACITY, not on the chromatic INKISH test. That distinction is
   the whole defect this file exists to fix: the old B's knockout halo is opaque WHITE, so an
   INKISH box stops short of it — measured 2026-12-22, x486 against a halo reaching x488 on the
   512, and x973 against x976 on the 1024. A box bounded that way cannot erase the halo it is
   supposed to own, and the erase's right columns were never visited. */
function findClear(P) {
  const { d, w, h } = P;
  let x0 = w, x1 = -1, y0 = h, y1 = -1, ink = 0, solid = 0, pale = 0, alphaMin = 255;
  let sx0 = w, sx1 = -1, sy0 = h, sy1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    if (d[j + 3] < alphaMin) alphaMin = d[j + 3];
    /* The soft box is the artwork's real extent; the strict box is only what a "> 128" predicate
       can see. They differ by exactly the AA rim, and an erase bounded by the strict one leaves
       that rim behind as a hairline detached from everything around it. */
    if (d[j + 3] > 0) {
      if (x < sx0) sx0 = x; if (x > sx1) sx1 = x;
      if (y < sy0) sy0 = y; if (y > sy1) sy1 = y;
    }
    if (d[j + 3] <= 128) continue;
    solid++;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (INKISH(d[j], d[j + 1], d[j + 2])) ink++; else pale++;
  }
  if (!ink) throw new Error("the canvas holds no ink");
  if (alphaMin >= 250) throw new Error("the canvas is fully opaque — this is a plate, not ink on transparency");
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (x0 < 2 || y0 < 2 || x1 > w - 3 || y1 > h - 3)
    throw new Error("the footprint " + x0 + "," + y0 + "-" + x1 + "," + y1 + " touches the canvas edge — the mark is clipped");
  /* R drives every proportional window (redNeed, winH, the head zone), so it is stated in
     the same currency as the disc's: half the plate's own span.
     pale is reported inside the box because it is the box's reason for being opacity-based:
     every one of those pixels is the old B's knockout, and the erase has to be able to reach it. */
  return { cx, cy, R: Math.max(bw, bh) / 2, fill: [0, 0, 0], field: null,
    rect: { x0, y0, x1, y1, sx0, sy0, sx1, sy1, w: bw, h: bh, ink, pale },
    insets: { left: x0, right: w - 1 - x1, up: y0, down: h - 1 - y1 },
    centreOffset: [Number((cx - (w - 1) / 2).toFixed(1)), Number((cy - (h - 1) / 2).toFixed(1))], parts: [] };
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
  /* The plate decides what a row can see: a disc's chord, or the lockup's own footprint. */
  const span = (y) => disc.rect
    ? [disc.rect.x0, disc.rect.x1]
    : [disc.cx - Math.sqrt(Math.max(0, disc.R * disc.R - Math.pow(y - disc.cy, 2))) * 0.97,
       disc.cx + Math.sqrt(Math.max(0, disc.R * disc.R - Math.pow(y - disc.cy, 2))) * 0.97];
  const win = disc.rect
    ? [disc.rect.y0, disc.rect.y1 + 1]
    : [Math.floor(disc.cy - disc.R), Math.ceil(disc.cy + disc.R)];
  const rows = [];
  for (let y = Math.max(0, win[0]); y < Math.min(h, win[1]); y++) {
    const [xa, xb] = span(y);
    let ink = 0, warm = 0, minX = w, maxX = -1;
    for (let x = Math.max(0, Math.floor(xa)); x <= Math.min(w - 1, Math.ceil(xb)); x++) {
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
    const [a, b] = span(y);
    return [Math.max(0, Math.floor(a)), Math.min(w - 1, Math.ceil(b))];
  };
  const rowAt = (y) => rows[y - rows[0].y];

  if (!rows.length || !rows.some((r) => r.ink >= need))
    throw new Error(disc.rect ? "no ink inside the footprint" : "no ink inside the disc");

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
    throw new Error("the plate's bottommost ink block y" + b2.t + "-" + b2.b + " is warm (" +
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

  /* crown: the old letters' overshoot, which no row census can see. flatT is the flat CAP line,
     but round letters lean above it by a row or two, and those rows fail both floors the walk
     uses — thr is a magnitude test (a crown carries ~20 px against a band peak in the hundreds)
     and rows[] needs alpha > 128 (the lean's top row peaks at 102). A wipe keyed to flatT
     therefore leaves a copper tip printed in the gap above the new wording: 25x2 px at x278-302
     y732-733 on the 1024 lockup, 14x1 at x138-151 y366 on the 512, both found by connected
     component, not by row counts. So ask the artwork instead of the histogram: flood up from the
     band's own first row through anything with coverage, and whatever it reaches is the band.
     Red is refused — the monogram's strokes run down through these rows and are not wording —
     and the climb is capped at a few percent of the band height so a mis-seeded flood cannot
     eat the mark. */
  const climb = Math.max(3, Math.round(0.05 * (b1b - flatT + 1)));
  const cL = Math.max(0, capsL - 2);
  const cR = Math.min(w - 1, capsR + 2);
  const topRow = Math.max(rows[0].y, flatT - climb);
  const paintedAt = (x, y) => { const j = (y * w + x) * 4; return d[j + 3] > 0 && !isRed(d[j], d[j + 1]); };
  const seen = new Uint8Array((flatT - topRow + 1) * w);
  const at = (x, y) => (y - topRow) * w + x;
  const stack = [];
  const seedRuns = [];
  for (let x = cL; x <= cR; x++) {
    if (!paintedAt(x, flatT)) continue;
    seen[at(x, flatT)] = 1; stack.push([x, flatT]);
    const last = seedRuns.length ? seedRuns[seedRuns.length - 1] : null;
    if (last && last[1] === x - 1) last[1] = x; else seedRuns.push([x, x]);
  }
  /* Containment is what keeps the flood honest: an overshoot always sits over the letter it
     overshoots, so a pixel the walk reaches that no cap-line run covers is not the band's crown
     but whatever the artwork holds above it — the monogram on a tight lockup. Recording only
     contained pixels makes the erase conservative; a crown that cannot be proven stays put and the
     census below reports the strip it left dirty instead of the tool quietly eating the mark. */
  const overLetter = (x) => seedRuns.some((r) => x >= r[0] - 1 && x <= r[1] + 1);
  const crownSet = [];
  let crownDrop = 0;
  while (stack.length) {
    const [x, y] = stack.pop();
    if (y < flatT) { if (overLetter(x)) crownSet.push([x, y]); else crownDrop++; }
    for (const [qx, qy] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (qx < cL || qx > cR || qy < topRow || qy > flatT) continue;
      const i = at(qx, qy);
      if (seen[i]) continue;
      seen[i] = 1;
      if (paintedAt(qx, qy)) stack.push([qx, qy]);
    }
  }
  crownSet.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  const crown = [];
  for (const [x, y] of crownSet) {
    const last = crown.length ? crown[crown.length - 1] : null;
    if (last && last[0] === y && last[2] === x - 1) last[2] = x; else crown.push([y, x, x]);
  }
  const crownTop = crown.length ? crown[0][0] : flatT;

  const bands = [
    { t: flatT, b: b1b, l: capsL, r: capsR, h: b1b - flatT + 1, w: capsW },
    { t: b2.t, b: b2.b, l: b2.l, r: b2.r, h: b2.b - b2.t + 1, w: b2.r - b2.l + 1 },
  ];
  const flat = { flatT, capsBot, b1b, peak, thr: Math.round(thr), capsL, capsR, zoneL: Math.round(zoneL),
    zoneTop, headT, headLeft, prevRight, splitX, redNeed, climb, crownTop, crown, crownDrop,
    b2warm: Number(b2warm.toFixed(2)) };
  return { bands, runs: bands.map((r) => ({ ...r })), flat };
}

function bandColours(P, band) {
  const { d, w } = P;
  /* The vote is bucketed so a flat fill cannot be outvoted by its own AA, but the colour returned
     must be a colour the artwork actually paints. Returning the bucket's midpoint put the new
     wordmark up to 4 units per channel off the monogram it sits under — measured 2026-12-22 on all
     three lockups that had a flat fill to compare against: leg 176,124,64 against a 180,124,68
     wordmark on both brand PNGs, leg 177,125,64 against 180,124,68 on store-1024, leg 177,125,64
     against 172,124,60 on images/logo.png — one lockup carrying two browns. */
  const vote = (m, bucket, exact) => { const g = m.get(bucket); if (g) g.set(exact, (g.get(exact) || 0) + 1); else m.set(bucket, new Map([[exact, 1]])); };
  const brown = new Map(), red = new Map(), all = new Map();
  for (let y = band.t; y <= band.b; y++) {
    for (let x = band.l; x <= band.r; x++) {
      const j = (y * w + x) * 4;
      const r = d[j], g = d[j + 1], b = d[j + 2];
      if (WHITEISH(r, g, b) || d[j + 3] <= 128) continue;
      const k = (r >> 3) + "," + (g >> 3) + "," + (b >> 3), e = r + "," + g + "," + b;
      vote(all, k, e);
      if (r - g > 110 && r > 150) vote(red, k, e); else vote(brown, k, e);
    }
  }
  const modal = (m) => { let bk = "", bn = 0;
    for (const [k, g] of m) { let n = 0; for (const v of g.values()) n += v; if (n > bn) { bn = n; bk = k; } }
    if (!bk) return null;
    let ek = "", en = 0; for (const [e, n] of m.get(bk)) if (n > en) { en = n; ek = e; }
    return ek.split(",").map(Number); };
  const count = (m) => [...m.values()].reduce((a, g) => a + [...g.values()].reduce((x, y) => x + y, 0), 0);
  return { brown: modal(brown), red: modal(red), all: modal(all), nBrown: count(brown), nRed: count(red) };
}

window.measure = async (name, plate) => {
  const P = pixels(IMGS[name]);
  let alphaMin = 255, alphaMax = 0, soft = 0;
  for (let i = 3; i < P.d.length; i += 4) { const a = P.d[i]; if (a < alphaMin) alphaMin = a; if (a > alphaMax) alphaMax = a; if (a > 0 && a < 255) soft++; }
  const disc = plate === "clear" ? findClear(P) : findDisc(P);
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
  /* A disc gives back its own white, clipped to 0.985R so its AA rim survives. A clear
     plate has nothing to give back — the wording is erased to transparency, bounded by the
     opaque footprint the artwork arrives in. */
  const rect = geo.disc.rect;
  const R2 = Math.pow(geo.disc.R * 0.985, 2);
  const xLo = rect ? rect.sx0 : Math.max(0, Math.floor(geo.disc.cx - geo.disc.R));
  const xHi = rect ? rect.sx1 : Math.min(w - 1, Math.ceil(geo.disc.cx + geo.disc.R));
  const inPlate = rect ? () => true : (dx, dy) => dx * dx + dy * dy <= R2;

  /* ---------------------------------------------------------------- the head-zone heal
     Only a clear plate gets it, and only for the rows between the halo's top and the caps band.
     Those rows hold the monogram's leg running down THROUGH the old oversized red B, whose
     transparent stroke bites a white knockout halo into the leg. A rectangle erase cannot tell the
     two apart, so it cuts the leg twenty-odd rows early and leaves the halo's white behind. The
     donor is the same monogram with nothing over it, so it is asked what belongs there: its shape
     and alpha are painted in the asset's own brown, and everything it does not cover goes clear. */
  let headHeal = null, df = null, mk = null;
  if (rect) {
    df = donorFit(P, F.splitX, F.headT);
    if (df.iou < ${DONOR_IOU}) {
      throw new Error("donor alignment " + (df.iou * 100).toFixed(1) + "% on " + name +
        " is under the " + Math.round(${DONOR_IOU} * 100) + "% gate — refusing to heal");
    }
    mk = stemBrown(P, df.ts.stem)[0].split(",").map(Number);
    const healTop = headZoneTop(id, P, df, mk, F.splitX, w - 1, F.headT);
    const counts = healHead(id, P, df, mk, F.splitX, w - 1, healTop, clearTop);
    const rim = paleRimClear(id, P, F.splitX, w - 1, healTop);
    headHeal = { iou: Math.round(df.iou * 1000) / 1000, both: df.both, onlyT: df.onlyT, onlyD: df.onlyD,
      scale: Math.round(df.s * 10000) / 10000, dx: df.dx, dy: df.dy, mk,
      monTop: df.monTop, headT: F.headT, healTop, clearTop, counts, rim };
  }

  const wipe = (x, y) => {
    const j = (y * w + x) * 4;
    /* A disc must not touch its own white plate, so the ink test guards it. A clear plate erases
       to transparency, and there the test was the defect: the halo IS opaque white, so skipping
       non-ink pixels is what left 812 white pixels in the 512 lockup and 3389 in the 1024. */
    if (!rect && !INKISH(id.data[j], id.data[j + 1], id.data[j + 2])) return;
    id.data[j] = fill[0]; id.data[j + 1] = fill[1]; id.data[j + 2] = fill[2];
    id.data[j + 3] = rect ? 0 : 255;
  };
  for (let y = clearTop; y <= clearBot; y++) {
    const dy = y - geo.disc.cy;
    for (let x = xLo; x <= xHi; x++) {
      if (!inPlate(x - geo.disc.cx, dy)) continue;
      wipe(x, y);
    }
  }
  if (!rect) {
    for (let y = Math.max(0, F.headT); y < clearTop; y++) {
      const dy = y - geo.disc.cy;
      for (let x = Math.max(F.splitX, xLo); x <= xHi; x++) {
        if (!inPlate(x - geo.disc.cx, dy)) continue;
        wipe(x, y);
      }
    }
  }
  /* The overshoot crown sits ABOVE clearTop, so neither wipe loop reaches it. Take it out here:
     for a clear plate the heal owns every row right of the split, so the crown pass stays left of
     it; a disc has no heal, so its crown is taken on both sides. */
  /* The crown window belongs to a different owner on each plate kind. On a clear plate the heal
     owns everything right of the split, so this pass takes the left. On a disc there is no heal and
     the loop above already clears headT..flatT-1 right of the split, while LEFT of the split those
     rows hold the monogram's own fade, which phase 1 deliberately spares. Taking a disc's crown on
     both sides clipped the monogram's bottom blend rows and then reported its surviving red bowl as
     leftover dirt, because on an opaque plate the flood seeds every column and containment protects
     nothing but strong red. So: one side per pass, and the census below counts only what is owned. */
  const cXlo = rect ? 0 : F.splitX;
  const cXhi = rect ? F.splitX - 1 : w - 1;
  let crownPx = 0;
  for (const [cy, x0, x1] of F.crown) {
    if (x1 < cXlo || x0 > cXhi) continue;
    const dy = cy - geo.disc.cy;
    for (let x = Math.max(cXlo, x0); x <= Math.min(cXhi, x1); x++) {
      if (!inPlate(x - geo.disc.cx, dy)) continue;
      wipe(x, cy); crownPx++;
    }
  }
  /* Counted here, before the new wording is drawn, because afterwards a legitimate overshoot of
     the NEW letters is indistinguishable from a leftover of the old: this is the strip the erase
     owns, and ink surviving it means the flood under-reached or the erase was bounded away. */
  let crownLeft = 0;
  for (let y = Math.max(0, clearTop - F.climb); y < clearTop; y++) {
    const dy = y - geo.disc.cy;
    for (let x = cXlo; x <= cXhi; x++) {
      if (!inPlate(x - geo.disc.cx, dy)) continue;
      const j = (y * w + x) * 4;
      if (id.data[j + 3] >= 40 && !(id.data[j] > 225 && id.data[j + 1] > 225 && id.data[j + 2] > 215)) crownLeft++;
    }
  }
  ctx.putImageData(id, 0, 0);
  if (headHeal) headHeal.gate = headGate(id, P, df, mk, F.splitX, w - 1, headHeal.healTop, clearTop);

  /* Line width ceiling: a disc narrows with its chord, a clear plate has no wall, so the
     widest it can be is the footprint the artwork arrived in. */
  const chord = (y) => rect ? rect.w - 2
    : 2 * Math.sqrt(geo.disc.R * geo.disc.R - Math.pow(Math.min(Math.abs(y - geo.disc.cy), geo.disc.R - 1), 2));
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
  /* The vertical axis the new lines stand on. A disc's centre is its own axis. A clear plate's
     footprint is widened by the old tagline's trailing rule, so its centre is NOT the mark's axis —
     the caps band is, because that is the row these strings replace. */
  const axis = rect ? Math.round((b1.l + b1.r) / 2) : geo.disc.cx;
  const e1 = drawTracked(L1, s1, ${TRACK1}, axis, base1, (i) => css(i === ${RED_AT} ? red : brown));
  const e2 = drawTracked(L2, s2, ${TRACK2}, axis, base2, () => css(l2col));
  ctx.putImageData(ctx.getImageData(0, 0, w, h), 0, 0); // settle
  return { dataUrl: cv.toDataURL("image/png"), clearTop, clearBot, headT: F.headT, splitX: F.splitX,
    crownTop: F.crownTop, climb: F.climb, crownRows: F.crown, crownPx, crownLeft, crownDrop: F.crownDrop,
    axis: Math.round(axis), headHeal,
    s1: Math.round(s1 * 10) / 10, s2: Math.round(s2 * 10) / 10, e1, e2 };
};
</script>`;

/* ---------------------------------------------------------------- chrome session (crest.mjs's rail) */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withChrome(fn) {
  const profile = mkdtempSync(join(tmpdir(), "markreword-"));
  const fontB64 = readFileSync(join(ROOT, "fonts/hanken-grotesk-latin.woff2")).toString("base64");
  const assetsJs = JSON.stringify(Object.fromEntries(SELECT.map((a) =>
    [a.path, "data:image/png;base64," + stripProfileChunks(readFileSync(join(ROOT, a.path))).toString("base64")])));
  /* the donor rides separately so boot's asset count still means "every selected asset decoded",
     and so a --assets= run that skips both lockups still costs one small image decode */
  const donorJs = JSON.stringify("data:image/png;base64," +
    stripProfileChunks(readFileSync(join(ROOT, DONOR))).toString("base64"));
  const page = join(profile, "page.html");
  writeFileSync(page, PAGE(assetsJs, fontB64, donorJs));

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
    if (n !== SELECT.length) throw new Error("booted " + n + " of " + SELECT.length + " assets");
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
const RUNS = SELECT.map((a) => ({ path: a.path, plate: a.plate || "disc",
  name: a.path.split("/").pop().replace(".png", "") }));
/* Only files actually rendered this run may be applied. OUT is a shared scratch dir and
   still holds candidates from earlier runs, so an unconditional copy would ship a stale
   PNG for any asset that failed or was never selected. */
const RENDERED = [];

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
    try { geo = await ev(`window.measure(${JSON.stringify(run.path)}, ${JSON.stringify(run.plate)})`); }
    catch (e) { console.log(`\n== ${run.path}\n   !! ${e.message}`); failures++; continue; }
    console.log(`\n== ${run.path}  ${geo.w}x${geo.h}  plate ${run.plate}  alpha ${geo.alphaMin}..${geo.alphaMax}` +
      (geo.softAlphaPx ? `  SOFT-ALPHA px: ${geo.softAlphaPx}` : ""));
    console.log("   plate:", JSON.stringify({ cx: Math.round(geo.disc.cx), cy: Math.round(geo.disc.cy), R: Math.round(geo.disc.R), fill: geo.disc.fill, field: geo.disc.field, rect: geo.disc.rect, centreOffset: geo.disc.centreOffset }));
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
    /* The heal's own top, not the band detector's headT, is where the mark's rows start to move:
       the halo begins a few rows above the head the detector found, so every pixel up there is
       meant to change. Keying the "nothing above moved" window on headT would report a correct
       heal as collateral damage — and keying the cleared-window on headT would hide a heal that
       never reached the halo. The rim pass reaches one row further and the canvas takes a
       transparent pixel's colour with its alpha, so the window starts at whatever it declared and
       the alpha census below is what holds it to that declaration. */
    const zoneTop = out.headHeal ? Math.min(out.headHeal.healTop, out.headHeal.rim.top) : out.headT;
    const above = changed(0, zoneTop, 0, oldP.w);                    // nothing above the heal moves
    const kept = changed(zoneTop, out.crownTop, 0, out.splitX);      // the monogram's fade left of the split stays
    const head = changed(zoneTop, out.crownTop, out.splitX, oldP.w); // the head zone the heal owns
    const band = changed(out.clearTop, out.clearBot + 1, 0, oldP.w); // the wording bands
    const below = changed(out.clearBot + 1, oldP.h, 0, oldP.w);      // nothing below the tagline moves
    let spill = 0;
    const rc = geo.disc.rect;
    const R2 = Math.pow(geo.disc.R * 0.99, 2);
    for (let y = 0; y < oldP.h; y++) for (let x = 0; x < oldP.w; x++) {
      const i = (y * oldP.w + x) * oldP.ch, j = (y * newP.w + x) * newP.ch;
      const dd = Math.max(Math.abs(oldP.data[i] - newP.data[j]), Math.abs(oldP.data[i + 1] - newP.data[j + 1]), Math.abs(oldP.data[i + 2] - newP.data[j + 2]));
      if (dd <= 2) continue;
      /* A disc is bounded by its own circumference. A clear plate has no circumference — the
         opaque footprint it arrived in is the only claim the artwork makes on the canvas, so
         anything changing outside that box is the tool reaching past the mark. */
      if (rc) { if (x < rc.x0 - 1 || x > rc.x1 + 1 || y < rc.y0 - 1 || y > rc.y1 + 1) spill++; }
      else { const dx = x - geo.disc.cx, dy = y - geo.disc.cy; if (dx * dx + dy * dy > R2) spill++; }
    }
    // the red accent must still paint in line 1's rows
    let redNew = 0;
    const b1 = geo.bands[0];
    for (let y = b1.t; y <= b1.b; y++) for (let x = 0; x < newP.w; x++) {
      const j = (y * newP.w + x) * newP.ch;
      if (newP.data[j] - newP.data[j + 1] > 110 && newP.data[j] > 150 && newP.data[j + 3] > 128) redNew++;
    }
    /* White in the finished file, counted from the PNG that was written — not from the page's
       buffer, which exists before the new wording is drawn. A clear-plate lockup is ink on
       transparency and the only white it ever carried was the old B's knockout, so a survivor is
       halo, not artwork. Both bands are counted: the opaque one was the reported defect, the soft
       one is the same halo a `> 128` predicate cannot see, and it is the half that survives a wipe
       bounded by the strict footprint. */
    let whiteFile = 0, softPaleFile = 0;
    for (let i = 0; i < newP.data.length; i += newP.ch) {
      const al = newP.ch === 4 ? newP.data[i + 3] : 255;
      if (al === 0) continue;
      if (Math.min(newP.data[i], newP.data[i + 1], newP.data[i + 2]) < 232) continue;
      if (al > 128) whiteFile++; else softPaleFile++;
    }
    /* Above the heal window the pale rim pass is the only writer, and it works in alpha alone,
       which the RGB diff cannot see at all — so alpha gets its own census. A clear plate's ink is
       brown or red, so any pixel up there losing coverage while arriving as ink is the pass
       reaching past the halo it was told to remove. */
    let rimGone = 0, rimDamage = 0;
    const rimChecked = !!out.headHeal && oldP.ch === 4 && newP.ch === 4;
    if (rimChecked) {
      for (let y = 0; y < out.headHeal.healTop; y++) for (let x = 0; x < oldP.w; x++) {
        const i = (y * oldP.w + x) * 4, j = (y * newP.w + x) * 4;
        if (oldP.data[i + 3] === 0 || oldP.data[i + 3] === newP.data[j + 3]) continue;
        rimGone++;
        if (Math.min(oldP.data[i], oldP.data[i + 1], oldP.data[i + 2]) < 232) rimDamage++;
      }
    }
    /* The crown is the one leftover no row census can see: it is the old letters' overshoot, a row
       or two ABOVE the cap line the wipe was keyed to, carrying too little ink to trip a magnitude
       floor and too little alpha to trip a census floor — which is why it survived the last two
       builds and printed as a dash above the wordmark. So the finished strip is counted from the
       written file, and the count is deliberately keyed to the flood's climb cap rather than to the
       rows the flood named, so a flood that found nothing in a crown-bearing artwork fails here
       instead of reporting a strip it never looked at. `stray` is the other half: the same window
       measured for anything the heal touched that it had no warrant to touch. A wipe on a clear
       plate moves alpha alone, which the RGB diff cannot see, so "touched" is tested on both. */
    let stripInk = 0, stripMax = 0, stray = 0, headWiped = 0;
    const flood = new Set();
    for (const [cy, x0, x1] of out.crownRows || []) for (let x = x0; x <= x1; x++) flood.add(cy * oldP.w + x);
    const stripX = rc ? out.splitX : oldP.w;
    /* The survivor count answers for the strip this pass OWNS, not for every column the window
       crosses: right of the split sits the oversized head, left of it the monogram's fade, which
       phase 1 exists to spare. Reading the full width on a disc reported the monogram's own red bowl
       as leftover crown — 24, 12 and 10 surviving pixels on the three tight icons — and said nothing
       about the fade the flood clipped on the wider three. That clipping is what `stray` catches
       instead, now that the crown pass has no warrant left of the split on a disc. */
    const sXlo = rc ? 0 : out.splitX;
    /* Right of the split a disc has no heal, so its phase-2 wipe — the loop that takes the old
       oversized red head out of the rows above the cap line — owns the crown rows too, and it
       repaints only INKISH pixels with the plate's own fill. Membership in the flood's run list is
       the wrong warrant out there: the run list is built from the wording's cap-line columns, which
       stop at the head. So the warrant is content instead — the pixel must have been the old
       accent's RED (a red blend keeps g and b within a few of each other while the monogram's brown
       separates them by ~60) and must have arrived as plate white. Brown loss or a non-white
       replacement stays a stray. */
    const REDDISH = (r, g, b) => r > 150 && r - g > 40 && Math.abs(g - b) <= 24;
    for (let y = Math.max(0, out.clearTop - out.climb); y < out.clearTop; y++) for (let x = 0; x < stripX; x++) {
      const i = (y * oldP.w + x) * oldP.ch, j = (y * newP.w + x) * newP.ch;
      const al = newP.ch === 4 ? newP.data[j + 3] : 255;
      if (x >= sXlo && al >= 40 && !(newP.data[j] > 225 && newP.data[j + 1] > 225 && newP.data[j + 2] > 215)) {
        stripInk++; if (al > stripMax) stripMax = al;
      }
      const dd = Math.max(Math.abs(oldP.data[i] - newP.data[j]), Math.abs(oldP.data[i + 1] - newP.data[j + 1]), Math.abs(oldP.data[i + 2] - newP.data[j + 2]));
      const aDiff = oldP.ch === 4 && newP.ch === 4 && oldP.data[i + 3] !== newP.data[j + 3];
      if (!(dd > 2 || aDiff) || flood.has(y * oldP.w + x)) continue;
      const pale = newP.data[j] > 225 && newP.data[j + 1] > 225 && newP.data[j + 2] > 215;
      if (!rc && x >= out.splitX && pale &&
        REDDISH(oldP.data[i], oldP.data[i + 1], oldP.data[i + 2])) headWiped++;
      else stray++;
    }
    /* The heal answers for itself: the donor must agree with the mark it is asked to restore, and
       the zone it owns must end up holding nothing but the leg's own brown. offBrown is the old B's
       blends, white is the halo, red is the letter that used to sit there, missInk is a leg cut
       short — which is precisely what the rectangle erase did and no assertion noticed. flatOff is
       the stricter half of offBrown: the leg is one flat colour, so inside the donor an in-fill
       pixel has to match it exactly. A near-miss there is a blend row left in the middle of a flat
       field, which reads as a hairline even though every hue test in the rig calls it brown. */
    const hh = out.headHeal, hg = hh && hh.gate;
    const healBad = !!hg && (hh.iou < DONOR_IOU || hg.offBrown > 0 || hg.flatOff > 0 || hg.white > 0 ||
      hg.red > 0 || hg.missInk > 0 || hg.softStray > 0 || whiteFile > 0 || softPaleFile > 0);
    const bad = above.n > 0 || kept.n > 0 || spill > 0 || band.n < 1 || below.n > 0 || redNew < 1 ||
      healBad || rimDamage > 0 || (rimChecked && rimGone !== out.headHeal.rim.n) ||
      stripInk > 0 || stray > 0 || out.crownLeft > 0;
    console.log(`   assert: above ${above.n} (max d${above.maxd}) | kept-left ${kept.n} | head-zone ${head.n} px changed | in-band ${band.n} (max d${band.maxd})` +
      ` | below ${below.n} | spill outside ${rc ? "footprint" : "disc"} ${spill} | red px in line1 ${redNew}` +
      ` | opaque white in file ${whiteFile} | soft pale in file ${softPaleFile}` +
      ` | crown rows ${out.crownTop}-${out.clearTop - 1} of a ${out.climb}-row climb, wiped ${out.crownPx}` +
      ` (unproven ${out.crownDrop}) | ink in strip after draw ${stripInk}${stripInk ? " max alpha " + stripMax : ""}` +
      ` ink before draw ${out.crownLeft} | touched but unflooded ${stray}` +
      (headWiped ? ` | head-wipe warrant ${headWiped}` : "") +
      ` | sizes s1=${out.s1} s2=${out.s2} axis=${out.axis} extents ${JSON.stringify(out.e1)}/${JSON.stringify(out.e2)}` +
      (bad ? "  << FAIL" : ""));
    if (hh) {
      console.log(`   heal: scale ${hh.scale} dx ${hh.dx} dy ${hh.dy} IoU ${(hh.iou * 100).toFixed(1)}%` +
        ` (agree ${hh.both}, targetOnly ${hh.onlyT}, donorOnly ${hh.onlyD}) brown ${hh.mk.join(",")}` +
        ` | rows ${hh.healTop}-${hh.clearTop - 1} (headT ${hh.headT}, monTop ${hh.monTop})` +
        ` | rim clear ${hh.rim.n}px${hh.rim.n ? " rows " + hh.rim.top + "-" + hh.rim.bot : ""}` +
        `, alpha lost above heal ${rimGone}, of it ink ${rimDamage}`);
      console.log(`   heal px: paint ${hh.counts.paint} paintFill ${hh.counts.paintFill} ramp ${hh.counts.ramp}` +
        ` wipe ${hh.counts.wipe} wipeSoft ${hh.counts.wipeSoft} keepOwn ${hh.counts.keepOwn}` +
        ` | gate zone ${hg.healPx}px: donor covers ${hg.donorPx}, opaque ${hg.opaque}, offBrown ${hg.offBrown}` +
        `${hg.offBrown ? " box " + JSON.stringify(hg.offBox) : ""},` +
        ` flatOff ${hg.flatOff}${hg.flatBox ? " box " + JSON.stringify(hg.flatBox) : ""},` +
        ` red ${hg.red}, white ${hg.white}, missInk ${hg.missInk}, softStray ${hg.softStray}` +
        (healBad ? "  << FAIL" : ""));
    }
    if (bad) failures++; else RENDERED.push(run);
  }
  console.log(SCAN
    ? `\n==== markreword --scan: ${RUNS.length} rays dumped, no candidates written ====`
    : MEASURE_ONLY
      ? `\n==== markreword --measure: ${RUNS.length - failures}/${RUNS.length} measured clean, no candidates written ====`
      : `\n==== markreword: ${RENDERED.length}/${RUNS.length} clean, candidates in ${OUT} ====`);
  if (failures) process.exitCode = 1;
});

if (APPLY) {
  if (!RENDERED.length) throw new Error("--apply with nothing clean to copy");
  if (RENDERED.length !== RUNS.length)
    throw new Error("--apply refuses to run while " + (RUNS.length - RENDERED.length) + " of " + RUNS.length + " assets failed their assertions");
  for (const run of RENDERED) {
    copyFileSync(join(OUT, run.name + ".png"), join(ROOT, run.path));
    console.log("applied " + run.path);
  }
}
