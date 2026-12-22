#!/usr/bin/env node
/*
 * #660 rig: prove the Dynamic Island nav in a real engine, not in a stylesheet regex.
 *
 * tests/nav-boot-stability.test.mjs and tests/nav-drawer-reach.test.mjs prove the CSS SAYS the
 * right thing. This proves the browser DOES it, on the claims the owner made:
 *
 *   "let it join the Island when scrolling and when hover let it separate from the island"
 *       -> the band stands at the top, folds into the pill past 160px of scroll, and comes back —
 *          with its items — the moment the pointer rests on the pill. Measured as the item COUNT in
 *          each list: a band that collapses while its items stay behind is a lost language
 *          switcher, and items that move while a copy stays is a duplicated one.
 *   "Let the island be short, but becomes long the way it is when hover"
 *       -> rail width at rest vs with the pointer on the pill.
 *   "When scrolling let the island just have the logo but when i hover on it let it show everything"
 *       -> (2026-12-22) the same resting read widened to all three surfaces the pill folds — rail,
 *          merged tail, and the controls at its right end — and tied to the pill's own box. Plus the
 *          keyboard path the fold is allowed to lean on: a focus landing on a folded control springs the
 *          pill, and nav.js keeps the items there while it holds focus, so scrolling away is not
 *          reaching them. At the top of the page the controls must stay painted — the fold is only for
 *          the merged state, and there the pill is their only home.
 *   "make it transparent and add up the apple Liquid Glass effects"
 *       -> five constructed-stylesheet arms over the same patch of live artwork (page-erased,
 *          pill-paints-nothing, blur-only, as-shipped, as-shipped-minus-the-blur), each shot twice.
 *          The frost is proven twice over: as a sharpness RATIO where the arms differ only by
 *          backdrop-filter, and as a per-pixel mean-|Δ| (mad) between the shipped build and a twin
 *          with the blur alone removed — because the glass's own specular ramp is brighter than the
 *          page under it, so a ratio cannot see it. The Δ is measured against a same-arm-twice noise
 *          floor, and the page is read two independent ways that must agree before any ratio counts.
 *          A confined backdrop would leave the pair pixel-equal, which is why the un-blurred arm is
 *          run at all: "the stylesheet contains a blur" is not evidence, "the blur changes the pixels"
 *          is. Cropping comes from a whole-viewport capture because Page.captureScreenshot's clip
 *          coordinates are page-space while the pill's rect is viewport-space, and guessing wrong
 *          there measures the hero instead of the glass.
 *   the sheet must stay reachable at every phone shape
 *       -> sheet top against --nav-h, and the last row's bottom against the cookie/lead layers
 *          after the sheet is scrolled to its own end, at 390x844 and at 320x568.
 *   the island has to survive the two axes the design was never drawn against
 *       -> --arms=rtl runs the machine on ?lang=ar and checks what a logical-property mistake looks
 *          like: the pill's inline padding flipped, no two children colliding, the rail's DOM order
 *          painting right-to-left, and the language sheet centred by the inline axis rather than by
 *          `left`.
 *       -> --arms=reduce emulates prefers-reduced-motion and checks the opposite failure: the
 *          motion gone (every island transition off, and no pseudo-element on the mark — the owner
 *          took its ring off on 2026-12-22, so reduce must not be what hides it) while the MACHINE and
 *          the glass stay — the fold, the separation, and the full-width spring all still happen, and
 *          backdrop-filter is still compositing.
 *
 *   node tools/island660.mjs                    all arms against the local build
 *   node tools/island660.mjs --arms=glass       one arm
 *   node tools/island660.mjs --arms=desk --dw=1200   the spring at its own boundary
 *   node tools/island660.mjs --live             production, same probes
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";

const argv = process.argv.slice(2);
const ARG = Object.fromEntries(argv.map((a) => a.replace(/^--/, "").split("=")));
const LIVE = "live" in ARG;
const PORT = Number(ARG.port || 8160);
const ARMS = (ARG.arms || "desk,glass,phone390,phone320,rtl,reduce,foldcls").split(",");
const ORIGIN = ARG.origin || (LIVE ? "https://www.brownhub283.com" : `http://127.0.0.1:${PORT}`);
const PAGE = ARG.path || "/index.html";
const SHOTS = ARG.shots || "";
/* The desk arm also runs at the spring's own boundary (--dw=1200), where the widest pill state has to
   fit for real, so the numbers quoted in css/style.css are read off the build and not computed by hand. */
const DW = Number(ARG.dw || 1440), DH = Number(ARG.dh || 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => Math.abs(a - b) <= 1;
/* "The island becomes long on hover" is a statement about the rail showing its whole link row, not
   about the number written in max-width. Measured on the live sheet: the row is 597px of content, the
   cap releases to the declared 830px, and scrollWidth equals clientWidth — so the ceiling never binds
   and a gate set above the content width can never pass, however well the pill opens. The two halves
   of that are both required: content fully painted (nothing clipped by the spring) and the row
   materially wider than the collapsed 0px it springs from. */
const sprung = (t) => {
  const f = String(t.railFit || "-").split("/");
  const scroll = Number(f[0]), client = Number(f[1]);
  return t.railW >= 400 && f.length === 3 && scroll === client;
};

/* One no-clipping proof, usable in either direction, because scrollWidth/clientWidth alone means
   different things in the two of them:
   - scrollWidth counts a descendant's own scrollable overflow, and only on the side the writing mode
     makes scrollable. A CLOSED panel (visibility:hidden, still laid out) hanging past the inline-end
     edge therefore inflates the pair in Arabic and is invisible to it in English. Measured on the
     Arabic build 2026-12-22: scroll/client = 641/523 with all six row boxes inside the rail, and the
     whole difference was the closed About drop (`.nav__drop` on inset-inline-start:50% +
     translate(-50%)) sticking 118px past the left edge; delete the closed panels and it reads 523/523.
   - So the row's own boxes being inside the rail is the product fact, and the panels-deleted pair is
     the control that proves nothing else was clipped behind that noise. */
const PANELS = "html.is-island .nav__menu .mega,html.is-island .nav__menu .nav__drop{display:none!important}";
const ROWJS = `var m=document.querySelector('.nav__menu'),g=m.getBoundingClientRect(),cut=[],sum=0;
[].forEach.call(m.querySelectorAll(':scope > li'),function(li){var r=li.getBoundingClientRect();
  if(r.width<1)return;sum+=r.width;
  if(r.left<g.left-1||r.right>g.right+1)cut.push(((li.textContent||'').trim().replace(/\\s+/g,' ').slice(0,10))
    +'@'+Math.round(r.left)+'-'+Math.round(r.right));});
return JSON.stringify({fit:m.scrollWidth+'/'+m.clientWidth,box:Math.round(g.width),row:Math.round(sum),cut:cut});`;
async function rowProof(C) {
  const shipped = JSON.parse(await C.ev(ROWJS));
  await C.setArm(PANELS);
  const bare = JSON.parse(await C.ev(ROWJS));
  await C.disarm();
  return { shipped, bare, ok: bare.cut.length === 0 && bare.fit.split("/")[0] === bare.fit.split("/")[1] };
}

/* ---------------------------------------------------------------- PNG pixels
   The glass claim is about composited pixels, so the rig reads them. Chrome hands back a PNG; this
   decodes the colour types it actually emits (2=RGB, 6=RGBA), 8-bit, no interlace. Kept inline so a
   passing number always names the exact bytes that were captured. */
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
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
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

/** mean |right|+|down| gradient, mean per-pixel chroma (max-min channel), mean RGB over a rect.
 *  gradient is the instrument for "is the backdrop sharp behind the pill"; chroma for "is there any
 *  colour in there at all" — a glass under chroma ~20 is grey whatever the CSS says. */
function stats(img, x0, y0, x1, y1) {
  const { w, h, ch, data } = img;
  x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(w - 1, x1 | 0); y1 = Math.min(h - 1, y1 | 0);
  let grad = 0, n = 0, cr = 0, R = 0, G = 0, B = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * ch, j = ((y + 1) * w + x) * ch, k = (y * w + x + 1) * ch;
      R += data[i]; G += data[i + 1]; B += data[i + 2];
      cr += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
      grad += Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2])
            + Math.abs(data[i] - data[k]) + Math.abs(data[i + 1] - data[k + 1]) + Math.abs(data[i + 2] - data[k + 2]);
      n++;
    }
  }
  if (!n) throw new Error("empty crop");
  return { px: n, grad: +(grad / (n * 6)).toFixed(2), chroma: +(cr / n).toFixed(1), rgb: [Math.round(R / n), Math.round(G / n), Math.round(B / n)] };
}

/** mean absolute RGB delta over the same rect of two images. A gradient RATIO cannot answer "does the
 *  frost contribute on the shipped build", because the glass paints its own specular ramp inside the
 *  crop — measured 2026-12-22, that ramp alone is ~0.77 per pixel over the top stop, which is already
 *  larger than the page it is sitting on (0.69), so both arms read the same sharpness whatever the
 *  backdrop is doing. Two arms that differ ONLY by `backdrop-filter` and do not produce identical
 *  pixels do prove the filter changes what the glass paints. */
function mad(a, b, x0, y0, x1, y1) {
  if (a.w !== b.w || a.h !== b.h) throw new Error("size mismatch: cannot diff two crops of a moving page");
  x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0);
  x1 = Math.min(a.w - 1, x1 | 0); y1 = Math.min(a.h - 1, y1 | 0);
  let d = 0, n = 0, mx = 0, over = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * a.w + x) * a.ch, j = (y * b.w + x) * b.ch;
      const p = Math.abs(a.data[i] - b.data[j]) + Math.abs(a.data[i + 1] - b.data[j + 1]) + Math.abs(a.data[i + 2] - b.data[j + 2]);
      d += p; if (p > mx) mx = p; if (p > 12) over++;
      n++;
    }
  }
  if (!n) throw new Error("empty crop");
  return { px: n, mad: +(d / n).toFixed(2), max: mx, hot: +(over / n * 100).toFixed(1) };
}

/* ---------------------------------------------------------------- page probe */
const PROBE = `(function(){
  var d=document, de=d.documentElement, cs=getComputedStyle;
  function box(e){ if(!e) return null; var r=e.getBoundingClientRect();
    return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}; }
  var header=d.querySelector('.site-header'), band=d.querySelector('.topnav'),
      slot=d.getElementById('topnav-slot'), tail=d.getElementById('nav-tail'),
      isl=d.querySelector('.nav__island'), rail=d.getElementById('nav-menu'),
      loc=d.getElementById('locale'), btn=loc&&loc.querySelector('.locale__btn'),
      panel=d.getElementById('locale-list'), mega=d.getElementById('mega-services'),
      svcs=d.querySelector('.nav__menu a[href$="services.html"]');
  var names=function(ul){ return Array.prototype.map.call(ul?ul.children:[], function(li){
      var a=li.querySelector('a,button'); return (a?a.textContent:'').trim().slice(0,12); }).join(','); };
  return JSON.stringify({ y:Math.round(scrollY), cls:de.className.replace(/\\s+/g,' ').slice(0,60),
    navh:cs(de).getPropertyValue('--nav-h').trim(),
    merged: header?header.classList.contains('is-tail-merged'):null,
    hdr: Math.round(header.getBoundingClientRect().height),
    bandH: band?Math.round(band.getBoundingClientRect().height):-1,
    bandMax: band?cs(band).maxHeight+' '+cs(band).overflow:'-',
    slot: slot?slot.children.length:-1, tail: tail?tail.children.length:-1,
    tailDisp: tail?cs(tail).display+' w'+Math.round(tail.getBoundingClientRect().width):'-',
    slotNames: names(slot), tailNames: names(tail),
    pill: box(isl), pillH: isl?Math.round(isl.getBoundingClientRect().height):-1,
    /* The owner's rulings of 2026-12-22 fold the tail and the controls away with the rail ("When
       scrolling let the island just have the logo"), then widen what rests ("Expand the size of the
       island like that of the template when scrolling but shows everything on hover the way it is" —
       the template is dynamiclake.com/liquidglass, whose .closed rail rests at 110px). So a resting
       merged pill is the mark plus a 110px blank rail reserve. Painted widths are the claim;
       pillW vs logoW is the tie — the pill declares 18px of leading and 10px of trailing padding,
       the rail's 10px lead comes back with the reserve, so the resting pill is the mark plus 150. */
    tailW: tail?Math.round(tail.getBoundingClientRect().width):-1,
    tailOp: tail?cs(tail).opacity+' '+cs(tail).overflow:'-',
    actW: (function(){ var a=d.querySelector('.nav__actions'); return a?Math.round(a.getBoundingClientRect().width):-1; })(),
    actOp: (function(){ var a=d.querySelector('.nav__actions'); return a?cs(a).opacity+' '+cs(a).overflow:'-'; })(),
    logoW: (function(){ var l=d.querySelector('.logo-img'); return l?Math.round(l.getBoundingClientRect().width):-1; })(),
    pillW: isl?Math.round(isl.getBoundingClientRect().width):-1,
    /* The phone sheet cap is written against --nav-h, which is only the sheets top edge if the pill
       paints exactly its declared min-height. These are the children that decide that height. */
    islKids: isl?Array.prototype.map.call(isl.children, function(e){ var r=e.getBoundingClientRect();
      var cs=getComputedStyle(e); return e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+'.'+String(e.className).trim().split(/\\s+/)[0]
        +':'+Math.round(r.height)+'['+cs.height+'/'+cs.minHeight+'/'+cs.paddingTop+'+'+cs.paddingBottom+']'; }).join(' '):'-',
    pillBg: isl?cs(isl).backgroundColor:'-',
    beforeBf: isl?(cs(isl,'::before').backdropFilter||cs(isl,'::before').webkitBackdropFilter):'-',
    beforeBg: isl?String(cs(isl,'::before').backgroundImage).slice(0,46):'-',
    railW: rail?Math.round(rail.getBoundingClientRect().width):-1,
    /* Does the 830px cap actually bind, or is the rail's own content narrower than the ceiling it is
       given? scrollWidth is the content the clip hides, clientWidth what is painted: equal means
       nothing is cut off, so the spring's visible travel is the link row's real width and a gate
       written against the CSS comment's arithmetic would be testing a number nobody designed. */
    railFit: rail?(rail.scrollWidth+'/'+rail.clientWidth+'/'+[].reduce.call(rail.children,function(n,c){var w=c.getBoundingClientRect().width;if(!w)return n;var g=parseInt(getComputedStyle(rail).columnGap,10);return n+w+(isNaN(g)?0:g);},0).toFixed(0)):'-',
    railMax: rail?cs(rail).maxWidth:'-', railOp: rail?cs(rail).opacity:'-',
    /* The rail clip is keyed to .nav__island:not(:hover), so a rail measured closed is only a
       defect if the pill actually reports the hover. Separating "the CSS is wrong" from "the
       synthetic cursor is not where I think it is" needs the state read from the page, not
       inferred from the CDP call that was made. */
    hovIsl: isl?isl.matches(':hover'):null, hovHdr: header?header.matches(':hover'):null,
    /* --gx is written by nav.js own pointermove handler, so it proves the islands block of that
       script ran at all — the difference between "the machine refused" and "the machine is not
       wired up in this document". */
    gx: isl?isl.style.getPropertyValue('--gx'):'-',
    caretOp: (function(){ var c=d.querySelector('.nav__item--mega > .nav__caret'); return c?cs(c).opacity:'-'; })(),
    toggle: (function(){ var t=d.querySelector('.nav__toggle'); return t?cs(t).display:'none'; })(),
    locPos: panel?cs(panel).position:'-', locOpen: loc?loc.classList.contains('is-open'):null,
    locBtn: box(btn), locPanel: box(panel), locOpts: panel?panel.querySelectorAll('.locale__opt').length:-1,
    megaHidden: mega?mega.getAttribute('aria-hidden'):'-', svcs: box(svcs),
    /* Every rendered link in the rail, including the nested drop rows. Returned as data, not as a
       joined string: the label "Website & Software" contains spaces, and a space-joined line of
       rows is parsed apart at the wrong places — which lost a row and then threw on the fragment. */
    sheetRows: rail?(function(){ var rb=rail.getBoundingClientRect(), out=[];
      [].forEach.call(rail.querySelectorAll('a'), function(a){ var r=a.getBoundingClientRect();
        if(!r.height) return;
        out.push({ t:(a.textContent||'').trim().replace(/\\s+/g,' ').slice(0,16), y:Math.round(r.y),
          h:Math.round(r.height), b:Math.round(r.bottom),
          in:r.top>=rb.top-1&&r.bottom<=rb.bottom+1 }); });
      return out; })() : [],
    /* The transitions still in flight. Assertions read getComputedStyle, which answers with the
       ANIMATING value — 641px of a declared 830px — so this is what tells a settled state from a
       sampled one. Only CSSTransition: the logo seal is an infinite CSSAnimation and would never
       let a wait finish. */
    anims: document.getAnimations().filter(function(a){
      return a instanceof CSSTransition && a.playState==="running"; }).length,
    sheetBox: box(rail), sheetScroll: rail?(rail.scrollHeight+'/'+rail.clientHeight+'/'+Math.round(rail.scrollTop)):'-',
    overlays: (function(){ var o=[]; [].forEach.call(d.querySelectorAll('body>div,body>aside'), function(e){
      var r=e.getBoundingClientRect(), z=cs(e).zIndex, st=cs(e).position;
      if(st==='fixed' && r.height>0 && r.top<innerHeight && r.top>innerHeight*0.5) o.push((e.id||e.className).toString().slice(0,16)+':z'+z+'@'+Math.round(r.top)+'+'+Math.round(r.height)); });
      return o.join(' ')||'none'; })(),
    cookieH: cs(de).getPropertyValue('--cookie-h').trim(), leadH: cs(de).getPropertyValue('--lead-h').trim(),
    vw: innerWidth, vh: innerHeight, hover: matchMedia('(hover:hover)').matches,
    fine: matchMedia('(pointer:fine)').matches, errs: window.__i660errs||[] });
})()`;

const SEED = `(function(){ window.__i660errs=[]; window.__i660sc=0;
  addEventListener('scroll',function(){ window.__i660sc++; },true);
  addEventListener('error',function(e){
  if(e instanceof ErrorEvent) window.__i660errs.push(e.message+' @'+String(e.filename||'').split('/').pop()+':'+e.lineno); },true);
  var W=window.__i660s=[]; try{ new PerformanceObserver(function(l){ for(var ev of l.getEntries()){ if(ev.hadRecentInput) continue;
    W.push({v:+(ev.value*1e5).toFixed(4), t:Math.round(ev.startTime),
      src:(ev.sources||[]).slice(0,4).map(function(s){ var n=s.node, p=n&&(n.className||n.id||n.nodeName);
        return (n&&n.tagName?n.tagName.toLowerCase():'?')+(typeof p==='string'&&p?'.'+String(p).trim().split(/\\s+/)[0]:'')
          +' '+Math.round(s.previousRect.y)+','+Math.round(s.previousRect.height)+'->'+Math.round(s.currentRect.y)+','+Math.round(s.currentRect.height); }).join('|') });
  } }).observe({type:'layout-shift',buffered:true}); }catch(err){ window.__i660errs.push('po:'+err.message); }
})();`;

/* ---------------------------------------------------------------- session */
let pass = 0, fail = 0;
const chk = (ok, label, detail) => {
  console.log(`   ${ok ? "PASS" : "FAIL"}  ${label}${detail ? "   [" + detail + "]" : ""}`);
  ok ? pass++ : fail++;
};

async function session(name, opt, body) {
  const profile = mkdtempSync(join(tmpdir(), "i660-" + name + "-"));
  let chrome, ws, nextId = 0;
  const pending = new Map(), waits = [];
  ws = null;
  const onMessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const w = pending.get(m.id); pending.delete(m.id);
      m.error ? w.reject(new Error(m.method + ": " + m.error.message)) : w.resolve(m.result); return; }
    for (const w of waits.slice()) if (w.method === m.method) { waits.splice(waits.indexOf(w), 1); w.resolve(m); }
  };
  /* The timeout is not decoration. A previous run waited twelve minutes at 0.18s of CPU because the
     Chrome it spawned died mid-arm and this promise simply never settled: a hung rig reads as a slow
     rig, and the output pipe hid even that. A dead devtools endpoint is now an error naming the method. */
  const send = (method, params) => new Promise((res, rej) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); rej(new Error("CDP " + method + " timed out after 20s (chrome gone?)")); }
    }, 20000);
    pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } });
    try { ws.send(JSON.stringify({ id, method, params: params || {} })); }
    catch (e) { clearTimeout(timer); pending.delete(id); rej(new Error("CDP " + method + " could not be sent: " + e.message)); }
  });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: "(() => {" + expr + "})()", returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("page threw: " + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  const probe = async () => JSON.parse(await ev("return " + PROBE));
  const shot = async () => pngPixels(Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  /* Two events at the same point, because that is what a hand does. A single synthetic mouseMoved
     sets the cursor position, but the pill also MOVES under it (the band standing slides the glass
     down 45px), and Chrome only re-resolves :hover on the next real pointer event. One dispatch can
     therefore leave the hover node current while the style sheet still holds the pre-move answer —
     which reads as ".nav__island:hover is true and the rail is still clipped". */
  const move = async (x, y) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(x), y: Math.round(y), buttons: 0 });
    await sleep(40);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(x), y: Math.round(y), buttons: 0 });
  };
  const click = async (x, y) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(x), y: Math.round(y) });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 });
  };
  const goto = async (y) => {
    /* A programmatic scrollTo moves the viewport without the browser delivering a scroll event inside
       the time a headless frame budget allows — measured: scrollY read 600 while a capture-phase
       counter on window saw zero events, and js/nav.js folds on that event. So the rig scrolls the way
       a hand does as well, then pins the exact offset. What it reports is how many real events the
       document delivered, so a fold can never be attributed to nav.js on a nudge the browser never sent. */
    await ev(`scrollTo({top:${y},behavior:'instant'}); return 1;`);
    const before = await ev("return window.__i660sc");
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: Math.round(opt.w * 0.7), y: Math.round(opt.h * 0.8),
      deltaX: 0, deltaY: 120, pointerType: "mouse", timestamp: Date.now() / 1000 });
    await sleep(60);
    await ev(`scrollTo({top:${y},behavior:'instant'}); return 1;`);
    await sleep(120);
    return { y, fired: (await ev("return window.__i660sc")) - before };
  };
  /* Wait for the state to stop moving rather than for a guessed duration. Every one of the owner's
     three rulings is expressed as a transition (band max-height .45s, rail max-width .6s spring,
     locale panel .25s), and a fixed sleep can only ever be wrong: too short and the probe reads an
     interpolating max-width and reports the design as broken; too long and the whole rig crawls.
     The wait is paced on rAF so it advances with the frames headless actually produces.

     The flush at the top of each poll is what makes that honest. Chrome re-resolves :hover lazily, so
     a hover the pointer just caused has no transition object yet — document.getAnimations() answers
     zero, idle() reports quiet, and the value the very next probe reads is the transition START
     (0px), because that probe's own getComputedStyle is what finally creates it. Measured exactly
     that way: computed 0px with max-width/running present. So every poll forces the style resolution
     first and only then asks what is animating. */
  const FLUSH = 'void document.body.offsetHeight;var fw=[".nav__island",".nav__menu",".topnav",".locale__panel",".site-header"];' +
    'for(var fi=0;fi<fw.length;fi++){var fe=document.querySelector(fw[fi]);if(fe){var cs=getComputedStyle(fe);cs.maxWidth;cs.maxHeight;cs.opacity;cs.transform;}}';
  const idle = async (limit) => {
    const until = Date.now() + (limit || 6000);
    let quiet = 0;
    while (Date.now() < until) {
      const running = await ev(`new Promise(function(r){requestAnimationFrame(function(){${FLUSH}
        r(document.getAnimations().filter(function(a){
          return (typeof CSSTransition==='undefined'||a instanceof CSSTransition)&&a.playState==='running';}).length);});});`);
      if (!running) { if (++quiet >= 2) return true; } else quiet = 0;
      await sleep(90);
    }
    return false;
  };
  /* "Settled" is a statement about the numbers, so wait on the numbers. Polling getAnimations() alone
     was not enough: Chrome re-resolves :hover lazily on the next pointer event, so a poll can find no
     transition object yet, report quiet, and the following probe then reads 38px of a 45px band or
     pill top 54 instead of 61 — an interpolating value wearing the clothes of a result. Sampling the
     painted boxes until three reads in a row are identical waits out whatever the engine is actually
     doing, and idle() afterwards confirms no transition object is left running. */
  const SIG = 'var s=[".site-header",".topnav",".nav__island",".nav__menu",".nav__tail",".nav__actions"],o=[];' +
    'for(var i=0;i<s.length;i++){var e=document.querySelector(s[i]);if(!e){o.push("-");continue;}' +
    'var r=e.getBoundingClientRect(),c=getComputedStyle(e);' +
    'o.push(Math.round(r.width)+","+Math.round(r.height)+","+Math.round(r.y)+","+Math.round(r.x)+","+c.maxWidth+","+c.maxHeight+","+c.opacity);}return o.join("|");';
  const rest = async (ms, limit) => {
    await sleep(ms || 80);
    const until = Date.now() + (limit || 5000);
    let prev = null, same = 0;
    while (Date.now() < until) {
      const sig = await ev(SIG);
      if (sig === prev) same++; else { same = 0; prev = sig; }
      if (same >= 3) return idle(2500);
      await sleep(110);
    }
    return false;
  };
  /* Coordinates are read at the moment of use, never carried from an earlier probe: the pill shifts
     when the band folds, so a button rect cached across a scroll points the click at empty glass. */
  const at = async (sel) => {
    const r = await ev(`var e=document.querySelector(${JSON.stringify(sel)}); if(!e) return '';
      var b=e.getBoundingClientRect(); return Math.round(b.x+b.width/2)+','+Math.round(b.y+b.height/2);`);
    if (!r) throw new Error("nothing painted at " + sel);
    const [x, y] = r.split(",").map(Number);
    return { x, y };
  };
  /* Matched-rule audit through CDP. Returns the declared value of `prop` from every rule the engine
     says applies, plus the computed value, plus any animation that overrides them. */
  let domains = false;
  const why = async (sel, prop) => {
    try {
      if (!domains) { await send("DOM.enable"); await send("CSS.enable"); domains = true; }
      const root = (await send("DOM.getDocument", { depth: 1 })).root.nodeId;
      const node = (await send("DOM.querySelector", { nodeId: root, selector: sel })).nodeId;
      if (!node) return "no node for " + sel;
      const m = await send("CSS.getMatchedStylesForNode", { nodeId: node });
      const hits = (m.matchedCSSRules || []).filter((r) => (r.rule.cssProperties || [])
        .some((p) => p.name === prop)).map((r) => {
        const d = r.rule.cssProperties.find((p) => p.name === prop);
        return (r.rule.selectorList.text || "?").slice(0, 70) + "{" + prop + ":" + d.value + "}";
      });
      const cs = (await send("CSS.getComputedStyleForNode", { nodeId: node })).computedStyle
        .filter((p) => p.name === prop).map((p) => p.value).join(",");
      const anim = await ev(`var e=document.querySelector(${JSON.stringify(sel)}); return JSON.stringify(
        e.getAnimations().map(function(a){ return (a.transitionProperty||a.animationName||'?')+'/'+a.playState; }).slice(0,6));`);
      return JSON.stringify({ computed: cs, rules: hits, anims: anim });
    } catch (e) { return "why: " + e.message; }
  };
  /* A constructed stylesheet, rewritten in place. insertRule on the loaded sheet needs index
     bookkeeping (two arms at index 0 delete each other), and adoptedStyleSheets cascade after the
     document sheets so !important in there wins without fighting specificity. */
  const setArm = async (text) => { await ev(`if(!window.__i660sheet){window.__i660sheet=new CSSStyleSheet();document.adoptedStyleSheets=[window.__i660sheet];}
      window.__i660sheet.replaceSync(${JSON.stringify(text)}); return document.adoptedStyleSheets.length;`); };
  const disarm = () => setArm("");
  /* js/promo.js opens the home welcome card as a dialog behind a full-viewport backdrop at z-index
     9992 — over the header at 100. Every hover, click and screenshot in this rig would otherwise be
     measuring the modal instead of the nav. Escape is the card's own dismiss affordance, so closing
     it this way is what a visitor does, not a bypass. */
  const dismiss = async () => {
    const before = await ev('var b=document.getElementById("home-promo"); return b ? (b.hidden ? "closed" : "OPEN") : "none";');
    if (before !== "OPEN") return before;
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 53 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 53 });
    await sleep(400);
    return before + "->" + (await ev('var b=document.getElementById("home-promo"); return b.hidden ? "closed" : "still-open";'));
  };

  try {
    /* Port 0, and the port is read back out of THIS profile's DevToolsActivePort. Asking for a fixed
       port is what hung the last run: two arms both named 9460, the second Chrome failed to bind and
       exited quietly, and the second rig spent twelve minutes attached to the first one's browser —
       wrong viewport, wrong page, waits that never resolve. A file inside a directory mkdtemp just
       made for this arm can only have been written by the child this arm owns. */
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new",
      "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
      `--window-size=${opt.w},${opt.h}`, "about:blank",
    ], { stdio: "ignore", detached: true });
    const portFile = join(profile, "DevToolsActivePort");
    let real = 0;
    for (let i = 0; i < 80 && !real; i++) {
      await sleep(150);
      try { real = Number(readFileSync(portFile, "utf8").split("\n")[0].trim()); } catch (e) {}
    }
    if (!real) throw new Error("chrome never wrote its DevToolsActivePort");
    const page = (await (await fetch(`http://127.0.0.1:${real}/json/list`)).json()).find((p) => p.type === "page");
    if (!page) throw new Error("no page target on " + real);
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = onMessage; setTimeout(() => rej(new Error("devtools socket never opened")), 15000); });
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setDeviceMetricsOverride", { width: opt.w, height: opt.h, deviceScaleFactor: 1, mobile: !!opt.mobile });
    if (opt.mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    /* One call, both features: setEmulatedMedia REPLACES the feature list, so a second call for
       prefers-reduced-motion would silently undo the dark scheme the island is styled against. */
    const feats = [];
    if (opt.dark) feats.push({ name: "prefers-color-scheme", value: "dark" });
    if (opt.reduce) feats.push({ name: "prefers-reduced-motion", value: "reduce" });
    if (feats.length) await send("Emulation.setEmulatedMedia", { features: feats });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: SEED });
    await send("Page.navigate", { url: ORIGIN + (opt.url || PAGE) });
    for (let i = 0; i < 160; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(120); }
    await sleep(opt.settle || 1500);
    await body({ probe, shot, move, click, goto, ev, setArm, disarm, dismiss, send, idle, rest, at, why });
  } catch (e) {
    console.log(`  !! ${name}: ${e.message}`);
    fail++;
  } finally {
    try { ws && ws.close(); } catch (e) {}
    /* detached:true put the browser in its own process group, so the group is what has to die. A bare
       chrome.kill() leaves the zygote and renderer children behind holding the profile, which is how
       the profile rm at the end of this block fails and how a stale browser survives to be mistaken
       for the next run's. */
    if (chrome && chrome.pid) {
      try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) { try { chrome.kill("SIGKILL"); } catch (e2) {} }
      await sleep(300);
    }
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch (e) { console.log("  left profile " + profile); }
  }
}

/* =============================================================== desk arm */
async function desk() {
  console.log(`\n===== DESK ${DW}x${DH} — band machine, pill spring, language panel =====`);
  await session("desk", { w: DW, h: DH, dark: true, settle: 1900 }, async (C) => {
    /* A headless Chrome boots its synthetic cursor at 0,0, which is inside the header — and since
       2026-12-22 the header is exactly what holds the band open, so every fold assertion below would
       otherwise be testing a pointer that is legitimately resting on the nav. Park the cursor in the
       page body first, and tally the headers enter/leave before it moves, so the counts describe the
       whole run rather than the part of it after a first assertion. */
    await C.ev(`var i=document.querySelector(".nav__island"); window.__pe={};
      ["pointerenter","pointerover","pointermove","click"].forEach(function(t){ i.addEventListener(t,function(){ window.__pe[t]=(window.__pe[t]||0)+1; },true); });
      window.__hl={}; var hd=document.querySelector(".site-header");
      ["pointerenter","pointerleave"].forEach(function(t){ hd.addEventListener(t,function(){ window.__hl[t]=(window.__hl[t]||0)+1; },true); });
      return 1;`);
    await C.move(20, 870); await C.rest();
    const t0 = await C.probe();
    console.log("  boot:", JSON.stringify({ navh: t0.navh, hdr: t0.hdr, bandH: t0.bandH, slot: t0.slot, tail: t0.tail, pillH: t0.pillH, railW: t0.railW, railMax: t0.railMax, merged: t0.merged, hovHdr: t0.hovHdr, hover: t0.hover, fine: t0.fine }));
    chk(t0.merged === false, "band stands at the top of the page", "merged=" + t0.merged);
    chk(t0.bandH >= 40, "utility band is painted open", t0.bandH + "px");
    chk(t0.slot >= 1 && t0.tail === 0, "items start in the band", `slot=${t0.slot} tail=${t0.tail} [${t0.slotNames}]`);
    chk(t0.navh === "129px", "boot --nav-h is the desk header", t0.navh + " vs painted " + t0.hdr);
    chk(same(t0.hdr, 129), "header box equals its boot --nav-h", t0.hdr + "px");
    chk(t0.railW < 40, "rail is collapsed at rest — the pill is short", t0.railW + "px, max " + t0.railMax);
    /* Clause three of the owner's ruling of 2026-12-22: "when it goes to the home let the language and
       my request detach from it and stay at the top the way they where". Up here search and display
       mode are the only controls the pill holds, so they stay painted — the fold is the merged state's. */
    chk(t0.actW >= 60, "at the top of the page the pill still carries its controls",
      `actions=${t0.actW}px (${t0.actOp}), pill=${t0.pillW}px around a ${t0.logoW}px mark`);
    if (t0.errs.length) console.log("  page errors at boot: " + t0.errs.join(" ; "));

    /* The welcome card is a dialog with a backdrop over the header, so the nav is meant to be inert
       underneath it. Close it the way a visitor does, then confirm the backdrop leaving put the pill
       back on the pointer's path. */
    console.log("  modal:", await C.dismiss());
    await C.goto(0); await C.rest();
    const t0b = await C.probe();
    chk(t0b.slot >= 1 && t0b.merged === false, "with the card gone the band still stands with its items",
      `slot=${t0b.slot} tail=${t0b.tail} merged=${t0b.merged}`);
    console.log("  island children:", t0b.islKids);

    /* --- scroll past 160: the band folds and its items move into the pill --- */
    /* Class-change history armed BEFORE the scroll, because "the fold did not happen" has two
       families of cause — the trigger never reached nav.js, or it did and something refused — and
       only the page can say which. */
    await C.ev(`window.__cl=[]; var hd=document.querySelector(".site-header");
      new MutationObserver(function(){ window.__cl.push(Math.round(performance.now())+
        (hd.classList.contains("is-tail-merged")?"=fold":"=stand")); })
        .observe(hd, {attributes:true, attributeFilter:["class"]}); return 1;`);
    const g1 = await C.goto(600); const s1 = await C.rest();
    const t1 = await C.probe();
    console.log("  scroll fired:", JSON.stringify(g1), "class history:", await C.ev("return JSON.stringify(window.__cl.slice(0,8));"));
    /* Every input of nav.js sync() printed next to its result, because "it did not fold" has four
       possible causes (not wide, no hover, not scrolled, the pointer is held in the header) and the
       class alone does not distinguish them. The enter/leave tally shows whether the synthetic cursor
       ever told the header it was there. */
    console.log("  sync inputs:", await C.ev(`var ae=document.activeElement;
      return JSON.stringify({y:Math.round(scrollY), wide:matchMedia("(min-width: 1200px)").matches,
        hov:matchMedia("(hover: hover)").matches, act:ae?(ae.tagName.toLowerCase()+(ae.id?'#'+ae.id:'')+' in-slot:'+(document.getElementById("topnav-slot").contains(ae))):'none',
        hl:JSON.stringify(window.__hl||{}), notHov:!!document.querySelector(".nav__island:not(:hover)"),
        cls:document.documentElement.className.replace(/\\s+/g,' ')});`));
    chk(s1 === true, "the fold finished its transitions before the read", "anims still running: " + t1.anims);
    console.log("  scrolled 600:", JSON.stringify({ merged: t1.merged, bandH: t1.bandH, bandMax: t1.bandMax, slot: t1.slot, tail: t1.tail, tailDisp: t1.tailDisp, hdr: t1.hdr, tailNames: t1.tailNames }));
    chk(t1.merged === true, "band folds into the island past 160px", "is-tail-merged=" + t1.merged);
    chk(t1.bandH <= 1, "the folded band has no height left", t1.bandH + "px (max-height " + t1.bandMax + ")");
    chk(t1.slot === 0 && t1.tail >= 1, "the items moved there, and no copy stayed", `slot=${t1.slot} tail=${t1.tail} [${t1.tailNames}]`);
    chk(same(t1.hdr, 84), "the header box is the pill-only height once folded", t1.hdr + "px");
    chk(t1.tailDisp.startsWith("flex"), "the pill's tail is on screen", t1.tailDisp);

    /* --- and untouched, the folded pill wears the mark and the template's rail reserve ---
       Clause one of the owner's ruling of 2026-12-22: "When scrolling let the island just have the
       logo". Clause three, later the same day, widened what rests: "Expand the size of the island
       like that of the temple when scrolling but shows everything on hover the way it is" — the
       temple is the template, dynamiclake.com/liquidglass, whose .closed rail rests at
       max-width:110px;opacity:0. So the glass is the mark plus a 110px blank reserve, and the tail
       and the controls still fold to nothing. The items are still IN the tail (t1.tail above), which
       is what makes this a fold and not a removal: they come back on hover, and the next sub-arm
       shows a keyboard reaching them does too. The pill's own box is the tie — 18px leading + 10px
       trailing padding + the mark + the rail's restored 10px lead + the 110px reserve = mark + 150. */
    console.log("  resting merged pill:", JSON.stringify({ pillW: t1.pillW, logoW: t1.logoW, railW: t1.railW,
      railMax: t1.railMax, tailW: t1.tailW, tailOp: t1.tailOp, actW: t1.actW, actOp: t1.actOp, hovIsl: t1.hovIsl }));
    chk(t1.tailW < 6 && t1.actW < 6, "scrolled and not touched, the tail and the controls fold to nothing",
      `tail=${t1.tailW}px actions=${t1.actW}px (${t1.tailOp} / ${t1.actOp}) island:hover=${t1.hovIsl}`);
    chk(t1.railW === 110 && t1.railMax === "110px", "and the rail keeps the template's 110px reserve",
      `rail=${t1.railW}px (max ${t1.railMax})`);
    chk(same(t1.pillW - t1.logoW, 150), "so the glass is the mark plus the reserve and its own padding",
      `pill=${t1.pillW}px around a ${t1.logoW}px mark`);
    /* Reachability, not appearance: the fold is keyed to `:not(:focus-within)`, so a Tab that lands on a
       folded control springs the pill before the visitor can be stranded behind it. focus() drives the
       same cascade a Tab does. */
    console.log("  focus a folded control:", await C.ev(`var b=document.querySelector('#nav-tail .locale__btn');
      if(!b) return 'no-button-in-tail'; b.focus();
      return 'active=' + String(document.activeElement.className).slice(0,24);`));
    const s1f = await C.rest(); const t1f = await C.probe();
    console.log("  merged, tail focused:", JSON.stringify({ merged: t1f.merged, tail: t1f.tail, tailW: t1f.tailW,
      actW: t1f.actW, railW: t1f.railW, tailOp: t1f.tailOp }));
    chk(s1f === true, "the focus spring finished its transitions before the read", "anims: " + t1f.anims);
    chk(t1f.merged === true && t1f.tail >= 1, "focus holds the items in the pill instead of yanking them back",
      `merged=${t1f.merged} tail=${t1f.tail}`);
    chk(t1f.tailW > 40 && t1f.actW > 40, "a keyboard reaching the folded tail springs the whole pill open",
      `tail=${t1f.tailW}px actions=${t1f.actW}px`);
    await C.ev("document.activeElement.blur(); return 1;"); await C.rest();

    /* --- pointer into the header: the band stands again, with its items ---
       The point is the HEADER centre, not the folded pill's: entering the header is what separates
       them, so by the time the cursor is on the nav the pill has already slid down 45px and its old
       centre is band. Aiming at the cached pill rect measures the gap, not the glass. */
    const hp = await C.at(".site-header");
    console.log("  hit stack at header centre", hp.x + "," + hp.y + ":",
      await C.ev(`return Array.prototype.map.call(document.elementsFromPoint(${hp.x},${hp.y}).slice(0,6), function(e){
        var cs=getComputedStyle(e); return e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\\s+/)[0]:'')+' z'+cs.zIndex+' pe'+cs.pointerEvents; }).join(' < ')`));
    await C.move(hp.x, hp.y); const s2 = await C.rest();
    const t2 = await C.probe();
    chk(s2 === true, "the separate-and-spring finished before the read", "transitions still running: " + t2.anims);
    console.log("  island pointer events seen:", await C.ev("return JSON.stringify(window.__pe||{})"));
    console.log("  pointer in the header @600:", JSON.stringify({ merged: t2.merged, bandH: t2.bandH, slot: t2.slot, tail: t2.tail, hdr: t2.hdr, pill: t2.pill, railW: t2.railW, railMax: t2.railMax, railFit: t2.railFit, hovIsl: t2.hovIsl }));
    chk(t2.merged === false, "the band separates from the island on hover", "merged=" + t2.merged);
    chk(t2.bandH >= 40, "the standing band is tall again", t2.bandH + "px");
    chk(t2.slot >= 1 && t2.tail === 0, "the items came back with it", `slot=${t2.slot} tail=${t2.tail} [${t2.slotNames}]`);
    chk(t2.pill && t2.pill.y >= 55 && t2.pill.y <= 70, "the pill paints at the standing row, not the folded one",
      t2.pill && "pill top=" + t2.pill.y);

    /* --- pointer onto the glass itself: the pill springs long ---
       The owner's ruling is "the island be short, but becomes long the way it is when hover", and the
       clip is keyed to `.nav__island:hover`, so the target has to be the pill — the header centre can
       land in the band. Read the pill rect AFTER it stopped moving: it slid 45px when the band stood. */
    const pp = await C.at(".nav__island");
    await C.move(pp.x, pp.y); const s2b = await C.rest();
    const t2b = await C.probe();
    /* When the page says the pill is hovered and the rail is still clipped, the two readings come
       from different places: `matches()` uses the hover node, the cascade uses whatever was resolved.
       CDP answers who actually set the value — the matched-rule list is built by the same engine
       that paints, so a rule that appears here applies, and if the clip rule is absent the zero came
       from an animation or an inline style instead. */
    console.log("  who sets the rail width:", await C.why(".nav__menu", "max-width"));
    chk(s2b === true, "the spring finished before the read", "transitions still running: " + t2b.anims);
    console.log("  pointer on the pill @600:", JSON.stringify({ hovIsl: t2b.hovIsl, hovHdr: t2b.hovHdr, gx: t2b.gx, railW: t2b.railW, railMax: t2b.railMax, railOp: t2b.railOp, railFit: t2b.railFit, pill: t2b.pill, hdr: t2b.hdr }));
    chk(sprung(t2b), "the pill springs long on hover", t2b.railW + "px painted of " + t2b.railFit + " (cap " + t2b.railMax + ", opacity " + t2b.railOp + ", island:hover=" + t2b.hovIsl + ", " + t2b.sheetRows.length + " links)");
    chk(t2b.merged === false, "and the band stays separated while the pointer is on the glass", "merged=" + t2b.merged);
    /* Clause two: "when i hover on it let it show everything". The pointer entering the pill passes
       through the header first, which separates the band, so "everything" is the composite — the sprung
       rail here, the band's items in the arm above, and the controls back at the pill's right end. */
    chk(t2b.actW >= 60, "the controls are painted again under the pointer",
      `actions=${t2b.actW}px (${t2b.actOp}), pill=${t2b.pillW}px`);
    /* Same proof the Arabic arm uses, read while the pointer is still on the glass: the English pair
       reads scroll==client partly because LTR does not count overflow on that side, so the row boxes
       have to be checked directly. rowProof() deletes the closed panels for the second reading. */
    const rpd = await rowProof(C);
    console.log("  row proof under the spring:", JSON.stringify(rpd.shipped), "->", JSON.stringify(rpd.bare));
    chk(rpd.ok, "and the whole English row is painted, not just the half the pair can see",
      `row ${rpd.shipped.row}px in a ${rpd.shipped.box}px rail, ${rpd.bare.fit} with the closed panels deleted`);

    /* --- pointer off the header, still scrolled: folds again, nothing sticks open --- */
    await C.move(20, 870); const s3 = await C.rest();
    const t3 = await C.probe();
    chk(s3 === true, "re-merge settled before the read", "transitions running: " + t3.anims);
    chk(t3.merged === true && t3.tail >= 1, "it re-merges when the pointer leaves", `merged=${t3.merged} tail=${t3.tail}`);
    chk(t3.railW === 110, "and the rail goes back to the template's reserve", t3.railW + "px");

    /* --- keyboard: focus inside the nav must do what hover does --- */
    await C.ev("document.querySelector('.nav__logo').focus(); return 1"); await C.rest();
    const t4 = await C.probe();
    chk(t4.merged === false, "focus in the nav separates the band too", "merged=" + t4.merged);
    await C.ev("document.activeElement && document.activeElement.blur(); return 1"); await C.rest();

    /* --- the language switcher, in both of its homes ---
       The folded tail is a state you READ, not one you click: moving the cursor onto the nav is what
       separates the band, so the item is always back in the band before the pointer reaches it. The
       2026-12-22 ruling ("When scrolling let the island just have the logo") changed what a scrolling
       visitor sees while folded — the mark plus the template's 110px reserve — so the old "the chip paints inside the pill" gate
       now reads the fold: the chip's rect still reports 108px of layout the clip does not paint, the
       items stay in the pill's own tail list, and the painted-inside proof moves to the sprung pill
       below, reached the way a keyboard reaches it. focus, not the pointer: focusin sets apart, but the
       move refuses while the focused element sits in the list, so the band keeps its folded class and
       :focus-within springs the pill instead of separating anything. */
    await C.goto(600); const s5 = await C.rest();
    const t5 = await C.probe();
    chk(t5.tail >= 1 && t5.tailW < 6, "while folded the switcher is gathered into the pill's tail and clipped away",
      `tail=${t5.tail} item(s), tailW=${t5.tailW}px, rail=${t5.railW}px, actions=${t5.actW}px`);
    chk(t5.slot === 0, "and there is no second copy left up in the band", "slot=" + t5.slot);
    console.log("  focus a folded chip:", await C.ev("var b=document.querySelector('#nav-tail .locale__btn'); if(!b) return 'no-chip'; b.focus(); return 'active=' + String(document.activeElement.className).slice(0,20);"));
    const s5f = await C.rest();
    const t5f = await C.probe();
    const inPill = t5f.locBtn && t5f.pill && t5f.locBtn.x >= t5f.pill.x && t5f.locBtn.x + t5f.locBtn.w <= t5f.pill.x + t5f.pill.w
      && t5f.locBtn.y >= t5f.pill.y && t5f.locBtn.y + t5f.locBtn.h <= t5f.pill.y + t5f.pill.h;
    chk(s5f === true && t5f.merged === true && t5f.tail >= 1 && inPill,
      "and once the keyboard springs the pill the chip paints inside it again",
      `settled=${s5f} merged=${t5f.merged} tail=${t5f.tail} chip=${JSON.stringify(t5f.locBtn)} pill=${JSON.stringify(t5f.pill)}`);
    await C.ev("document.activeElement.blur(); return 1"); await C.rest();
    {
      const hp2 = await C.at(".site-header");
      await C.move(hp2.x, hp2.y); await C.rest();
      const lb = await C.at("#locale .locale__btn");
      console.log("  chip home once the pointer is in:", lb, "slot:", (await C.probe()).slotNames);
      await C.click(lb.x, lb.y); await C.rest();
      const p = await C.probe();
      console.log("  locale after following it home @600:", JSON.stringify({ pos: p.locPos, panel: p.locPanel, opts: p.locOpts, open: p.locOpen, merged: p.merged, vw: p.vw, vh: p.vh }));
      chk(p.locOpen === true, "the switcher opens from wherever the pointer found it");
      chk(p.locOpts > 30, "the whole language list is in there", p.locOpts + " options");
      chk(p.locPos === "fixed", "it is fixed, so no ancestor clip can take it out", p.locPos);
      chk(p.locPanel && p.locPanel.h > 120, "the panel is not clipped by the band it hangs from", p.locPanel && p.locPanel.h + "px tall");
      chk(p.locPanel && p.locPanel.y >= 0 && p.locPanel.x >= 0 && p.locPanel.y + p.locPanel.h <= p.vh,
        "and it stays inside the viewport", p.locPanel && JSON.stringify(p.locPanel));
      /* js/translate.js:340 shuts the sheet on an outside POINTERDOWN. `.click()` dispatches a click,
         which that listener never sees — so a body.click() here would prove nothing about the dismiss
         affordance a visitor actually uses. */
      await C.ev('document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true})); return 1'); await C.rest();
      const pc = await C.probe();
      chk(pc.locOpen === false, "and it shuts on an outside pointerdown", "open=" + pc.locOpen);
    }

    /* --- language panel from the band (unscrolled, its markup home) --- */
    await C.goto(0); const s6 = await C.rest();
    const t6 = await C.probe();
    chk(t6.slot >= 1 && t6.tail === 0, "back at the top the items are home in the band", `slot=${t6.slot} tail=${t6.tail}`);
    if (t6.locBtn && t6.locBtn.h > 0) {
      const lb2 = await C.at("#locale .locale__btn");
      await C.click(lb2.x, lb2.y); await C.rest();
      const p2 = await C.probe();
      console.log("  locale from band @0:", JSON.stringify({ pos: p2.locPos, panel: p2.locPanel, opts: p2.locOpts }));
      chk(p2.locOpen === true, "the switcher opens from the band too");
      chk(p2.locPanel && p2.locPanel.h > 120, "the band's overflow:hidden does not clip it", p2.locPanel && p2.locPanel.h + "px");
      await C.ev('document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true})); return 1'); await C.rest();
    } else chk(false, "found the language button in the band", "no rect");

    /* --- the mega panel still opens off the Services item. Two waits matter here that a bare sleep
           cannot cover: nav.js runs a 90ms open timer and a 260ms close timer, and the rail is only
           0px wide until the pill is hovered — so the pointer has to visit the pill first, and the
           Services rect has to be read AFTER it has sprung open, not from an earlier probe. --- */
    await C.goto(0); await C.rest();
    const pill = await C.at(".nav__island");
    await C.move(pill.x, pill.y); await sleep(250); await C.rest();
    const t7 = await C.probe();
    console.log("  rail sprung from the pill hover:", JSON.stringify({ railW: t7.railW, railMax: t7.railMax, railFit: t7.railFit, pill: t7.pill, hdr: t7.hdr, hovIsl: t7.hovIsl, svcs: t7.svcs }));
    chk(sprung(t7), "hovering the pill alone springs the rail open", t7.railW + "px painted of " + t7.railFit + " (cap " + t7.railMax + ", island:hover=" + t7.hovIsl + ", " + t7.sheetRows.length + " links)");
    if (t7.svcs && t7.svcs.h > 0) {
      const sv = await C.at('.nav__menu a[href$="services.html"]');
      await C.move(sv.x, sv.y); await sleep(350); await C.rest();
      const m = await C.probe();
      console.log("  mega:", JSON.stringify({ hidden: m.megaHidden, hdr: m.hdr, railW: m.railW }));
      chk(m.megaHidden === "false", "the services mega panel opens on hover of the rail", "aria-hidden=" + m.megaHidden);
      chk(sprung(m), "and the rail stays open while the panel is out", m.railW + "px (fit " + m.railFit + ")");
      await C.move(20, 870); await sleep(700); await C.rest();
      const m2 = await C.probe();
      chk(m2.megaHidden === "true", "and closes when the pointer leaves", "aria-hidden=" + m2.megaHidden);
    } else chk(false, "found the Services item in the rail", JSON.stringify(t7.svcs));

    /* --- the mark wears nothing, and the crest that replaced it still turns ---
       The nav halo came off by the owner's ruling of 2026-12-22 ("remove the spinning ring"); the
       hero crest keeps its spin. Both are read here because the two share a word and only one of them
       is wanted, and a generated pseudo-element on .nav__logo IS the ring coming back. */
    const mark = await C.ev(`var m=document.querySelector('.nav__logo');
      var c=document.querySelector('.crest__ring');
      return JSON.stringify({before:getComputedStyle(m,'::before').content,after:getComputedStyle(m,'::after').content,
        crest:c?getComputedStyle(c).animationName:'no crest on this page'})`);
    console.log("  mark pseudos / crest:", mark);
    const mk = JSON.parse(mark);
    chk(mk.before === "none" && mk.after === "none", "the island's logo carries no pseudo-element ring",
      `content ${mk.before} / ${mk.after}`);
    chk(mk.crest === "bh-crest-spin", "and the hero seal he asked for is still turning", mk.crest);
    await C.move(20, 870); await sleep(300);
    await C.goto(0); await C.move(20, 870); await sleep(900);
    const m3 = await C.probe();
    chk(m3.merged === false && m3.slot >= 1, "back at the top of the page the band stands with its items",
      `scrollY=${m3.y} merged=${m3.merged} slot=${m3.slot} tail=${m3.tail}`);
  });
}

/* =============================================================== glass arm */
/* The pill's own content is the obstacle here, not the backdrop. Folded at 1440 the island box is
   447..993 and its children paint 465..983 — the mark, the clipped rail as a zero-width box at
   687, the tail 687..899, the actions 905..983 — so the widest child-free span inside the pill is the
   18px left gutter. Every crop that fits inside the pill therefore holds the pill's OWN type, and a
   backdrop-filter cannot touch its host element's content: sharpness over such a crop is dominated by
   glyph edges that are identical with the blur on or off. Sampled that way the gate read 1.04x on a
   glass that is provably painting (chroma 29.1 -> 46.5, R 94 -> 108 between arms) — the instrument was
   lying, not the CSS. So the arms below hide the CONTENTS and keep the ::before, which is the only way
   this layout can show the backdrop on its own, and the widest gap is reported as a fact rather than
   gated on.

   And `> *` has to be enough on its own. It was not, once: css/style.css used to pin
   `.site-header .brand-name{visibility:visible!important}`, which beat an inherited hide, so
   `html.is-island .nav__island{visibility:hidden}` — the obvious way to photograph "the page with no
   pill" — left "BrownHub Studio" painted in the crop. That arm read grad 8.47 / rgb 72,44,45 while a
   genuinely empty pill over the same rect read 0.69 / 49,21,23, which matched a control crop taken 44px
   BELOW the island where no arm can reach (0.61 / 48,20,22). The wordmark was the whole "structure".
   The owner then took the wordmark off the header (2026-12-22) and the !important rung went with it, so
   `>*` now reaches every child the pill paints — and tests/nav-boot-stability.test.mjs refuses a
   header that still wears the wordmark, because one painted inside the crop would fake the structure
   again. Every arm is read two independent ways (island erased vs pill painted-nothing) and the two
   must agree before any ratio is believed. */
const SHUT = "html.is-island .nav__island>*{visibility:hidden!important}";
const NOBE = "html.is-island .nav__island::before{content:none!important}";
const NOAF = "html.is-island .nav__island::after{content:none!important}";
/* ERASE is the page alone. CLEAR is the page plus a pill that paints nothing at all — if the two
   disagree, an arm is leaking and no ratio measured against them means anything. GLASS differs from
   CLEAR by the backdrop-filter and nothing else, which is the single question this arm exists to
   answer. SHIPS is what a visitor actually gets (specular edge + adaptive tint + blur + reflection),
   minus only the outer drop shadows, which live outside the crop anyway. */
const ERASE = SHUT + NOBE + NOAF;
const CLEAR = SHUT + "html.is-island .nav__island::before{background-image:none!important;background-color:transparent!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}" + NOAF;
const GLASS = SHUT + "html.is-island .nav__island::before{background-image:none!important;background-color:transparent!important;box-shadow:none!important}" + NOAF;
const SHIPS = SHUT + "html.is-island .nav__island::before{box-shadow:none!important}";
/* SHIPOFF is SHIPS with the backdrop-filter alone taken out. Same adaptive tint, same specular ramp,
   same pointer reflection, same hidden contents — one declaration apart. That makes a PIXEL DELIVERY
   difference between them the frost itself, which is the question a gradient ratio cannot ask here:
   the ::before's own top-stop ramp measures ~0.77 per pixel across the crop, more than the page beneath
   it (0.69), so blurring the backdrop or not, the shipped arm reads ~0.67 either way and the ratio
   reports 1.03x for a filter that demonstrably erases the page (0.69 -> 0.02 when the tint is off).
   VISIBLE/SHUTVISIBLE are the same pair with the type painted, because that is what a visitor sees: the
   glyphs are common to both arms, so whatever differs is the backdrop showing between them.

   Measured on the shipped build at the busiest surveyed row (2026-12-22): the identical-arm floor came
   back 0.00 over 13,468px, so headless Chrome here IS pixel-reproducible once videos and animations are
   frozen, and any nonzero delta is the CSS and nothing else. SHIPS vs SHIPOFF = 21.58 mean |Δ| per pixel
   across all three channels, max 27, hot 100% — every sampled pixel disagrees, chroma 44 vs 24.9 and the
   wash 20 vs 7. Read it for what it is: that figure is the composited WASH (the fixed tint landing on a
   smoothed, saturated backdrop rather than a sharp one), not a picture of "blurred" — the smoothing
   itself is the frost pair above, 0.69 -> 0.02. With the type painted the pair still disagrees on 82.9%
   of pixels at 17.73, which is the answer to "does any of this survive being seen behind nav labels". */
const NOBLUR = "html.is-island .nav__island::before{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}";
const SHIPOFF = SHIPS + NOBLUR;
const VISIBLE = "html.is-island .nav__island::before{box-shadow:none!important}";
const SHUTVISIBLE = VISIBLE + NOBLUR;
const GAPJS = "var isl=document.querySelector('.nav__island');if(!isl)return 'none';"
  + "var r=isl.getBoundingClientRect();"
  + "var rs=[].filter.call(isl.children,function(e){var c=getComputedStyle(e);return c.display!=='none'&&c.visibility!=='hidden';})"
  + ".map(function(e){var b=e.getBoundingClientRect();return [b.left,b.right];}).sort(function(a,b){return a[0]-b[0];});"
  + "var cur=r.left,best=0;"
  + "for(var i=0;i<rs.length;i++){if(rs[i][0]-cur>best)best=rs[i][0]-cur;cur=Math.max(cur,rs[i][1]);}"
  + "if(r.right-cur>best)best=r.right-cur;"
  + "return Math.round(best)+'px';";

async function glass() {
  console.log("\n===== GLASS — does the backdrop actually composite behind the pill? =====");
  await session("glass", { w: 1440, h: 900, dark: true, settle: 2000 }, async (C) => {
    console.log("  modal:", await C.dismiss());
    /* The 2026-12-22 rulings took the resting pill from the mark alone to the mark plus the
       template's 110px rail reserve — but the survey needs ONE unchanging state at every scroll
       depth, not merely a wide one, so the glass is still graded the way a visitor grades it: with
       the pointer PARKED on the glass, where :hover springs the rail and holds the pill at its
       sprung width. The pointer never moves again in this
       arm, so every crop below is read in the same state; a y where the engine reports the pill not
       hovered is a y whose glass is not the glass being judged, and is skipped rather than averaged in. */
    await C.goto(0); await C.rest();
    const pc0 = await C.at(".nav__island");
    await C.move(pc0.x, pc0.y); await C.rest();
    const p0 = await C.probe();
    chk(p0.hovIsl === true, "the pointer is parked on the glass before the survey", `island:hover=${p0.hovIsl} pill=${p0.pill && p0.pill.w}px`);
    /* Survey for the scroll position where the bare page inside the pill's box is busiest, measured
       with the ERASE arm: an instrument that cannot see structure cannot report that a blur smoothed
       it. The gap figure is read before any arm goes on, because SHUT makes the children compute
       visibility:hidden and the filter would then see an empty pill. */
    let best = null;
    for (const y of [220, 620, 1100, 1600, 2100, 2600, 3200, 3900, 4600, 5200]) {
      await C.goto(y); await sleep(1000);
      const p = await C.probe();
      if (!p.pill || p.pill.h < 30) continue;
      if (p.hovIsl !== true) continue;
      const gap = await C.ev(GAPJS);
      /* inside the rounded caps (radius 999 => the ends are semicircles of h/2) and clear of the inset
         hairline, so what is sampled is the glass field, not its edge treatment */
      const crop = [p.pill.x + Math.round(p.pill.h / 2) + 6, p.pill.y + 12,
                    p.pill.x + p.pill.w - Math.round(p.pill.h / 2) - 6, p.pill.y + p.pill.h - 12];
      if (crop[2] - crop[0] < 120 || crop[3] - crop[1] < 16) continue;
      await C.setArm(ERASE);
      const s = stats(await C.shot(), ...crop);
      await C.disarm();
      console.log(`  y=${String(y).padStart(4)} pill ${p.pill.w}x${p.pill.h}@${p.pill.x},${p.pill.y} hov=${p.hovIsl} bare ${gap} crop ${crop[2] - crop[0]}x${crop[3] - crop[1]} page grad=${s.grad} chroma=${s.chroma} rgb=${s.rgb}`);
      if (!best || s.grad > best.s.grad) best = { y, p, crop, s, gap };
    }
    if (!best) { chk(false, "found the pill over live artwork to sample", "no arm gave a usable crop"); return; }
    const { p, y, crop, s, gap } = best;
    chk(s.grad > 3, "the page inside that crop is dirty — structure exists to smooth", `page grad=${s.grad} at y=${y}`);
    console.log(`  chosen y=${y}: crop ${crop[2] - crop[0]}x${crop[3] - crop[1]} = ${s.px}px, widest child-free gap in the pill ${gap}`);

    /* Everything that moves would change the page between two shots and could be mistaken for the
       blur, so freeze the document first, then re-read the page at the end as a drift control. */
    const anims = await C.ev("document.querySelectorAll('video').forEach(function(v){v.pause()});"
      + "document.getAnimations().forEach(function(a){try{a.pause()}catch(e){}});return document.getAnimations().length");
    const runs = { page: [], clear: [], frost: [], ship: [], off: [] };
    const ARMS = [["page", ERASE], ["clear", CLEAR], ["frost", GLASS], ["ship", SHIPS], ["off", SHIPOFF]];
    for (let i = 0; i < 2; i++) {
      for (const [k, css] of ARMS) {
        await C.setArm(css);
        const img = await C.shot();
        runs[k].push(Object.assign(stats(img, ...crop), { img }));
      }
    }
    await C.setArm(ERASE);
    const drift = stats(await C.shot(), ...crop);
    /* and the same question with the type painted, because that is what a visitor sees: the glass on,
       the glass off, everything else identical. The glyphs are common to both arms, so whatever differs
       is the backdrop doing its work in the gaps between them. */
    await C.setArm(VISIBLE); const onImg = await C.shot(); const VP = stats(onImg, ...crop);
    await C.setArm(SHUTVISIBLE); const offImg = await C.shot(); const VPOFF = stats(offImg, ...crop);
    await C.disarm();
    const PG = runs.page[1], R = runs.clear[1], F = runs.frost[1], S = runs.ship[1], O = runs.off[1];
    console.log(`  froze ${anims} animations`);
    for (const [k, lbl] of [["page", "page    (pill erased)  "], ["clear", "clear   (pill paints none)"], ["frost", "frost   (blur only)    "],
      ["ship", "shipped (glass as built)"], ["off", "shipped, blur off      "]]) {
      console.log("  " + lbl + " :", JSON.stringify(runs[k].map((x) => ({ grad: x.grad, chroma: x.chroma, rgb: x.rgb }))), k === "page" ? "re-read " + drift.grad : "");
    }
    console.log("  glass with the type painted: blur on " + VP.grad + "/" + VP.rgb
      + " | blur off " + VPOFF.grad + "/" + VPOFF.rgb);

    /* Two calibrations run before any ratio is allowed to mean anything: the crop must not drift
       between the first page read and the last, and the two independent ways of erasing the pill —
       ungenerate the ::before, versus keep it and strip every paint it has — must land on the same
       sharpness. The second one is what caught the wordmark arm above. */
    const dd = Math.abs(drift.grad - PG.grad) / Math.max(PG.grad, 0.01);
    chk(dd < 0.15, "the crop held still between the first page read and the last", `drift=${(dd * 100).toFixed(1)}% (${PG.grad} -> ${drift.grad})`);
    const cl = Math.abs(R.grad - PG.grad) / Math.max(PG.grad, 0.01);
    chk(cl < 0.25, "a pill that paints nothing reads the same page as a pill that is not there",
      `erased=${PG.grad} painted-nothing=${R.grad} -> ${(cl * 100).toFixed(0)}% apart`);

    /* GLASS differs from CLEAR by the backdrop-filter and nothing else, so this ratio IS the filter. */
    const rf = R.grad / Math.max(F.grad, 0.01);
    chk(rf > 1.3, "backdrop-filter composites — the page is smoothed behind the pill",
      `grad paintless=${R.grad} blurred=${F.grad} -> ${rf.toFixed(2)}x (frost runs ${runs.frost.map((x) => x.grad)})`);

    /* The shipped glass cannot be judged by sharpness RATIO (see the constants block): its own specular
       ramp outruns the page underneath, so the blurred and unblurred builds both read ~0.67 and a ratio
       calls a working filter "no frost". Judged instead as the pixels the two arms disagree about —
       same sheet, same tint, `backdrop-filter` the only difference — against a noise floor taken from
       the SAME arm photographed twice, because headless Chrome is not pixel-reproducible and a small
       nonzero delta proves nothing until the instrument's own floor is measured. */
    const floor = mad(runs.ship[0].img, runs.ship[1].img, ...crop);
    const ds = mad(S.img, O.img, ...crop);
    console.log(`  mad(): identical arm twice = ${floor.mad} (max ${floor.max}, hot ${floor.hot}%) | ship vs blur-off = ${ds.mad} (max ${ds.max}, hot ${ds.hot}%)`);
    chk(floor.mad < 1.2, "the instrument repeats itself — two shots of one arm are the same picture",
      `identical-arm mean |Δ|=${floor.mad} over ${floor.px}px`);
    chk(ds.mad > Math.max(1.5, floor.mad * 3), "the frost changes what the shipped glass paints",
      `ship vs ship-blur-off over ${ds.px}px: mean |Δ|=${ds.mad} max=${ds.max} hot=${ds.hot}% (>12 levels) vs noise floor ${floor.mad} — grad ${S.grad} vs ${O.grad}`);
    const don = mad(onImg, offImg, ...crop);
    console.log(`  mad() with type painted: blur on vs off = ${don.mad} (max ${don.max}, hot ${don.hot}%)`);
    chk(don.mad > Math.max(0.5, floor.mad * 2), "and it still shows with the type painted on top",
      `shipped vs blur-off, content visible: mean |Δ|=${don.mad} max=${don.max} hot=${don.hot}% vs floor ${floor.mad}`);
    chk(S.chroma > 20, "the glass holds colour, not grey",
      `chroma page=${PG.chroma} shipped=${S.chroma} (saturate 180% over the adaptive tint)`);
    const wash = Math.abs(S.rgb[0] - PG.rgb[0]) + Math.abs(S.rgb[1] - PG.rgb[1]) + Math.abs(S.rgb[2] - PG.rgb[2]);
    chk(wash > 6, "the tint actually washes the page, not just the chroma", `rgb page=${PG.rgb} shipped=${S.rgb} -> ${wash}`);

    /* Measured, not assumed, about `.site-header{isolation:isolate}` (css/style.css:401), which makes
       the header a backdrop root and could in principle confine the ::before's backdrop to whatever the
       header itself paints: an isolation:auto re-run over this same crop came back identical (grad
       18.36 vs 18.31, chroma 29.1 -> 46.5 both ways), so the isolate is not starving the glass and the
       sheet keeps it. */

    if (SHOTS) {
      await C.setArm("html.is-island .nav__island::before{background-image:none!important}");
      const r = await C.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(SHOTS + "-glass.png", Buffer.from(r.data, "base64"));
      console.log("  wrote " + SHOTS + "-glass.png");
    }
    await C.disarm();
    const q = await C.probe();
    console.log("  live layers:", JSON.stringify({ pillBg: q.pillBg, beforeBf: q.beforeBf, beforeBg: q.beforeBg }));
    chk(/blur\(/.test(q.beforeBf), "the shipped ::before carries the blur at runtime", q.beforeBf);
    chk(/rgba?\(0, 0, 0, 0\)|transparent/.test(q.pillBg), "the pill box itself is transparent — the glass is the only paint", q.pillBg);
    chk(q.beforeBg.includes("linear-gradient"), "and the adaptive tint gradient is in place", q.beforeBg);
  });
}

/* =============================================================== phone arms */
async function phone(name, W, H) {
  console.log(`\n===== ${name} ${W}x${H} — band stands, sheet reaches =====`);
  await session(name, { w: W, h: H, mobile: true, dark: true, settle: 1900 }, async (C) => {
    console.log("  modal:", await C.dismiss());
    await C.rest();
    const t0 = await C.probe();
    console.log("  boot:", JSON.stringify({ navh: t0.navh, hdr: t0.hdr, bandH: t0.bandH, slot: t0.slot, tail: t0.tail, pillH: t0.pillH, pillY: t0.pill && t0.pill.y, toggle: t0.toggle, hover: t0.hover, fine: t0.fine, merged: t0.merged, kids: t0.islKids, sheetTop: t0.sheetBox && t0.sheetBox.y }));
    chk(t0.toggle === "flex", "the burger is the phone's way in", t0.toggle);
    chk(t0.slot >= 1 && t0.tail === 0, "utility items live in the band, not the sheet", `slot=${t0.slot} tail=${t0.tail} [${t0.slotNames}]`);
    chk(t0.hover === false, "the engine reports no hover, which is why the band must never fold", "hover=" + t0.hover);
    const nh = Number(String(t0.navh).replace("px", ""));
    chk(same(t0.hdr, nh), "header box equals boot --nav-h", `${t0.hdr} vs ${t0.navh}`);
    if (t0.errs.length) console.log("  page errors at boot: " + t0.errs.join(" ; "));

    await C.goto(700); await C.rest();
    const t1 = await C.probe();
    chk(t1.merged === false, "the band never folds on a phone (nothing can bring it back)", "merged=" + t1.merged);
    chk(t1.bandH >= 40 && t1.slot >= 1, "and it keeps its items while scrolled", `band=${t1.bandH}px slot=${t1.slot}`);
    chk(same(t1.hdr, Number(String(t1.navh).replace("px", ""))), "--nav-h still names the painted header", `${t1.hdr} vs ${t1.navh}`);

    /* the sheet: open it and walk every row */
    await C.goto(0); await C.rest();
    await C.ev("document.querySelector('.nav__toggle').click(); return 1"); await C.rest();
    const s = await C.probe();
    const navhPx = Number(String(s.navh).replace("px", ""));
    console.log("  sheet:", JSON.stringify({ box: s.sheetBox, scroll: s.sheetScroll, navh: s.navh, overlays: s.overlays, cookie: s.cookieH, lead: s.leadH, vh: s.vh }));
    console.log("  rows :", s.sheetRows.map((r) => `${r.t}@${r.y}+${r.h}${r.in ? "" : "!"}`).join(" "));
    chk(s.sheetBox && s.sheetBox.h > 60, "the sheet opened", s.sheetBox && s.sheetBox.h + "px");
    chk(s.sheetBox && same(s.sheetBox.y, navhPx), "the sheet's top edge IS --nav-h", `top=${s.sheetBox && s.sheetBox.y} navh=${navhPx}`);
    chk(s.sheetBox && s.pill && same(s.sheetBox.y, s.pill.y + s.pill.h + 10),
      "and it hangs 10px under a pill that painted exactly its min-height", s.pill && `${s.sheetBox && s.sheetBox.y} vs ${s.pill.y}+${s.pill.h}+10`);
    /* Eight links, not six: Home, Services, Website & Software Eng, Catalog, About, Luggage are the
       rail's own rows and Blog + Contact hang off About. The phone rung leaves that drop in the
       flow, so they are reachable rows here rather than a hover panel — which is the only reason a
       visitor with a thumb and no hover ever gets to the journal. A row marked "!" is one whose box
       falls outside the sheet: scrollable at best, unreachable at worst. */
    const rows = s.sheetRows;
    const bottom = Math.max(...rows.map((r) => r.b));
    const overlay = Math.max(parseFloat(s.cookieH) || 0, parseFloat(s.leadH) || 0);
    console.log(`  last row bottom=${bottom}  sheet box bottom=${s.sheetBox.y + s.sheetBox.h}  bottom overlay=${overlay} -> limit ${s.vh - overlay}`);
    chk(rows.length === 8, "every nav link, including the About drop, is a row in the sheet",
      `${rows.length}: ${rows.map((r) => r.t).join(",")}`);
    chk(rows.every((r) => r.h >= 40), "every row clears a 40px touch target", rows.map((r) => r.h).join("/"));
    /* A short screen cannot show all eight rows at once, and that is allowed: the cap bounds the
       sheet and overflow:auto carries the reach. What is NOT allowed is rows that fall outside a box
       that cannot scroll — that is the defect 9224ba5 was filed for. So the gate is inside-or-scroll,
       and the proof of the scroll is the measurement after it, not the presence of a CSS property. */
    const parts = String(s.sheetScroll).split("/").map(Number);
    const scrollable = parts[0] > parts[1];
    chk(rows.every((r) => r.in) || scrollable, "rows past the cap are reachable by scrolling, not cut off",
      scrollable ? `sheet scrolls ${parts[0]}>${parts[1]}` : `outside: ${rows.filter((r) => !r.in).map((r) => r.t).join(",")}`);
    chk(scrollable || bottom <= s.vh - overlay + 1, "with no scroll available the last row clears the bottom layers",
      `${bottom} vs limit ${s.vh - overlay}${scrollable ? " (scrolls instead)" : ""}`);
    const after = JSON.parse(await C.ev(`var m=document.getElementById('nav-menu'); m.scrollTop=m.scrollHeight;
      var li=m.querySelectorAll('.nav__link'); var last=li[li.length-1].getBoundingClientRect(); var box=m.getBoundingClientRect();
      return JSON.stringify({top:Math.round(m.scrollTop),sh:m.scrollHeight,ch:m.clientHeight,
        lastBottom:Math.round(last.bottom),lastTop:Math.round(last.top),boxBottom:Math.round(box.bottom)});`));
    console.log("  scrolled to its own end:", JSON.stringify(after));
    chk(after.lastBottom <= after.boxBottom + 1, "the last link comes into view inside the sheet", JSON.stringify(after));
    chk(after.lastBottom <= s.vh - overlay + 1, "and lands above the cookie/lead layers, not under them", `last=${after.lastBottom} limit=${s.vh - overlay}`);
    if (after.sh > after.ch) console.log(`  note: the sheet scrolls (${after.sh} > ${after.ch}) — overflow:auto is the reach, the cap is only what bounds it`);

    /* language list on a phone */
    await C.ev("var m=document.getElementById('nav-menu'); m.scrollTop=0; document.querySelector('.nav__toggle').click(); return 1");
    await C.goto(300); await C.rest();
    const g = await C.probe();
    if (g.locBtn && g.locBtn.h > 0) {
      const lb = await C.at("#locale .locale__btn");
      await C.click(lb.x, lb.y); await C.rest();
      const lp = await C.probe();
      console.log("  locale on phone:", JSON.stringify({ pos: lp.locPos, panel: lp.locPanel, opts: lp.locOpts, pillH: lp.pillH, vw: lp.vw, vh: lp.vh }));
      chk(lp.locOpen === true, "the switcher opens from the phone band");
      chk(lp.locPanel && lp.locPanel.w <= lp.vw, "the language sheet fits the viewport", lp.locPanel && `${lp.locPanel.w} of ${lp.vw}`);
      chk(lp.locPanel && lp.locPanel.y >= 0 && lp.locPanel.y + lp.locPanel.h <= lp.vh, "and closes above the bottom edge", lp.locPanel && `${lp.locPanel.y}+${lp.locPanel.h} of ${lp.vh}`);
      chk(lp.locOpts > 30, "every language is offered on a phone too", lp.locOpts + " options");
    } else chk(false, "found the language button on the phone band", "no rect");
    if (g.errs.length) console.log("  page errors: " + g.errs.join(" ; "));
  });
}

/* =============================================================== hover loop */
/* The owner's second ruling ("when hover let it separate from the island and be on it's own") is a
   feedback loop waiting to happen: separating grows the header, which moves the pill out from under
   a stationary cursor, which reads as a leave, which merges again, which moves the pill back under
   it. Nothing in a stylesheet or a unit test can see that — only a held pointer can. So park one on
   the folded pill and count how many times the header changes its mind. */
async function loop() {
  console.log("\n===== HOVER LOOP — does a held pointer settle, or oscillate? =====");
  await session("loop", { w: 1440, h: 900, dark: true, settle: 1900 }, async (C) => {
    await C.dismiss(); await C.rest();
    await C.goto(600); await C.rest(8000);
    const f = await C.probe();
    chk(f.merged === true, "the band is folded before the pointer arrives", `merged=${f.merged} hdr=${f.hdr}`);
    const p = await C.at(".nav__island");
    console.log(`  parking the pointer at ${p.x},${p.y} (pill ${JSON.stringify(f.pill)})`);
    await C.ev(`window.__lf={n:0,cls:[]}; window.__was=document.querySelector('.site-header').classList.contains('is-tail-merged');
      new MutationObserver(function(ms){ ms.forEach(function(m){
        var now=document.querySelector('.site-header').classList.contains('is-tail-merged');
        if(now===window.__was) return; window.__was=now;
        window.__lf.n++; window.__lf.cls.push(Math.round(performance.now())+(now?'=fold':'=stand')); }); })
        .observe(document.querySelector('.site-header'), {attributes:true, attributeFilter:['class']});
      window.__pe2=0; document.querySelector('.nav__island').addEventListener('pointerenter',
        function(){ window.__pe2++; }, true); return 1;`);
    await C.move(p.x, p.y);
    const trace = [];
    for (let i = 0; i < 20; i++) { await sleep(125); const q = await C.probe(); trace.push(`${q.merged ? "M" : "-"}${q.hdr}/${q.bandH}/${q.railW}`); }
    /* The enters during the unfold are legitimate: the pill slides 45px past a still cursor, so the
       hit test crosses its edge a few times while the transition runs. What must NOT happen is the
       count still climbing once the geometry has settled — that is the loop, and it is what the pill
       gate used to be. So read the counter, wait, and read it again. */
    const mid = Number(await C.ev("return window.__pe2"));
    await sleep(1200);
    const after = await C.ev(`var h=document.querySelector('.site-header');
      return JSON.stringify({flips:window.__lf.n, at:window.__lf.cls.slice(0,12), enters:window.__pe2,
        merged:h.classList.contains('is-tail-merged'), hdr:Math.round(h.getBoundingClientRect().height),
        band:Math.round(document.querySelector('.topnav').getBoundingClientRect().height),
        slot:document.getElementById('topnav-slot').children.length,
        tail:document.getElementById('nav-tail').children.length});`);
    console.log("  trace (merged/header/band/rail every 125ms):", trace.join(" "));
    console.log("  after 2.5s of a held pointer:", after, "— enters at that point:", mid);
    const a = JSON.parse(after);
    chk(a.flips <= 1, "a held pointer decides the fold ONCE", `${a.flips} class flips in 2.5s at ${a.at.join(",")}`);
    chk(a.enters === mid, "and the pill stops being re-entered once the geometry settles",
      `${mid} -> ${a.enters} pointerenter across 1.2s`);
    chk(new Set(trace.slice(8)).size === 1, "and the geometry holds still", "distinct states after settling: " + [...new Set(trace.slice(8))].join(" "));
    chk(a.band >= 40 ? a.slot >= 1 : a.band <= 1, "the item count agrees with the height at the end",
      `band=${a.band} slot=${a.slot} tail=${a.tail}`);
  });
}

/* =============================================================== fold CLS */
async function foldcls() {
  console.log("\n===== FOLD CLS — what the band's collapse costs on the way down =====");
  await session("foldcls", { w: 1440, h: 900, dark: true, settle: 2400 }, async (C) => {
    const boot = JSON.parse(await C.ev("return JSON.stringify(window.__i660s||[])"));
    /* The seed stores value*1e5 so a small shift survives the string round trip. A sum of THAT under
       the label "CLS" reads 45120 for what the browser scores as 0.45 — divide once, at the report. */
    const cls = (a) => a.reduce((n, s) => n + s.v, 0) / 1e5;
    console.log(`  boot CLS ${cls(boot).toFixed(5)} in ${boot.length} shifts`);
    for (const s of boot.slice(0, 5)) console.log(`     v=${(s.v / 1e5).toFixed(5)} t=${s.t}ms ${s.src}`);
    await C.ev("window.__i660s.length=0; return 1");
    console.log("  modal:", await C.dismiss());
    await sleep(600);
    /* Same six stops, twice: as shipped, then with the band pinned open so the header never changes
       height mid-scroll. Only the difference belongs to the fold — the page's own lazy art and the
       hero would shift either way, and a single walk cannot tell them apart. */
    const walk = async (label) => {
      await C.goto(0); await sleep(900);
      await C.ev("window.__i660s.length=0; return 1");
      for (const y of [200, 600, 1400, 2600, 3800, 5000]) {
        await C.goto(y); await sleep(1100);
        await C.move(30, 880); await sleep(700);
      }
      const shifts = JSON.parse(await C.ev("return JSON.stringify(window.__i660s||[])"));
      console.log(`  ${label}: CLS ${cls(shifts).toFixed(5)} in ${shifts.length} shifts`);
      for (const s of shifts.slice(0, 6)) console.log(`     v=${(s.v / 1e5).toFixed(5)} t=${s.t}ms  ${s.src}`);
      return cls(shifts);
    };
    const shipped = await walk("as shipped (band folds)");
    await C.setArm("html.is-island .topnav{max-height:45px!important}");
    const pinned = await walk("band pinned open (no height change)");
    await C.disarm();
    const share = shipped - pinned;
    console.log(`  fold's own share: ${share.toFixed(5)} of ${shipped.toFixed(5)}`);
    chk(share <= 0.10, "the fold does not carry a poor-layout-shift share on its own",
      `fold=${share.toFixed(4)} shipped=${shipped.toFixed(4)} pinned=${pinned.toFixed(4)}`);
    const p = await C.probe();
    console.log("  settled at:", JSON.stringify({ y: p.y, hdr: p.hdr, bandH: p.bandH, merged: p.merged, navh: p.navh }));
  });
}

/* =============================================================== RTL arm */
/* Arabic is one of the twelve full dictionaries, and `dir=rtl` on <html> re-lays the entire island:
   the lockup's order, the pill's own padding (css/style.css flips `padding:0 18px 0 10px` for
   [dir=rtl]), the ring's `inset-inline-start`, the rail's link row, and the language sheet that is
   placed with `inset-inline:0;margin-inline:auto`. Every one of those is a physical-vs-logical
   property question, and a logical property that Blink resolves the wrong way looks perfect in LTR and
   broken in Arabic. This arm is the desk machine read from the other end of the line.

   Until 2026-12-22 this arm also proved the mark's halo concentric from rendered pixels, because
   getComputedStyle on a pseudo gives the specified inset rather than the box it lands in beside a
   resized mark. The owner took that ring off ("remove the spinning ring"), so what is checked in its
   place is that nothing is generated there at all in Arabic — a rule that only shows up under
   `dir=rtl` is exactly the kind a plain LTR read misses. */
const RTLJS = `var R={},d=document,de=d.documentElement;
R.dir=de.dir||'-'; R.lang=de.lang||'-'; R.isl=de.classList.contains('is-island');
R.viewport=innerWidth+'x'+innerHeight;
var isl=d.querySelector('.nav__island'); if(!isl) return JSON.stringify({error:'no island'});
var isc=getComputedStyle(isl), ib=isl.getBoundingClientRect();
R.pill=Math.round(ib.x)+','+Math.round(ib.y)+' '+Math.round(ib.width)+'x'+Math.round(ib.height);
R.pad='L'+isc.paddingLeft+' R'+isc.paddingRight;
var vis=[].filter.call(isl.children,function(e){var c=getComputedStyle(e);return c.display!=='none'&&c.visibility!=='hidden'&&e.getBoundingClientRect().width>1;});
R.kids=vis.map(function(e){var r=e.getBoundingClientRect();return ((e.id||e.className||'').split(' ')[0])+':'+Math.round(r.x)+'-'+Math.round(r.right);});
/* two painted children whose boxes overlap is not RTL, it is a collision */
var hits=[]; for(var i=0;i<vis.length;i++)for(var j=i+1;j<vis.length;j++){
  var a=vis[i].getBoundingClientRect(),b=vis[j].getBoundingClientRect();
  var ox=Math.min(a.right,b.right)-Math.max(a.left,b.left);
  if(ox>2)hits.push(((vis[i].id||vis[i].className)+'|'+(vis[j].id||vis[j].className)).split(' ')[0]+' '+Math.round(ox)+'px');}
R.overlaps=hits;
var logo=d.querySelector('.nav__logo'), img=logo.querySelector('.logo-img'), mr=img.getBoundingClientRect();
R.mark=Math.round(mr.x)+','+Math.round(mr.y)+' '+Math.round(mr.width)+'x'+Math.round(mr.height);
R.ring=[getComputedStyle(logo,'::before').content,getComputedStyle(logo,'::after').content];
var links=[].slice.call(d.querySelectorAll('#nav-menu > li')).filter(function(a){return a.getBoundingClientRect().width>0;});
R.links=links.map(function(a){var r=a.getBoundingClientRect();return (a.textContent||'').trim().replace(/\\s+/g,' ').slice(0,12)+'@'+Math.round(r.x);});
R.link_order='';
for(var k=1;k<links.length;k++){var p=links[k-1].getBoundingClientRect().left,c2=links[k].getBoundingClientRect().left;
  R.link_order+= c2<p?'d':(c2>p?'a':'=');}
R.railFit=(function(){var m=d.querySelector('.nav__menu');return m?m.scrollWidth+'/'+m.clientWidth+'/'+m.offsetWidth:'-';})();
/* RTL flips which side of an overflow:hidden box counts as scrollable overflow: a positioned child
   hanging off the inline-end edge grows scrollWidth in Arabic and is invisible to it in English. So
   scrollWidth==clientWidth is NOT the no-clipping test here - the row's own boxes being inside the
   rail is. Both are printed: li proves nothing of the row is cut, hanging names whatever does stick
   out, so the pair scrollWidth/clientWidth is explained rather than feared. */
R.li=(function(){var m=d.querySelector('.nav__menu');if(!m)return [];var g=m.getBoundingClientRect();
  return [].map.call(m.querySelectorAll(':scope > li'),function(li){var r=li.getBoundingClientRect();
    return (li.textContent||'').trim().replace(/\s+/g,' ').slice(0,8)+' '+Math.round(r.left)+'-'+Math.round(r.right)
      +(r.left>=g.left-1&&r.right<=g.right+1?'':'CUT');});})();
R.hanging=(function(){var m=d.querySelector('.nav__menu');if(!m)return [];var g=m.getBoundingClientRect(),out=[];
  [].forEach.call(m.querySelectorAll('*'),function(e){var c=getComputedStyle(e);
    /* visibility:hidden is KEPT on purpose: a closed panel is still laid out, still contributes its
       own scrollable overflow to the rail, and is the only reason scrollWidth can exceed clientWidth
       when every row box fits. Skipping it (the first version) printed an empty list over the exact
       elements that were inflating the number. */
    if(c.display==='none')return;var b=e.getBoundingClientRect();
    if(b.width<1||b.height<1)return;
    var ol=g.left-b.left,or2=b.right-g.right;
    if(ol>2||or2>2)out.push(((e.id||e.className||e.tagName)+'').split(' ')[0]+' L'+Math.round(ol)+'/R'+Math.round(or2)
      +(c.visibility==='hidden'?'(closed)':''));});
  return out.slice(0,8);})();
/* The clip question, answered with the engine's own numbers rather than arithmetic from rects: what
   width did the pill think it was allowed, what is it positioned against, and which flex item paid
   for the difference. If the rail is the only shrinkable child, a rail box under its scrollWidth
   means the PILL was capped, not that the row is too long for the screen. */
R.caps=(function(){var m=d.querySelector('.nav__menu'),i=d.querySelector('.nav__island');if(!m||!i)return '-';
  var mc=getComputedStyle(m),ic=getComputedStyle(i),ib=i.getBoundingClientRect(),mb=m.getBoundingClientRect();
  var cb=i.offsetParent,pb=cb?cb.getBoundingClientRect():null;
  var kids=[].map.call(m.children,function(c){var r=c.getBoundingClientRect();
    return ((c.id||c.className||'')+'').split(' ')[0]+':'+Math.round(r.width);});
  var sum=kids.reduce(function(n,c){return n+ +c.split(':')[1];},0);
  return JSON.stringify({pill:Math.round(ib.width),pillMax:ic.maxWidth,pillLeft:ic.left,pillRight:ic.right,
    pillPos:ic.position,pillXf:ic.transform,pillPad:ic.paddingLeft+'/'+ic.paddingRight,
    cb:cb?((cb.tagName+'.'+(cb.className||'')).split(' ')[0]+' w'+Math.round(pb.width)+' '+getComputedStyle(cb).position):'none',
    rail:{box:Math.round(mb.width),scr:m.scrollWidth,cli:m.clientWidth,shrink:mc.flexShrink,grow:mc.flexGrow,
      basis:mc.flexBasis,minw:mc.minWidth,width:mc.width,maxw:mc.maxWidth},
    kids:kids,kidsum:sum,gap:mc.columnGap,pad:mc.paddingLeft+'/'+mc.paddingRight,
    logo:(function(){var l=d.querySelector('.nav__logo').getBoundingClientRect(),a=d.querySelector('.nav__actions').getBoundingClientRect();
      return 'logo'+Math.round(l.width)+'@'+Math.round(l.left)+'-'+Math.round(l.right)+' act'+Math.round(a.width)+'@'+Math.round(a.left)+'-'+Math.round(a.right);})()});})();
R.rowInPill=(function(){var m=d.querySelector('.nav__menu'),g=isl.getBoundingClientRect();if(!m)return 'no-rail';
  var r=m.getBoundingClientRect();return Math.round(r.left)+'-'+Math.round(r.right)+' of '+Math.round(g.left)+'-'+Math.round(g.right);})();
return JSON.stringify(R);`;

async function rtl() {
  console.log("\n===== RTL — the island read from the Arabic end =====");
  await session("rtl", { w: 1440, h: 900, dark: true, settle: 2200, url: PAGE.split("?")[0] + "?lang=ar" }, async (C) => {
    console.log("  page:", ORIGIN + (PAGE.split("?")[0] + "?lang=ar"));
    await C.move(20, 870); await C.rest();
    await C.dismiss();
    let r = JSON.parse(await C.ev(RTLJS));
    console.log("  rest:", JSON.stringify(r));
    chk(r.dir === "rtl", "the document really is right-to-left", `dir=${r.dir} lang=${r.lang}`);
    chk(r.isl === true, "the island layer is on for Arabic too", "cls is-island=" + r.isl);
    chk(/^L10px R18px$/.test(r.pad), "the pill's padding follows the direction", r.pad);

    /* the mark has to be the inline-first thing, which in rtl means the RIGHTMOST box, and no two
       painted children may share ground — an overlap here is a collision, not a direction */
    console.log("  children:", r.kids.join("  "), "| overlaps:", JSON.stringify(r.overlaps));
    chk(r.overlaps.length === 0, "no two painted children of the pill collide", JSON.stringify(r.kids));

    /* --- the mark generates nothing around itself, in Arabic too.
       Until 2026-12-22 this section placed the halo and proved it from pixels: (a) from the physical
       `left`/`right` that `inset-inline-start` resolved to (measured right:-7px with left:178.1px,
       centring a 46px ring on a mark at 837..869), then (b) by deleting both pseudos and grouping the
       pixels that moved by angle — an argmax walk cannot find the ring, because the mark's own art
       reads lum ~251 at r<=13 while the halo glows 40-90, and a conic sweep head sits at one angle by
       design. The owner ruled the ring off ("remove the spinning ring"), so what is worth keeping is
       the failure that gate existed for: a decoration written against a PHYSICAL inset is invisible to
       an LTR read and strands in RTL. Hence the same absence is asserted here, in Arabic, from the
       engine's own resolved `content`. --- */
    const [mx, my] = r.mark.split(" ")[0].split(",").map(Number);
    const [mw2, mh2] = r.mark.split(" ")[1].split("x").map(Number);
    console.log(`  mark ${mx},${my} ${mw2}x${mh2} | logo pseudo content ${JSON.stringify(r.ring)}`);
    chk(r.ring.every((c) => c === "none"), "the logo generates no ring pseudo-element in Arabic either",
      `content ${JSON.stringify(r.ring)}: "none" on both means nothing is painted off the mark`);
    chk(mw2 >= 26 && mh2 >= 26, "and the mark itself still paints at its rung's size", r.mark);

    /* --- the spring, in rtl. Two pointer moves, exactly as the desk arm does them: landing in the
           header separates the band, which MOVES the pill down 45px, so the first coordinate is stale
           by the time the glass is there. Aim once to separate, re-read, aim again onto the glass. --- */
    await C.goto(600); await C.rest();
    const p = await C.probe();
    console.log("  folded @600:", JSON.stringify({ merged: p.merged, bandH: p.bandH, slot: p.slot, tail: p.tail, tailNames: p.tailNames, pill: p.pill }));
    chk(p.merged === true, "the band folds into the island in Arabic too", `merged=${p.merged} slot=${p.slot} tail=${p.tail}`);
    await C.move(p.pill.x + p.pill.w / 2, p.pill.y + p.pill.h / 2); await C.rest();
    const q = await C.probe();
    await C.move(q.pill.x + q.pill.w / 2, q.pill.y + q.pill.h / 2); await C.rest();
    const h = await C.probe();
    r = JSON.parse(await C.ev(RTLJS));
    console.log("  sprung:", JSON.stringify({ hovIsl: h.hovIsl, pill: h.pill, railW: h.railW, railMax: h.railMax, railFit: h.railFit, row: r.rowInPill, links: r.links, order: r.link_order }));
    console.log("  caps:", r.caps);
    console.log("  row boxes:", JSON.stringify(r.li), "| hanging:", JSON.stringify(r.hanging));
    chk(h.hovIsl === true, "the pointer is genuinely on the glass", "island:hover=" + h.hovIsl);
    /* The clip test is rowProof(), not the shipped scroll/client pair: in RTL a closed panel's
       overflow counts and inflates scrollWidth while nothing of the row is actually cut. See the
       helper's note above for the measured 641/523 -> 523/523. */
    const rp = await rowProof(C);
    console.log(`  rail fit: shipped ${rp.shipped.fit} of row ${rp.shipped.row}px in a ${rp.shipped.box}px rail `
      + `| closed panels deleted ${rp.bare.fit} | cut ${JSON.stringify(rp.shipped.cut)} | hanging ${JSON.stringify(r.hanging)}`);
    chk(h.railW >= 400 && rp.ok, "the rail opens its whole row without clipping",
      `${h.railW}px painted of ${h.railFit} (cap ${h.railMax}); ${rp.bare.fit} once the closed panels are deleted`);
    chk(/^d+$/.test(r.link_order) && r.links.length >= 5, "and the row reads right-to-left",
      `order ${r.link_order} [${r.links.join(" ")}]`);

    /* --- the language sheet: inset-inline:0 + margin-inline:auto must land centred, not jammed --- */
    const lb = await C.at("#locale .locale__btn");
    await C.click(lb.x, lb.y); await C.rest();
    const lp = await C.probe();
    if (lp.locOpen && lp.locPanel) {
      const gapL = lp.locPanel.x, gapR = lp.vw - (lp.locPanel.x + lp.locPanel.w);
      console.log("  sheet:", JSON.stringify({ pos: lp.locPos, panel: lp.locPanel, opts: lp.locOpts, vw: lp.vw, vh: lp.vh }),
        "inline margins", Math.round(gapL) + "/" + Math.round(gapR));
      chk(lp.locOpts > 30, "the whole Arabic list is in there", lp.locOpts + " options");
      chk(lp.locPos === "fixed", "it is still fixed, so no ancestor clip can take it out", lp.locPos);
      chk(Math.abs(gapL - gapR) <= 2, "the sheet centres itself by the inline axis, not by `left`",
        `${Math.round(gapL)}px / ${Math.round(gapR)}px`);
      chk(lp.locPanel.x >= 0 && lp.locPanel.x + lp.locPanel.w <= lp.vw
        && lp.locPanel.y >= 0 && lp.locPanel.y + lp.locPanel.h <= lp.vh,
        "and it stays inside the viewport", JSON.stringify(lp.locPanel));
    } else chk(false, "opened the language sheet in Arabic", `open=${lp.locOpen} panel=${JSON.stringify(lp.locPanel)}`);
  });
}

/* ========================================================= reduced-motion arm */
/* Two rules ride prefers-reduced-motion: the island layer strips every transition on the pill, and the
   crest block stops the hero seal (`.hero__crest,.crest__ring,.crest__well{animation:none}`). Two ways
   that layer quietly fails: it removes the MOTION but leaves the machine broken (the rail never springs,
   the band never folds), or it calms the pill by removing the glass too. Both are checked as behaviour
   under the emulated feature, not as the rule text. */
const RMJS = `var R={},d=document,isl=d.querySelector('.nav__island');
var m=d.querySelector('.nav__logo');
R.ring=[getComputedStyle(m,'::before').content,getComputedStyle(m,'::after').content];
R.no_ring=R.ring.every(function(c){return c==='none';});
var cr=d.querySelector('.crest__ring'),cw=d.querySelector('.crest__well');
R.crest=[cr?getComputedStyle(cr).animationName:'missing',cw?getComputedStyle(cw).animationName:'missing'];
R.crest_still=R.crest.every(function(n){return n==='none';});
R.runs=document.getAnimations().filter(function(a){return a.effect&&a.effect.target&&/nav__|logo/.test((a.effect.target.className||'')+'');}).length;
R.tr=['.nav__island','.nav__menu','.topnav','.nav__drop'].map(function(s){var e=d.querySelector(s);if(!e)return s+':-';
  var c=getComputedStyle(e);return s.replace('.','')+':'+c.transitionProperty+'/'+c.transitionDuration;});
R.refl=getComputedStyle(isl,'::after').opacity;
R.glass=getComputedStyle(isl,'::before').backdropFilter||getComputedStyle(isl,'::before').webkitBackdropFilter;
R.pillBg=getComputedStyle(isl).backgroundColor;
return JSON.stringify(R);`;

async function reduce() {
  console.log("\n===== REDUCED MOTION — calm the movement, keep the machine =====");
  await session("reduce", { w: 1440, h: 900, dark: true, reduce: true, settle: 2000 }, async (C) => {
    console.log("  media:", await C.ev("return ['reduce','dark'].map(function(f){return f;}).join('/')")
      + " | matchMedia reduce=" + await C.ev("return matchMedia('(prefers-reduced-motion: reduce)').matches")
      + " dark=" + await C.ev("return matchMedia('(prefers-color-scheme: dark)').matches"));
    await C.move(20, 870); await C.rest();
    await C.dismiss();
    const r = JSON.parse(await C.ev(RMJS));
    console.log("  layers:", JSON.stringify(r));
    chk(r.no_ring === true, "the mark wears no ring — and reduce is not what hides it",
      `logo pseudo content ${JSON.stringify(r.ring)}`);
    chk(r.crest_still === true, "the hero seal stands still under reduce", `crest animation-name ${JSON.stringify(r.crest)}`);
    chk(r.tr.every((s) => /:none\/|0s/.test(s)), "every island transition is off", r.tr.join(" | "));
    chk(r.glass && r.glass !== "none", "and the frost itself is untouched — reduce is not a licence to flatten the glass", r.glass);

    /* the machine has to still work with nothing easing it */
    const t0 = await C.probe();
    chk(t0.bandH >= 40 && t0.slot >= 1, "the band still stands at the top", `${t0.bandH}px slot=${t0.slot}`);
    await C.goto(600); await C.rest();
    const p = await C.probe();
    console.log("  folded @600:", JSON.stringify({ merged: p.merged, bandH: p.bandH, slot: p.slot, tail: p.tail, hdr: p.hdr }));
    chk(p.merged === true && p.slot === 0 && p.tail >= 1, "the fold still merges the items into the pill",
      `merged=${p.merged} slot=${p.slot} tail=${p.tail}`);
    /* Two moves, the same reason the desk and Arabic arms need them: entering the header separates the
       band, which drops the pill 45px, so the folded pill's centre is band by the time the cursor
       arrives. Under reduce nothing eases, so a single aim reads a clipped rail and looks like the
       machine broke (measured 2026-12-22: railW 0, cap 0px, merged=false — the band HAD separated,
       which is the proof the pointer was in the header and not on the glass). */
    await C.move(p.pill.x + p.pill.w / 2, p.pill.y + p.pill.h / 2); await C.rest();
    const q = await C.probe();
    await C.move(q.pill.x + q.pill.w / 2, q.pill.y + q.pill.h / 2);
    const h = await C.probe();
    console.log("  sprung:", JSON.stringify({ hovIsl: h.hovIsl, railW: h.railW, railMax: h.railMax, railFit: h.railFit, merged: h.merged, pill: h.pill }));
    const rpr = await rowProof(C);
    chk(h.hovIsl === true && h.railW >= 400 && rpr.ok, "the rail still springs its whole row on hover, instantly",
      `${h.railW}px painted of ${h.railFit} (cap ${h.railMax}, island:hover=${h.hovIsl}); row ${rpr.shipped.row}px, `
      + `${rpr.bare.fit} with the closed panels deleted`);
    chk(h.railOp === "1", "and the links are opaque, not left mid-fade", "opacity " + h.railOp);
    const running = await C.ev("return document.getAnimations().filter(function(a){return typeof CSSTransition!=='undefined'&&a instanceof CSSTransition&&a.playState==='running';}).length");
    /* Printed before judged: under reduce the sheet silences .nav__island/.nav__menu/.topnav/.nav__drop,
       so a survivor is either a selector the reduce layer genuinely missed (a product gap worth fixing in
       css/style.css) or a transition on an element outside the island (nothing to do with this work).
       The element and the property tell them apart; a bare count does not. */
    console.log("  survivors:", await C.ev(`return JSON.stringify(document.getAnimations().filter(function(a){
      return typeof CSSTransition!=='undefined'&&a instanceof CSSTransition&&a.playState==='running';})
      .map(function(a){var e=a.effect.target,cs=getComputedStyle(e);
        return ((e.id?'#'+e.id:'')+(typeof e.className==='string'?'.'+e.className.trim().split(/\\s+/).join('.'):''))
          +' '+a.transitionProperty+' '+cs.transitionDuration+' t'+Math.round(a.currentTime||0)+'ms';}));`));
    chk(running === 0, "nothing is left interpolating under reduce", `${running} running transitions`);
    console.log("  reflection opacity:", r.refl, "(css/style.css:6908 rests it at .35)");
  });
}

/* ---------------------------------------------------------------- run */
let server;
if (!LIVE) {
  server = spawn("python3", [join(process.cwd(), "tools/serve-threaded.py"), String(PORT)], { stdio: "ignore" });
  await sleep(900);
}
for (const arm of ARMS) {
  if (arm === "desk") await desk();
  else if (arm === "glass") await glass();
  else if (arm === "phone390") await phone("phone390", 390, 844);
  else if (arm === "phone320") await phone("phone320", 320, 568);
  else if (arm === "loop") await loop();
  else if (arm === "foldcls") await foldcls();
  else if (arm === "rtl") await rtl();
  else if (arm === "reduce") await reduce();
}
if (server) server.kill();
console.log(`\n==== #660: ${pass} pass, ${fail} fail ====`);
process.exit(fail ? 1 : 0);
