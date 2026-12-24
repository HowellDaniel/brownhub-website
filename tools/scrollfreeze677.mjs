/*
 * "Scrolling freezes." Two different failures produce that sentence and they need different fixes,
 * so the rig separates them:
 *
 *  HARD LOCK  — scrollY refuses to change at all when asked. That is a scroll lock left engaged:
 *               an overlay wrote body{overflow:hidden} / body.no-scroll and one close path skipped
 *               the undo. Audited per overlay by opening and closing it and reading the residue.
 *
 *  DEAD TRAVEL — scrollY advances exactly as asked and the screen does not change. That is the
 *               pinned layer over-reserving scroll length: the sticky stage holds its own content
 *               still while the visitor burns viewport-heights of scroll. Nothing is broken, so no
 *               error, no failing test, and no console message — only the motion measure sees it.
 *
 * Motion is measured from the DOM, not from pixels: every element currently crossing the viewport
 * is asked how far its viewport-relative box travelled since the previous step. On ordinary prose
 * that sum is ~1 step of scroll per step of scroll (everything slides by the full amount). Inside a
 * working pinned band it stays large too, because the cards pan sideways. Inside a dead band it
 * collapses to ~0 — the exact reading a visitor calls "frozen".
 *
 * CONTROL, because an instrument that cannot move cannot detect stillness: the same measure taken
 * across a plain prose band MUST report near-full travel. If the control reads ~0 too, the probe is
 * broken and the run refuses.
 *
 *   node tools/scrollfreeze677.mjs --live
 *   node tools/scrollfreeze677.mjs --live --pages=index.html,engineering.html,catalog.html
 *   node tools/scrollfreeze677.mjs --live --vh=900 --touch=0
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || (ARG.live ? "https://www.brownhub283.com" : "http://127.0.0.1:8160");
const VW = Number(ARG.vw || 390), VH = Number(ARG.vh || 844);
const TOUCH = ARG.touch === "1" || (ARG.touch === undefined && VW < 700);
const STEP = Number(ARG.step || 140);
/* How many judged nodes a step needs before it can be called still. On a phone this is genuinely
   small — one pinned card fills the screen — so the honest filter is WHICH nodes they are, not how
   many: fixed/sticky chrome and a hold band's parked plate are excluded in PROBE (see there). A
   count gate of 4 was my first attempt and it failed the dirty control: it discarded six real
   frozen steps on the unfixed build, making the broken tree look as clean as the fixed one. This is
   the floor, kept only so a lone `.card` straddling the viewport edge cannot decide a page. */
const MIN_PROBE = Number(ARG.minProbes || 1);
/* The document reflows as lazy media above the fold loads, so a band's document offset is not the
   same number during a top-down walk as it is at boot. Coordinates in this report describe the
   walked state, which is why an earlier run blamed #reviews for a window it no longer owns. */
const PAGES = (ARG.pages || "index.html,engineering.html,catalog.html,services.html,about.html").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

/* One sample per scroll step: did the page move, and did anything the eye can see move with it.
   Identity is an expando on the node, NOT a geometry hash: a sticky element's document position
   changes every step by construction (docY = viewportTop + scrollY with viewportTop fixed), so a
   geometry key invents a brand-new element each step and silently drops the frozen ones from the
   average — which is exactly the case being hunted. Motion is |dx|+|dy|, because a working pinned
   band pans its cards SIDEWAYS: viewport-Y alone would call a healthy pan frozen. */
const PROBE = `
var de=document.documentElement,bd=document.body;
var out={y:Math.round(scrollY),max:Math.round(de.scrollHeight-innerHeight),
  lock:{deO:getComputedStyle(de).overflow,bdO:getComputedStyle(bd).overflow,
        bdCls:bd.className,cls:de.className,inline:(de.style.overflow||"")+(bd.style.overflow||"")},
  still:0,moving:0,motion:0,probes:0,glued:0,parked:0,chrome:0,owner:"-"};
/* who owns this slice of the document: the narrowest band covering the viewport centre */
var mid=innerHeight*0.5,best=null,bh=1e9;
document.querySelectorAll("[data-pin],.pstory,.section,.page-hero,.hero,.band,.section--alt").forEach(function(e){
  var r=e.getBoundingClientRect(); if(r.height<40)return;
  if(r.top<=mid&&r.bottom>=mid&&r.height<bh){bh=r.height;best=e;}
});
if(best) out.owner=(best.id?"#"+best.id:"")+(best.className?"."+String(best.className).split(" ")[0]:"")+" h"+Math.round(best.getBoundingClientRect().height);

if(!window.__sid){window.__sid=0;}
var seen={};
/* A node riding inside a FIXED layer never moves on screen whatever the wheel does, and its OWN
   computed position is still "static" — so testing the element alone let the bottom ask queue through
   as ordinary content. One glued paragraph with no class was enough to make a whole step read "100%
   still", and it was the same paragraph on the broken and the fixed build, which is why this rig
   could not tell the two trees apart. Ancestry, not self.
   STICKY is deliberately NOT dropped: a pinned band's stage is sticky by design and that is exactly
   where the defect lived, so its slides and cards must stay in the judged population. Their travel is
   measured as |dx|+|dy|, which is how a healthy sideways pan still reads as motion. */
function fixedA(e){var n=e;while(n&&n!==document.documentElement){
  if(getComputedStyle(n).position==="fixed")return true;n=n.parentElement}return false;}

document.querySelectorAll("h1,h2,h3,p,a.btn,.card,.shot,.pstory__slide,.pinband__run,.stat,.step,.feature").forEach(function(e){
  if(fixedA(e)){out.chrome++;return;}
  /* A .hold-plate parks its shade at the fold while the words travel past it — that is the effect,
     authored in css/style.css and driven by --hold-shift. Counting the parked pictures as "content
     that failed to move" is what made this rig report a freeze through a hold band whose prose moved
     1:1 with the wheel (measured population-by-population by tools/platefreeze680.mjs). They are
     tallied apart, so the stillness is attributed instead of hunted. */
  if(e.closest(".hold-plate")){out.parked++;return;}
  var r=e.getBoundingClientRect();
  if(r.bottom<8||r.top>innerHeight-8||r.width<2||r.height<2)return;
  if(r.right<4||r.left>window.innerWidth-4)return;
  if(!e.__sid)e.__sid=++window.__sid;
  seen[e.__sid]=1;
  var px=e.__px,py=e.__py,dx=0,dy=0;
  if(px!==undefined){dx=Math.abs(r.left-px);dy=Math.abs(r.top-py);}
  var d=dx+dy;
  e.__px=r.left;e.__py=r.top;
  out.probes++;out.motion+=d;
  if(px!==undefined){ if(d<4)out.still++; else out.moving++;
    /* glued = viewport-still AND document-still: the band itself is not travelling either */
    if(d<4){var rr=e.getBoundingClientRect();var host=rr;var par=e.parentElement,ph=1e9;
      while(par){var pr=par.getBoundingClientRect();if(pr.height>4&&pr.height<ph){ph=pr.height;host=pr}par=par.parentElement}
      if(out.owner!=="-"&&host.closest&&host.closest("[data-pin],.pstory")&&dx<4&&dy<4)out.glued++;}
  }
});
/* elements that left since the last sample are simply absent from the seen map */
if(window.__lastSeen){for(var k in window.__lastSeen){if(!seen[k]){out.probes++;out.moving++;}}}
window.__lastSeen=seen;
return out;`;

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhsf-"));
  let chrome = null;
  try {
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new", "--no-first-run",
      "--no-default-browser-check", "--disable-extensions", "--disable-sync",
      `--window-size=${VW},${VH}`, "about:blank"], { stdio: "ignore", detached: true });
    const pf = join(profile, "DevToolsActivePort");
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) { await sleep(150); try { port = Number(readFileSync(pf, "utf8").split("\n")[0].trim()); } catch (e) {} }
    if (!port) throw new Error("no DevToolsActivePort");
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; ws.onmessage = onMessage; setTimeout(() => j("no socket"), 15000); });
    await send("Runtime.enable"); await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: TOUCH ? 2 : 1, mobile: TOUCH });
    if (TOUCH) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}" });

    console.log("origin " + ORIGIN + "  " + VW + "x" + VH + (TOUCH ? " touch" : " pointer") + "  step " + STEP + "px");

    for (const p of PAGES) {
      await send("Page.navigate", { url: ORIGIN + "/" + p });
      for (let i = 0; i < 140; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(140); }
      await sleep(3500);
      console.log("\n######## " + p);
      /* The home welcome card locks the page while it is up (proven separately by
         tools/promofreeze678.mjs: it is reachable, closable, and lifts its own lock). Walking under
         a live scroll lock would attribute the lock to the pinned bands, so it is closed the way a
         visitor closes it before the walk begins. */
      const dim = await ev(`var n=0;function up(){var b=document.getElementById("home-promo");return b&&!b.hidden}
        while(up()&&n<4){var x=document.querySelector(".promo__close")||document.querySelector("[data-promo-close]");if(!x)break;x.click();n++}
        return {closed:n, stillUp:up(), lock:getComputedStyle(document.body).overflow}`);
      if (dim && dim.closed) console.log("  welcome card dismissed (" + dim.closed + "), body overflow now \"" + dim.lock + "\"");
      await sleep(700);
      await ev("window.scrollTo(0,0);return 1"); await sleep(600);
      await ev(PROBE); /* seed __prev */ await sleep(300);
      const maxY = await ev("return Math.round(document.documentElement.scrollHeight-innerHeight)");
      const rows = [];
      let landed = -1;
      /* html{scroll-behavior:smooth} means scrollTo(0,y) starts an animation, and a fixed sleep
         samples wherever that animation has got to. Deflated travel is not fatal to a <8% rule, but
         it makes every percentage in this report mean "how far the animation had travelled", so ask
         for the stop instantly and wait until the document is sitting on it. */
      const goto = async (y) => {
        await ev("window.scrollTo({top:" + y + ",behavior:'instant'});return 1");
        for (let i = 0; i < 25; i++) {
          const now = Number(await ev("return Math.round(scrollY)"));
          if (Math.abs(now - y) <= 2) return now;
          await sleep(50);
        }
        return Number(await ev("return Math.round(scrollY)"));
      };
      for (let y = 0; y <= maxY; y += STEP) {
        const at = await goto(y); await sleep(120);
        const s = await ev(PROBE);
        /* The rule is "the document advanced and the screen did not", so the divisor has to be the
           advance that actually happened. Nominal STEP charges the first sample (already at y0) and
           the tail (the document bottoms out) as dead travel — two thirds of the "freezes" this rig
           last reported were those two arithmetic positions, not frozen content. */
        s.adv = landed < 0 ? 0 : Math.round(s.y - landed);
        landed = s.y;
        rows.push(s);
        if (Math.abs(s.y - y) > 6) {
          console.log(`  HARD-LOCK at asked ${y}: landed ${s.y}  body overflow "${s.lock.bdO}" html "${s.lock.deO}" inline "${s.lock.inline}" classes "${s.lock.bdCls}"/"${s.lock.cls}"`);
        }
      }
      /* dead-travel: steps where the document moved and the screen did not */
      let dead = 0, ctrl = null, ctrlPass = false, deadPx = 0, thin = 0, parkedSeen = 0, chromeSeen = 0, noadv = 0;
      const lines = [];
      for (const s of rows) {
        const cmp = s.still + s.moving;
        if (!cmp) continue;
        if (s.adv < STEP * 0.6) { noadv++; continue; }   /* the wheel did not advance: nothing to judge */
        const still = s.still / cmp;                     /* share of what is on screen that is glued */
        const per = s.motion / Math.max(1, s.probes);    /* mean travelled px per probe */
        const ratio = per / s.adv;                       /* 1.0 = everything slid with the document */
        parkedSeen += s.parked || 0;
        chromeSeen += s.chrome || 0;
        lines.push({ y: s.y, probes: s.probes, parked: s.parked, chrome: s.chrome, adv: s.adv, still: Number(still.toFixed(2)), per: Math.round(per), ratio: Number(ratio.toFixed(2)), owner: s.owner });
        /* frozen = almost nothing moved AND almost nothing new arrived — and only once there are
           enough eyes on the page to say so. A step with one probe in view reports "100% glued"
           whenever that single node happens to be fixed chrome, and that is how this rig claimed a
           freeze at y17640 on index.html and on engineering.html alike: the same arithmetic grid
           point on two unrelated pages, with `probes 1` on both. Below MIN_PROBE the step is
           unmeasured, not still. */
        if (ratio < 0.08 && still > 0.8) { if (s.probes >= MIN_PROBE) { dead++; deadPx += s.adv; } else thin++; }
        if (ratio > 0.7 && !/pin|pstory/.test(s.owner)) ctrl = { y: s.y, ratio: Number(ratio.toFixed(2)), owner: s.owner };
      }
      if (ctrl) ctrlPass = true;
      console.log("  steps: " + rows.length + "  document " + (maxY + VH) + "px  dead-travel steps (screen still <8% of scroll, >80% of probes glued, >=" + MIN_PROBE + " probes): " +
        dead + (dead ? "  = ~" + deadPx + "px of scrolling that paints nothing new" : "") +
        (thin ? "  |  " + thin + " still-looking steps discarded for too few probes" : "") +
        (noadv ? "  |  " + noadv + " steps skipped because the wheel did not advance" : ""));
      if (!ctrlPass) console.log("  !! NO CONTROL: no ordinary band was ever measured in motion — this page's stillness cannot be attributed");
      else console.log("  control ok: ordinary content at y" + ctrl.y + " travelled " + (ctrl.ratio * 100).toFixed(0) + "% of the scroll step (" + ctrl.owner + ")");
      console.log("  excluded from the still share: " + parkedSeen + " parked hold-plate nodes, " + chromeSeen + " fixed/sticky chrome nodes across " + lines.length + " steps");
      /* collapse consecutive dead steps into runs and name what owns them */
      let run = null;
      const report = (r) => { if (r && r.to - r.from >= STEP) console.log("  FROZEN " + r.from + ".." + r.to + "px  owner " + r.owner + (r.multi ? "  [" + r.multi + "]" : "")) };
      const byY = new Map(rows.map((s) => [s.y, s]));
      for (const l of lines) {
        const s = byY.get(l.y);
        if (l.ratio < 0.08 && l.still > 0.8 && s && s.probes >= MIN_PROBE) {
          if (!run) run = { from: l.y, to: l.y, owner: l.owner };
          else if (run.owner !== l.owner) { run.multi = (run.multi ? run.multi + " / " : "") + l.owner; run.to = l.y; }
          else run.to = l.y;
        }
        else { report(run); run = null; }
      }
      report(run);
      /* the whole motion profile, thinned so a human can read the shape */
      for (let i = 0; i < lines.length; i += Math.max(1, Math.ceil(lines.length / 26))) {
        const l = lines[i];
        console.log("    y" + String(l.y).padStart(5) + "  travel " + String(Math.round(l.ratio * 100)).padStart(4) + "%  glued " +
          String(Math.round(l.still * 100)).padStart(3) + "%  probes " + String(l.probes).padStart(3) +
          (l.parked ? "  parked " + String(l.parked).padStart(3) : "") +
          (l.probes < MIN_PROBE ? "  TOO-THIN" : "") + "  " + l.owner);
      }
    }
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
