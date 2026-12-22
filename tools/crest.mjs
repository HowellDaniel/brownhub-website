#!/usr/bin/env node
/*
 * The home seal, proved in a real engine instead of in a stylesheet regex.
 *
 * The owner asked (2026-12-22): "enable my logo to be spinning with the name brownhub studio and my
 * slogan 'intellectual dezigns' all in block letters on my home where those 3 objects are moving,
 * like that of this website own" — the reference being the-pass-studio/basalt-and-barley, which
 * stands its crest in the middle of the hero's artwork column. So the claims this rig has to answer
 * are not "the CSS contains an animation" but:
 *
 *   the seal is centred in the hero's visual column, and the three drifting labels do not sit on it
 *       -> the crest circle against each card's painted box, at the card's own float extremes. A
 *          ring of type that a card covers is a badge that reads as a smudge, and the float keyframes
 *          move each card up to 28px, so a rest-position check would pass a colliding build.
 *   the mark stays upright and concentric while the ring turns
 *       -> the <img> centre against the crest centre, and two samples of the ring's computed
 *          transform 1.2s apart. Chrome cannot see a pseudo-element animation (getAnimations returns
 *          0 for {pseudo}), but the ring here is a real <g>, so its transform is readable.
 *   the two lines really paint, in block capitals, on the arcs
 *       -> getComputedTextLength() per line (an unresolved textPath href measures 0), the strings
 *          themselves, and a pixel diff of the shipped build against one with .crest__ring removed —
 *          the same instrument the nav seal uses, because "the element exists" is not "the ink is on
 *          the screen".
 *   it survives the two axes the design was never drawn against
 *       -> light theme (the site boots `mode: system`, and headless reports light) and Arabic RTL,
 *          where an inherited text direction can flip an arc's reading order.
 *   reduced motion stops the turn and keeps the picture
 *       -> animation-name:none on ring and dotted well, while the seal is still centred and painted.
 *
 *   node tools/crest.mjs                 all arms against the local build
 *   node tools/crest.mjs --arms=desk
 *   node tools/crest.mjs --live          production, same probes
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";

const argv = process.argv.slice(2);
const ARG = Object.fromEntries(argv.map((a) => a.replace(/^--/, "").split("=")));
const LIVE = "live" in ARG;
const PORT = Number(ARG.port || 8170);
const ARMS = (ARG.arms || "desk,light,phone390,rtl,reduce").split(",");
const ORIGIN = ARG.origin || (LIVE ? "https://www.brownhub283.com" : `http://127.0.0.1:${PORT}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- PNG pixels
   Kept inline (not imported) so a passing number always names the exact bytes that were captured. */
function pngPixels(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a png");
  let p = 8, w = 0, h = 0, ct = 0, bd = 0, inter = 0, idat = [];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; inter = data[12]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (bd !== 8 || inter !== 0) throw new Error(`unsupported png bd=${bd} interlace=${inter}`);
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : ct === 0 ? 1 : -1;
  if (ch < 0) throw new Error("unsupported colour type " + ct);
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

/** How many pixels of a crop differ by more than `need` levels between two shots, and where. */
function diff(a, b, x0, y0, x1, y1, need = 12) {
  let n = 0, tot = 0, sum = 0, max = 0;
  for (let y = Math.max(0, y0); y < Math.min(a.h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(a.w, x1); x++) {
      const i = (y * a.w + x) * a.ch, j = (y * b.w + x) * b.ch;
      const d = Math.max(Math.abs(a.data[i] - b.data[j]), Math.abs(a.data[i + 1] - b.data[j + 1]), Math.abs(a.data[i + 2] - b.data[j + 2]));
      tot++; sum += d; if (d > max) max = d;
      if (d > need) n++;
    }
  }
  return { px: n, tot, max, mean: +(sum / Math.max(tot, 1)).toFixed(2) };
}

/* Share of a crop that is not the crop's own dominant colour. A fully occluded crop (a banner
   painted over the seal) has ~0 content and would otherwise let every diff below report
   "identical". */
function content(img, x0, y0, x1, y1) {
  const tally = new Map();
  let tot = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x++) {
      const i = (y * img.w + x) * img.ch;
      const k = (img.data[i] >> 4) + "," + (img.data[i + 1] >> 4) + "," + (img.data[i + 2] >> 4);
      tally.set(k, (tally.get(k) || 0) + 1); tot++;
    }
  }
  let top = 0;
  for (const n of tally.values()) if (n > top) top = n;
  return +((1 - top / Math.max(tot, 1)) * 100).toFixed(1);
}

/** Where in the crop the deltas live: a coarse grid, so a failing floor can be attributed to a
 *  layer (a band across one edge is a drifting overlay; a ring of cells is the type itself). */
function heat(a, b, x0, y0, x1, y1, need = 60, cells = 5) {
  const g = Array.from({ length: cells }, () => new Array(cells).fill(0));
  const cw = (x1 - x0) / cells, chh = (y1 - y0) / cells;
  for (let y = Math.max(0, y0); y < Math.min(a.h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(a.w, x1); x++) {
      const i = (y * a.w + x) * a.ch, j = (y * b.w + x) * b.ch;
      const d = Math.max(Math.abs(a.data[i] - b.data[j]), Math.abs(a.data[i + 1] - b.data[j + 1]), Math.abs(a.data[i + 2] - b.data[j + 2]));
      if (d > need) {
        g[Math.min(cells - 1, Math.floor((y - y0) / chh))][Math.min(cells - 1, Math.floor((x - x0) / cw))]++;
      }
    }
  }
  return g.map((r) => r.join(",")).join(" | ");
}

/* The ring's own annulus, sampled on spokes: for a badge, "the type paints" means pixels moved all
   the way around the mark between the shipped shot and one with the ring deleted. Counting changed
   pixels BY ANGLE is what makes the claim directional — 4,000 changed pixels in one quadrant would be
   a card that drifted, not a ring of letters. Two sectors at zero are expected and correct: the two
   arcs meet at the 3 and 9 o'clock seams, where there is no ink. */
function ringSectors(a, b, cx, cy, rLo, rHi, sectors = 12, need = 12) {
  const hit = new Array(sectors).fill(0);
  for (let y = Math.max(0, Math.floor(cy - rHi)); y < Math.min(a.h, Math.ceil(cy + rHi)); y++) {
    for (let x = Math.max(0, Math.floor(cx - rHi)); x < Math.min(a.w, Math.ceil(cx + rHi)); x++) {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
      if (r < rLo || r > rHi) continue;
      const i = (y * a.w + x) * a.ch, j = (y * b.w + x) * b.ch;
      const d = Math.max(Math.abs(a.data[i] - b.data[j]), Math.abs(a.data[i + 1] - b.data[j + 1]), Math.abs(a.data[i + 2] - b.data[j + 2]));
      if (d > need) hit[Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * sectors) % sectors]++;
    }
  }
  return hit;
}

/* ---------------------------------------------------------------- page probe
   One round-trip reads the whole geometry. `float` walks each card's own keyframe list so the
   collision test runs against the extremes the animation actually reaches, not against the resting
   box the stylesheet shows. */
const PROBE = `(function(){
  var q=function(s){return document.querySelector(s)}, r=function(e){ if(!e) return null;
    var b=e.getBoundingClientRect(); return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),
      h:Math.round(b.height),l:Math.round(b.left),t:Math.round(b.top),rt:Math.round(b.right),bt:Math.round(b.bottom)}; };
  var vis=q('.hero__visual'), cre=q('.hero__crest'), svg=q('.crest'), mark=q('.crest__mark'),
      ring=q('.crest__ring'), well=q('.crest__well'), texts=[].slice.call(document.querySelectorAll('.crest__ring text'));
  var cb=cre?cre.getBoundingClientRect():null;
  var cards=[].map.call(document.querySelectorAll('.hero__card'), function(c){
    var cs=getComputedStyle(c), an=c.getAnimations(), ext=[];
    /* the painted extremes of this card's own animation, read by asking the animation for its
       effect keyframes and applying each transform to the untransformed box */
    var base=c.getBoundingClientRect();
    try{
      var kf=[]; an.forEach(function(a){ var e=a.effect; var list=e&&e.getKeyframes?e.getKeyframes():[];
        list.forEach(function(k){ if(k.transform&&k.transform!=='none') kf.push(k.transform); }); });
      var host=document.createElement('div');
      host.style.cssText='position:absolute;left:0;top:0;visibility:hidden';
      host.appendChild(c.cloneNode(true)); document.body.appendChild(host);
      kf.forEach(function(t){ var s=document.createElement('div');
        s.style.cssText='position:absolute;width:1px;height:1px;transform:'+t; host.appendChild(s);
        var m=new DOMMatrix(getComputedStyle(s).transform);
        /* the whole matrix, not just e/f: these labels rotate up to 6deg, and a 139x61 pill tipped
           6deg stands ~7px taller than its unrotated box. A translation-only check cleared a label
           whose rotated corner was actually sitting on the band's clipping edge. */
        ext.push([m.a,m.b,m.c,m.d,m.e,m.f].map(function(v){ return Math.round(v*100)/100; }));
        s.remove(); });
      host.remove();
    }catch(err){ ext.push('ERR:'+err.message); }
    /* lay is the box with no transform on it. box is the painted rect, which already carries
       whatever offset the float loop had reached when the probe ran — adding the keyframe extremes
       on top of it double-counts the same travel, and the clip gate once failed a label that never
       comes near the band's edge. offsetLeft/offsetTop are relative to .hero__visual, which is the
       cards' offsetParent (position:relative), so the column's own rect lifts them to page coords. */
    var op=c.offsetParent||vis, ob=op.getBoundingClientRect();
    var lay={l:Math.round(ob.left+c.offsetLeft),t:Math.round(ob.top+c.offsetTop),
      w:c.offsetWidth,h:c.offsetHeight};
    lay.rt=lay.l+lay.w; lay.bt=lay.t+lay.h;
    return {n:(c.textContent||'').trim().slice(0,14), box:r(c), lay:lay, anim:an.length, drift:ext};
  });
  var mr=r(mark);
  return JSON.stringify({
    scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    dir: document.documentElement.dir||'ltr', cls: document.documentElement.className,
    visual: r(vis), crest: r(cre), svg: r(svg), mark: mr,
    centre: cb?{x:Math.round(cb.x+cb.width/2), y:Math.round(cb.y+cb.height/2), rad:Math.round(cb.width/2)}:null,
    crestH: cre?getComputedStyle(cre).height:'-', crestW: cre?getComputedStyle(cre).width:'-',
    markCentre: mr?{x:Math.round(mr.x+mr.w/2), y:Math.round(mr.y+mr.h/2)}:null,
    markComplete: mark? (mark.complete && mark.naturalWidth>0) : false,
    markNat: mark? mark.naturalWidth+'x'+mark.naturalHeight : '-',
    ringAnim: ring? ring.getAnimations().map(function(a){ return a.animationName+' '+a.playState+' '+Math.round(a.currentTime||0); }) : [],
    ringName: ring? getComputedStyle(ring).animationName : '-',
    ringOrigin: ring? getComputedStyle(ring).transformOrigin : '-',
    wellName: well? getComputedStyle(well).animationName : '-',
    dash: well? getComputedStyle(well).strokeDasharray : '-',
    lines: texts.map(function(t){ var tp=t.querySelector('textPath'); var len=0, err='';
      try{ len=Math.round(t.getComputedTextLength()); }catch(e){ err=e.message; }
      /* Glyph rotation along the path. A textPath lays each letter with its "up" 90deg
         counter-clockwise from the path direction, so the sweep flag of the lower arc decides whether
         INTELLECTUAL DEZIGNS leans inward (readable) or stands on its head. getRotationOfChar is the
         only way to ask that of the engine: a screenshot can be read by eye once and cannot be
         re-checked when someone next edits the d= attribute. */
      var rot=[], up=0, ends=[];
      try{ for(var i=0;i<t.getNumberOfChars();i++){ var a=((Math.round(t.getRotationOfChar(i))+540)%360)-180;
        rot.push(a); if(Math.abs(a)>90) up++; }
        var p=t.getStartPositionOfChar(0), q=t.getStartPositionOfChar(t.getNumberOfChars()-1);
        ends=[Math.round(p.x),Math.round(q.x),Math.round(p.y),Math.round(q.y)];
      }catch(e){ err+=' rot:'+e.message; }
      return {href: tp? tp.getAttribute('href') : null, resolved: tp? !!document.querySelector(tp.getAttribute('href')) : false,
        len: len, err: err, rot: rot, upside: up, ends: ends,
        txt: (tp? tp.textContent : t.textContent).trim()}; }),
    ringFill: ring? getComputedStyle(ring).fill : '-',
    ringWeight: ring? getComputedStyle(ring).fontWeight : '-',
    ringFont: ring? getComputedStyle(ring).fontFamily.slice(0,28) : '-',
    ringSize: ring? getComputedStyle(ring).fontSize : '-',
    bandStroke: (function(){ var b=q('.crest__band'); return b? getComputedStyle(b).stroke : '-'; })(),
    cards: cards,
    i18nOff: cre? cre.hasAttribute('data-i18n-off') : false,
    ariaHidden: vis? vis.getAttribute('aria-hidden') : '-',
    errs: window.__crestErrs||[]
  });
})()`;

const SEED = `(function(){ window.__crestErrs=[];
  /* Three fixed overlays stand over this hero on a fresh profile, and all of them occlude the
     pixels this rig is trying to diff: the cookie notice at the bottom edge (which on a 390x844
     phone covers the whole artwork column, so a crop there is blank and a blank crop reports
     "identical"), the home welcome card, which opens on a bare arrival, and the install pill.
     All are dismissed the way a returning visitor has already dismissed them — a decided consent
     record, a stored "no thanks", and a URL with a fragment, since js/promo.js:56 treats a hash as
     "someone on their way to a band". */
  try{ localStorage.setItem("brownhub-consent", JSON.stringify({necessary:true,analytics:false,
    advertising:false,decided:true,at:"2026-12-22T00:00:00.000Z"})); }catch(e){}
  /* The install pill parks on the phone's bottom edge, which is exactly where the seal's lower arc
     lands at 390x844 — the first phone run reported the whole lower half of the badge as unpainted
     (sectors 6-11 at zero) while the screenshot showed the install card sitting over it. Same
     dismissal a returning visitor already made. */
  try{ localStorage.setItem("brownhub-install","off"); sessionStorage.setItem("brownhub-build","off"); }catch(e){}
  addEventListener('error',function(e){ if(e instanceof ErrorEvent)
    window.__crestErrs.push(e.message+' @'+String(e.filename||'').split('/').pop()+':'+e.lineno); },true); })();`;

/* ---------------------------------------------------------------- session */
let pass = 0, fail = 0;
const chk = (ok, label, detail) => {
  console.log(`   ${ok ? "PASS" : "FAIL"}  ${label}${detail ? "   [" + detail + "]" : ""}`);
  ok ? pass++ : fail++;
};

async function session(name, opt, body) {
  const profile = mkdtempSync(join(tmpdir(), "crest-" + name + "-"));
  let chrome, ws, nextId = 0;
  const pending = new Map();
  const onMessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const w = pending.get(m.id); pending.delete(m.id);
      m.error ? w.reject(new Error(m.method + ": " + m.error.message)) : w.resolve(m.result); }
  };
  const send = (method, params) => new Promise((res, rej) => {
    const id = ++nextId;
    const timer = setTimeout(() => { if (pending.has(id)) { pending.delete(id);
      rej(new Error("CDP " + method + " timed out after 20s (chrome gone?)")); } }, 20000);
    pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } });
    try { ws.send(JSON.stringify({ id, method, params: params || {} })); }
    catch (e) { clearTimeout(timer); pending.delete(id); rej(new Error("CDP " + method + " could not be sent: " + e.message)); }
  });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: "(() => {" + expr + "})()", returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("page threw: " + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  const shot = async () => Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64");
  const setArm = async (text) => { await ev(`if(!window.__crestSheet){window.__crestSheet=new CSSStyleSheet();document.adoptedStyleSheets=[window.__crestSheet];}
    window.__crestSheet.replaceSync(${JSON.stringify(text)}); return 1;`); };
  const disarm = () => setArm("");

  try {
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new",
      "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
      `--window-size=${opt.w},${opt.h}`, "about:blank",
    ], { stdio: "ignore", detached: true });
    const portFile = join(profile, "DevToolsActivePort");
    let real = 0;
    for (let i = 0; i < 80 && !real; i++) { await sleep(150);
      try { real = Number(readFileSync(portFile, "utf8").split("\n")[0].trim()); } catch (e) {} }
    if (!real) throw new Error("chrome never wrote its DevToolsActivePort");
    const page = (await (await fetch(`http://127.0.0.1:${real}/json/list`)).json()).find((p) => p.type === "page");
    if (!page) throw new Error("no page target on " + real);
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = onMessage;
      setTimeout(() => rej(new Error("devtools socket never opened")), 15000); });
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: opt.w, height: opt.h, deviceScaleFactor: 1, mobile: !!opt.mobile });
    if (opt.mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    const feats = [];
    if (opt.dark) feats.push({ name: "prefers-color-scheme", value: "dark" });
    if (opt.reduce) feats.push({ name: "prefers-reduced-motion", value: "reduce" });
    if (feats.length) await send("Emulation.setEmulatedMedia", { features: feats });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: SEED });
    await send("Page.navigate", { url: ORIGIN + (opt.url || "/index.html#seal") });
    for (let i = 0; i < 160; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(120); }
    await sleep(opt.settle || 1600);
    await body({ ev, send, shot, setArm, disarm, profile });
  } catch (e) {
    console.log(`  !! ${name}: ${e.message}`);
    fail++;
  } finally {
    try { ws && ws.close(); } catch (e) {}
    if (chrome && chrome.pid) {
      try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) { try { chrome.kill("SIGKILL"); } catch (e2) {} }
      await sleep(300);
    }
    try { rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

const read = async (C) => JSON.parse(await C.ev("return " + PROBE));

/* Does a card's painted box — at every offset its own keyframes reach — stand on the letters?
   The type rides the r=74 arcs of a 200-unit box with ~9 units of cap height drawn OUTWARD (both
   arcs are swept so the glyphs face out, which is what keeps the lower line upright), so the ink
   lives between r=0.74 and r=0.84 of the seal's radius. A card that only crosses the faint r=95
   hairline is the badge sitting behind a label — a layered picture, which is fine. A card that
   reaches r<0.84 covers a letter, and a covered letter is the defect. */
function painted(lay, m) {
  /* The layout box under the keyframe's own matrix. transform-origin is the element's centre, so
     the rotation is applied about (cx,cy) rather than the box corner. */
  const [a, b, c, d, e, f] = m;
  const cx = (lay.l + lay.rt) / 2, cy = (lay.t + lay.bt) / 2;
  let l = Infinity, t = Infinity, rt = -Infinity, bt = -Infinity;
  for (const [px, py] of [[lay.l, lay.t], [lay.rt, lay.t], [lay.l, lay.bt], [lay.rt, lay.bt]]) {
    const x = cx + a * (px - cx) + c * (py - cy) + e, y = cy + b * (px - cx) + d * (py - cy) + f;
    l = Math.min(l, x); t = Math.min(t, y); rt = Math.max(rt, x); bt = Math.max(bt, y);
  }
  return { l: Math.round(l), t: Math.round(t), rt: Math.round(rt), bt: Math.round(bt) };
}

function boxes(card) {
  /* Every pose this card ever holds: its untransformed layout box plus each keyframe matrix. */
  const out = [card.lay];
  for (const m of card.drift) if (Array.isArray(m) && m.length === 6) out.push(painted(card.lay, m));
  return out;
}

function clash(card, centre, rType, rEdge) {
  if (!card.lay) return { on: ["no box"], near: [] };
  const on = [], near = [];
  for (const b of boxes(card)) {
    const nx = Math.min(Math.max(centre.x, b.l), b.rt), ny = Math.min(Math.max(centre.y, b.t), b.bt);
    const d = Math.round(Math.hypot(nx - centre.x, ny - centre.y));
    if (d < rType) on.push(`${b.l},${b.t}->${d}`);
    else if (d < rEdge) near.push(`${b.l},${b.t}->${d}`);
  }
  return { on, near };
}

async function geom(name, opt) {
  console.log(`\n===== ${name} — the seal in the hero's artwork column =====`);
  console.log("  page:", ORIGIN + (opt.url || "/index.html#seal"));
  await session(name, opt, async (C) => {
    /* Centre the column in the viewport before anything is measured. The rects the probe returns are
       viewport-relative, so a seal that hangs off the bottom edge gets a truncated crop — and a
       truncated crop loses the sectors it cannot see, which reads as missing type. */
    await C.ev("var v=document.querySelector('.hero__visual'); if(v) v.scrollIntoView({block:'center'}); return 1;");
    await sleep(700);
    const t = await read(C);
    console.log("  ", JSON.stringify({ scheme: t.scheme, dir: t.dir, visual: t.visual && `${t.visual.w}x${t.visual.h}@${t.visual.x},${t.visual.y}`,
      crest: t.crest && `${t.crest.w}x${t.crest.h}@${t.crest.x},${t.crest.y}`, centre: t.centre, cards: t.cards.length, errs: t.errs }));

    if (opt.expectHidden) {
      chk(!t.crest || t.crest.w === 0, "the seal is not painted where the hero artwork is not painted",
        `visual=${JSON.stringify(t.visual)} crest=${JSON.stringify(t.crest)}`);
      return;
    }

    chk(!!t.crest && t.crest.w > 90, "the seal stands in the hero's artwork column", `${t.crestH} x ${t.crestW}`);
    chk(t.visual && Math.abs((t.centre.x - (t.visual.x + t.visual.w / 2))) <= 2 &&
        Math.abs((t.centre.y - (t.visual.y + t.visual.h / 2))) <= 2,
      "it is centred the way the reference centres its crest",
      `crest centre ${t.centre.x},${t.centre.y} of column ${t.visual.x},${t.visual.y} ${t.visual.w}x${t.visual.h}`);
    chk(t.crest.h <= t.visual.h, "and it fits the column's own box, which clips at overflow:hidden",
      `crest ${t.crest.h} of column ${t.visual.h}`);

    chk(t.markComplete, "the studio's own mark loaded into the middle", t.markNat);
    chk(t.markCentre && Math.abs(t.markCentre.x - t.centre.x) <= 1 && Math.abs(t.markCentre.y - t.centre.y) <= 1,
      "the mark sits concentric with the ring", `${JSON.stringify(t.markCentre)} vs ${JSON.stringify(t.centre)}`);
    chk(t.mark && t.crest && t.mark.w / t.crest.w > 0.3 && t.mark.w / t.crest.w < 0.55,
      "the mark is inside the inner circle, not fighting the type", `${t.mark.w}px of a ${t.crest.w}px seal`);

    chk(t.lines.length === 2, "both lines are in the badge", JSON.stringify(t.lines.map((l) => l.txt)));
    chk(t.lines.every((l) => l.resolved && l.len > 60 && !l.err),
      "both textPaths resolve and measure real length along their arc",
      JSON.stringify(t.lines.map((l) => `${l.href}=${l.len}`)));
    chk(t.lines.every((l) => l.txt === l.txt.toUpperCase() && /[A-Z]/.test(l.txt)),
      "block letters, as asked", JSON.stringify(t.lines.map((l) => l.txt)));
    chk(t.lines[0].txt.indexOf("BROWNHUB STUDIO") >= 0 && t.lines[1].txt.indexOf("INTELLECTUAL DEZIGNS") >= 0,
      "the name and the owner's own slogan, spelled as he spelled them",
      `${t.lines[0].txt} / ${t.lines[1].txt}`);
    /* A badge whose lower line is upside down still reports "the type paints" — the ink is there, it
       just reads backwards. Glyph rotation is the only way the engine will say it, and a screenshot
       can be read by eye once but never re-checked when someone next edits the d= attribute. */
    const spin = (l) => `${l.href}: upside=${l.upside}` +
      (l.rot.length ? ` range=${Math.min(...l.rot)}..${Math.max(...l.rot)}` : " no glyphs");
    chk(t.lines.every((l) => l.upside === 0), "no letter stands on its head — both lines lean their glyphs inward",
      JSON.stringify(t.lines.map(spin)));
    chk(t.lines.every((l) => l.ends.length === 4 && l.ends[1] > l.ends[0]),
      "both lines read left to right: first glyph left of last",
      JSON.stringify(t.lines.map((l) => `${l.href}:${l.ends[0]}->${l.ends[1]}`)));
    /* The sheet says 12px inside a 200-unit viewBox, so what the visitor sees is 12 x (box/200).
       A bare parseFloat of a computed "12px" is NaN, and NaN fails a >= test while looking like a
       measurement. */
    const svgUnits = Number.parseFloat(t.ringSize);
    const painted = t.crest ? Math.round(svgUnits * (t.crest.w / 200)) : 0;
    chk(svgUnits >= 10 && Number(t.ringWeight) >= 700 && painted >= 11,
      "set bold and legible at the badge's size",
      `${svgUnits} units of a 200-unit box = ${painted}px on screen / ${t.ringWeight} / ${t.ringFont}`);

    if (opt.reduce) {
      chk(t.ringName === "none" && t.wellName === "none", "reduced motion stops the turn",
        `ring=${t.ringName} well=${t.wellName}`);
    } else {
      chk(t.ringName === "bh-crest-spin" && t.wellName === "bh-crest-spin", "the ring and the dotted well are animated",
        `ring=${t.ringName} origin=${t.ringOrigin} well=${t.wellName}`);
      chk(t.ringAnim.length >= 1, "and the engine sees live animations on the group", JSON.stringify(t.ringAnim));
      const a = await C.ev("return getComputedStyle(document.querySelector('.crest__ring')).transform");
      await sleep(1200);
      const b = await C.ev("return getComputedStyle(document.querySelector('.crest__ring')).transform");
      chk(a !== b, "the ring is at a different angle 1.2s later — it actually turns", `${a} -> ${b}`);
    }

    /* the three moving labels must not stand on the letters */
    const rEdge = Math.round(t.centre.rad * 1.0), rType = Math.round(t.centre.rad * 0.84);
    const onType = [], grazing = [];
    for (const c of t.cards) {
      const k = clash(c, t.centre, rType, rEdge);
      if (k.on.length) onType.push(`${c.n}:${k.on.slice(0, 3).join(" ")}`);
      else if (k.near.length) grazing.push(`${c.n}:${k.near[0]}`);
    }
    chk(t.cards.length === 3, "the three labels are still the trio the page shipped with",
      JSON.stringify(t.cards.map((c) => c.n + "@" + c.box.w + "x" + c.box.h)));
    chk(onType.length === 0, "no label stands on the ring of type, even at its float extreme",
      onType.join(" | ") || `clear of r=${rType}px (centre ${t.centre.x},${t.centre.y})` +
        (grazing.length ? " · grazing the outer hairline: " + grazing.join(" ") : ""));
    /* The band clips at overflow:hidden, so a label that travels through its edge is cut in half —
       and the rest box cannot show that. Every pose the float loop reaches is tested, rotation
       included, against the column's own box. */
    const clipped = [];
    for (const c of t.cards) {
      const hit = boxes(c).find((b) => b.l < t.visual.l - 1 || b.rt > t.visual.rt + 1 ||
        b.t < t.visual.t - 1 || b.bt > t.visual.bt + 1);
      if (hit) clipped.push(`${c.n}:${hit.l - t.visual.l}l/${t.visual.rt - hit.rt}r/` +
        `${hit.t - t.visual.t}t/${t.visual.bt - hit.bt}b`);
    }
    chk(clipped.length === 0, "no label is cut by the band's own clipping edge at its float extreme",
      clipped.join(" ") || JSON.stringify(t.cards.map((c) => `${c.n}: inset ` +
        `${c.lay.l - t.visual.l}/${t.visual.rt - c.lay.rt}/${c.lay.t - t.visual.t}/${t.visual.bt - c.lay.bt}`)));

    /* The ink is on the screen: diff the shipped badge against one with the ring deleted.
       Both shots are taken with every animation paused. Headless Chrome is not pixel-reproducible
       while a 60s spin and three float loops are running — the desk arm's pass-vs-pass floor came
       back at 12,328 changed pixels against an 8,458-pixel signal, which is the instrument's phase
       talking, not the page's. Freeze first and the only thing a diff can catch is ink. */
    const FREEZE = "*,*::before,*::after{animation-play-state:paused!important;transition:none!important}" +
      /* animation-play-state does not reach the two layers js drives from requestAnimationFrame: the
         parallax `translate:0 var(--py)` (css/style.css:638) and the pointer sheen. Both keep easing
         for as long as the page lives, so the desk arm's pass-vs-pass floor sat at 375 hard pixels —
         the instrument moving under itself. Pin them off; the seal's own paint is CSS-animated and
         stays frozen by the rule above. */
      ".hero__orb,.hero__card{translate:none!important}" +
      ".hero__card::after,.hero__visual::after,.hero__crest::after{opacity:0!important}";
    await C.setArm(FREEZE);
    await sleep(260);
    /* The freeze is a stylesheet, so it can move the very thing being cropped — a broad
       `translate:none` once un-centred the badge and the crop landed beside it, reporting 321
       changed pixels instead of 1,389. Every shot below is measured against this rect, so the rect
       is re-read here and the arm is refused if the instrument shifted the subject. */
    const now = JSON.parse(await C.ev("var b=document.querySelector('.hero__crest').getBoundingClientRect();" +
      "return JSON.stringify({x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width)})"));
    chk(now.x === t.crest.x && now.y === t.crest.y && now.w === t.crest.w,
      "the freeze does not move the badge the crop is measured on",
      `${now.x},${now.y} ${now.w} vs ${t.crest.x},${t.crest.y} ${t.crest.w}`);
    const raw = await C.shot();
    if (ARG.shots) writeFileSync(`${ARG.shots}-${name}.png`, raw);
    const before = pngPixels(raw);
    /* The floor is taken BEFORE the ring is deleted. Re-applying the freeze after the hidden-ring
       arm means the noise sample measures a stylesheet round trip — during which the paused
       bh-crest-spin animation is destroyed and rebuilt — rather than the page holding still. The
       desk arm's floor sat at 320-375 hard pixels in the badge's own lower-left while every rect and
       every playState printed stable, which is that round trip, not a live layer. */
    await sleep(160);
    const floor = pngPixels(await C.shot());
    await C.setArm(FREEZE + ".crest__ring{display:none!important}");
    await sleep(160);
    const bare = pngPixels(await C.shot());
    /* If the floor is not zero, say which layer is still alive rather than guessing: every rect the
       pixel claim depends on, re-read while the freeze is still on. */
    const layers = await C.ev("return [].map.call(document.querySelectorAll('.hero__card," +
      ".hero__crest,.crest__ring,.hero__orb,.hero__visual'),function(e){var b=e.getBoundingClientRect();" +
      "var a=e.getAnimations().map(function(x){return (x.animationName||'?')+' '+x.playState+' '+Math.round(x.currentTime||0);});" +
      "return (typeof e.className==='string'?e.className:e.getAttribute('class'))+'@'+Math.round(b.x)+','+Math.round(b.y)" +
      " + ' '+Math.round(b.width)+'x'+Math.round(b.height) + ' tf=' + getComputedStyle(e).transform + ' an=' + a.join('/');}).join('\\n  ')");
    await C.disarm();
    const crop = [t.crest.x, t.crest.y, t.crest.x + t.crest.w, t.crest.y + t.crest.h];
    chk(t.crest.x >= 0 && t.crest.y >= 0 && t.crest.x + t.crest.w <= opt.w &&
        t.crest.y + t.crest.h <= opt.h,
      "the whole badge is inside the camera's frame, so no sector is missing rather than unpainted",
      `crest ${t.crest.x},${t.crest.y} ${t.crest.w}x${t.crest.h} of ${opt.w}x${opt.h}`);
    const pct = content(before, ...crop);
    /* 60 levels, not 12. Freezing the CSS animations does not freeze the JS layers that ride the
       hero — the pointer sheen (--gx/--gy) and the parallax --py are driven from rAF — and at the
       soft threshold that drift measured 2,347 changed pixels against an 8,458-pixel signal, which
       made "the same picture twice" an unfailable claim. A letter edge is hard (max 201 here); a
       sheen is not. */
    const noise = diff(before, floor, ...crop, 60);
    const d = diff(before, bare, ...crop, 60);
    /* 0.62 to 0.90, not 0.70 to 0.90. The upper line's glyphs lean outward (ink at r=74..83 of the
       200-unit box) and the lower line's lean inward (r=65..74), so a band that only covers the
       outside half of the ring sees one line and calls the other missing. */
    const sec = ringSectors(before, bare, t.centre.x, t.centre.y,
      Math.round(t.centre.rad * 0.62), Math.round(t.centre.rad * 0.90), 12, 60);
    console.log(`  crop content ${pct}% | ring pixels: ${d.px}/${d.tot} hard-changed (mean ${d.mean}, max ${d.max})` +
      ` | same-arm floor ${noise.px}/${noise.tot}`);
    console.log("  sectors:", sec.join(" "));
    /* A crop the page painted over with a banner has no content to lose, and every diff below would
       read "identical" — which is how an occluded arm once reported the type as missing. */
    chk(pct > 8, "the seal's own box is actually visible to the camera, not covered by an overlay", `${pct}% varied pixels`);
    if (noise.px > 60) console.log("  live layers under the freeze:\n  " + layers);
    chk(noise.px <= 60, "the instrument repeats itself — two frozen shots of one arm hold the same hard edges",
      `${noise.px}px of drift against ${d.px}px of signal` +
      (noise.px > 60 ? "\n        drift where: " + heat(before, floor, ...crop) : ""));
    chk(d.px > 300, "the type paints", `${d.px}px of ${d.tot} in the seal's box`);
    chk(sec.filter((n) => n > 0).length >= 10, "and it goes all the way around the mark",
      `${sec.filter((n) => n > 0).length}/12 sectors lit, min ${Math.min(...sec)}`);
  }, opt);
}

let server = null;
if (!LIVE) {
  server = spawn("python3", [join(process.cwd(), "tools/serve-threaded.py"), String(PORT)], { stdio: "ignore" });
  await sleep(900);
}
const arms = {
  desk: () => geom("desk", { w: 1440, h: 900, dark: true, shots: ARG.shots }),
  light: () => geom("light", { w: 1440, h: 900, shots: ARG.shots }),
  phone390: () => geom("phone390", { w: 390, h: 844, mobile: true, dark: true, shots: ARG.shots }),
  narrow: () => geom("narrow", { w: 320, h: 568, mobile: true, dark: true, expectHidden: true }),
  rtl: () => geom("rtl", { w: 1440, h: 900, dark: true, url: "/index.html?lang=ar#seal", shots: ARG.shots }),
  reduce: () => geom("reduce", { w: 1440, h: 900, dark: true, reduce: true, shots: ARG.shots }),
};
for (const a of ARMS) { if (!arms[a]) { console.log("unknown arm:", a); fail++; } else await arms[a](); }
if (server) server.kill();
console.log(`\n==== crest: ${pass} pass, ${fail} fail ====`);
process.exit(fail ? 1 : 0);
