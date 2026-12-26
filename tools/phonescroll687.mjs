/*
 * "The scrolling effects are broken on mobile." Every rig before this one answered that by
 * calling window.scrollTo, and a scrollTo is not a thumb:
 *
 *   - a thumb DRAGS: the engine owns the offset, the gesture can be cancelled by the compositor,
 *     and a listener that calls preventDefault on touchstart kills the page silently — a
 *     programmatic scroll never learns that;
 *   - a thumb FLINGS: momentum keeps the document moving for ~500ms after the finger lifts, and
 *     that is exactly the window in which a scroll-driven writer runs behind the paint;
 *   - a thumb is a TOUCH, so the media query that decides the whole mobile pinned regime
 *     ((hover:none), pointer:coarse) is finally true, and the sideways shelf the site builds for
 *     a phone is expected to answer a HORIZONTAL SWIPE that no wheel ever sends.
 *
 * So this rig dispatches real Input.dispatchTouchEvent sequences and samples the frame loop from
 * inside the page. Four questions per page, in the visitor's own words:
 *
 *   DEAD      a drag that moves the document not at all           → "the page won't scroll"
 *   FROZEN    scrollY advanced but the screen did not             → "it freezes while I scroll"
 *   JANK      frames the main thread could not service (>64ms)     → "it stutters"
 *   SWIPE     a horizontal flick over the paged shelf             → "the carousel doesn't work"
 *
 * FROZEN needs a control or it is unverifiable: the same travel measure is taken across a plain
 * prose band, which MUST read near-full travel. If the prose control also reads still, the probe
 * is dead and the page's verdict is withheld rather than reported as clean.
 *
 *   node tools/phonescroll687.mjs --live
 *   node tools/phonescroll687.mjs --live --pages=index.html,catalog.html
 *   node tools/phonescroll687.mjs            (local tree on :8160)
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || (ARG.live ? "https://www.brownhub283.com" : "http://127.0.0.1:8160");
const VW = Number(ARG.vw || 390), VH = Number(ARG.vh || 844);
const DRAGS = Number(ARG.drags || 14);
/* A flick: 11 moves of 52px at a 16ms cadence ends at ~3200px/s, which is a real thumb and
   long enough that momentum outlives the gesture by a few hundred ms. */
const STEPS = Number(ARG.steps || 11), DY = Number(ARG.dy || 52), GAP = Number(ARG.gap || 16);
const PAGES = (ARG.pages || "index.html,catalog.html,engineering.html,contact.html").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const ACK = Number(ARG.ack || 180000);
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, ACK); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text) + "  [[injected: " + body.slice(0, 90).replace(/\s+/g, " ") + "...]]"); return r.result.value; };

/* Installed once per navigation. The recorder runs its own rAF loop and keeps one row per frame:
   where the document got to, how far the content actually travelled, what each pinned band's own
   driver thinks, and how long the frame took. Rows are read back after the gesture, so nothing is
   lost to a CDP round-trip in the middle of a fling.

   The probe list is BUILT, not walked per frame. Querying every element and reading its computed
   style inside rAF forces a style recalculation and a layout on the very frames being timed, so
   the instrument reports stalls it created itself — the first version of this file did exactly
   that, and measured ~90ms frames on a page that scrolls at 60. Sixty nodes are collected when a
   gesture starts and re-collected every 40 frames, which is a frame's work four times a second
   instead of every frame. */
const RECORDER = `
window.__rec = { rows: [], on: 0, tasks: [], list: [], built: 0, bands: [], bandbuilt: 0 };
try { new PerformanceObserver(function(l){
  l.getEntries().forEach(function(e){ window.__rec.tasks.push(Math.round(e.duration)); });
}).observe({ entryTypes: ["longtask"] }); } catch (e) {}
/* The node that actually travels. A pinband hands pixels to the strip, so any card inside it
   rides along. pstory is the inverse — css/style.css:2902 translates each step by
   (var(--at) - var(--pstep)) * 100%, and js/pstory.js:33 is what stamps --at on the slides — so
   a first-child read of the container's child measures a node that never moves. */
var headOf = function (strip) {
  if (!strip) return null;
  return strip.querySelector('[style*="--at"]') || strip.querySelector(":scope > :not([hidden])");
};
var build = function () {
  var out = [], de = document.body.querySelectorAll("section *, main *");
  for (var q = 0; q < de.length && out.length < 60; q++) {
    var el = de[q];
    if (!(el instanceof HTMLElement)) continue;
    var cs = getComputedStyle(el);
    if (cs.position === "fixed" || cs.position === "sticky") continue;
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    var r = el.getBoundingClientRect();
    if (r.height < 30 || r.width < 30) continue;
    if (r.bottom < 0 || r.top > innerHeight) continue;
    el.__t = r.top; out.push(el);
  }
  window.__rec.list = out; window.__rec.built = performance.now();
  /* The band nodes are collected on the same clock, not every frame: resolving data-pin, the
     :scope card and getComputedStyle(run) per frame is what starved the input queue past its ack
     budget on the home page, and none of it changes between two frames of one flick. */
  window.__rec.bands = [].slice.call(document.querySelectorAll(".pinband, .pstory")).map(function (b) {
    var blk = b.querySelector(b.dataset && b.dataset.pin), strip = blk;
    if (blk && b.dataset && b.dataset.pinCards) strip = blk.querySelector(b.dataset.pinCards) || blk;
    /* A pstory band carries no data-pin — its slides are the track, and js/pstory.js stamps --at
       on each .pstory__slide while translating them against --pstep on the band. */
    if (!strip) strip = b.querySelector(".pstory__slides") || b.querySelector(".pinband__strip");
    return { el: b, strip: strip, head: headOf(strip),
      run: b.querySelector(".pinband__run, .pstory__run"), pin: b.querySelector(".pinband__pin, .pstory__pin"),
      id: b.id || b.className.split(" ")[0],
      paged: b.classList.contains("pinband--paged") || !!document.documentElement.classList.contains("js-pstory"),
      pages: (function (r) { return r ? (getComputedStyle(r).getPropertyValue("--pin-pages").trim() || "-") : "-"; })(b.querySelector(".pinband__run, .pstory__run")) };
  });
  window.__rec.bandbuilt = performance.now();
};
var probe = function () {
  var y = scrollY, prev = window.__rec.rows[window.__rec.rows.length - 1];
  if (!window.__rec.list.length || performance.now() - window.__rec.built > 700) build();
  var sum = 0, n = 0;
  for (var q = 0; q < window.__rec.list.length; q++) {
    var el = window.__rec.list[q];
    var r = el.getBoundingClientRect();
    if (r.top > innerHeight - 40 || r.bottom < 40) continue;
    /* A node the last frame already carried has a live __t; a node that just entered the
       viewport is measured from now, so the first frame it is seen gets a 0 and is skipped. */
    if (prev && typeof el.__t === "number") { sum += Math.abs(r.top - el.__t); n++; }
    el.__t = r.top;
  }
  if (!window.__rec.bands.length || performance.now() - window.__rec.bandbuilt > 700) build();
  var bands = [];
  /* The pan does not live on the band and it is not a custom property: Band.prototype.pull hands
     pixels to place(), which writes an inline translate on the STRIP — the node resolved from
     data-pin / data-pin-cards, not a class. Reading --pstep off the band measured a property only
     js/pstory.js owns, so every pinband shelf looked dead while it was travelling; and
     --pin-pages is written on the RUN, which a read on the band cannot see (custom properties
     inherit down, never up). pstory is the inverse: it leaves the run standing and moves each
     step, css/style.css:2902, so the first card is sampled too. */
  for (var bq = 0; bq < window.__rec.bands.length; bq++) {
    var B = window.__rec.bands[bq], b = B.el, run = B.run, pin = B.pin, strip = B.strip;
    var top = Math.round(b.getBoundingClientRect().top + y);
    bands.push({
      id: B.id,
      paged: B.paged,
      armed: !!(run && !run.hidden),
      step: (run && run.style.getPropertyValue("--pstep")) || b.style.getPropertyValue("--pstep") || "-",
      pages: B.pages,
      shift: strip ? (strip.style.translate || "-") : "-",
      left: strip ? Math.round(strip.getBoundingClientRect().left) : null,
      headL: B.head ? Math.round(B.head.getBoundingClientRect().left) : null,
      pan: run ? Math.round(run.getBoundingClientRect().left) : null,
      runH: run ? run.offsetHeight : null,
      pinH: pin ? pin.offsetHeight : null,
      top: top,
      onStage: pin ? (y >= top - 60 && y <= top + (run ? run.offsetHeight : 0)) : false
    });
  }
  var now = performance.now();
  window.__rec.rows.push({ at: Math.round(now), gap: Math.round(prev ? now - prev.at : 0), dy: Math.round(y - (prev ? prev.y : y)),
    t: Math.round(prev ? now - prev.at : 0), y: Math.round(y),
    travel: n ? Math.round(100 * sum / n / Math.max(1, y - (prev ? prev.y : y))) : null, probes: n, bands: bands,
    doc: Math.round(document.documentElement.scrollHeight) });
  if (window.__rec.on) requestAnimationFrame(probe);
};
window.__start = function () { window.__rec.rows = []; window.__rec.list = []; build(); window.__rec.on = 1; requestAnimationFrame(probe); };
window.__stop = function () { window.__rec.on = 0; return window.__rec.rows; };
return 1;`;

let SLOW = { peak: 0, type: "" };
async function flick(x0, y0, dx, dy) {
  const pt = (x, y) => [{ x, y, radiusX: 12, radiusY: 12, force: 1, id: 1 }];
  const ack = async (params) => {
    /* A dispatch that takes seconds to come back is a different diagnosis from one that never
       comes back: the first means the page is busy scrolling, the second means the renderer is
       gone. Record the slowest ack so a run can be read either way. */
    const t0 = Date.now();
    await send("Input.dispatchTouchEvent", params);
    const ms = Date.now() - t0;
    if (ms > SLOW.peak) SLOW = { peak: ms, type: params.type };
  };
  await ack({ type: "touchStart", touchPoints: pt(x0, y0) });
  await sleep(GAP);
  for (let k = 1; k <= STEPS; k++) {
    await ack({ type: "touchMove",
      touchPoints: pt(x0 + (dx * k) / STEPS, y0 + (dy * k) / STEPS) });
    await sleep(GAP);
  }
  await ack({ type: "touchEnd", touchPoints: [] });
}

/* A touch that begins on a node whose listeners can eat it is the only way to find out whether
   they do: the finger lands where a reader puts it, which for a shelf is ON THE PICTURE. */
async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bht-"));
  let chrome = null;
  let dead = 0, frozen = 0, swipes = 0, unswipable = 0, deadPan = 0;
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
    await send("Runtime.enable"); await send("Page.enable");   /* CDP has no Input.enable — dispatchTouchEvent needs no domain turned on, and asking for one fails the whole run. */
    await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}" });
    console.log("real-thumb scroll  " + VW + "x" + VH + " dpr2 touch  " + DRAGS + " flicks of ~" +
      (STEPS * DY) + "px  " + ORIGIN);

    for (const page of PAGES) {
      await send("Page.navigate", { url: ORIGIN + "/" + page });
      for (let i = 0; i < 200; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(150); }
      await sleep(3000);
      /* --promo=tap|close|keep. `tap` is what a visitor does; `close` takes the card out of the
         way so the rest of the page can be judged without it; `keep` (the default) leaves the
         page exactly as it arrives. Without this switch every index.html verdict below is a
         verdict about the modal, silently, and the pinned bands read "never armed" because a
         page that cannot scroll never approaches them. */
      if (ARG.promo === "close") await ev("var b=document.getElementById('home-promo'); if(b) b.hidden=true; return 1");
      if (ARG.promo === "tap" && ARG.firstrun !== "0") {
        await flick(VW / 2, VH - 120, 0, -DY * STEPS);        /* the flick that is failing */
        await sleep(900);
        console.log("  after ONE flick on the card: scrollY " + await ev("return Math.round(scrollY)") +
          ", card still open: " + await ev("var b=document.getElementById('home-promo');return b?!b.hidden:'no card'") +
          ", body lock: " + await ev("return getComputedStyle(document.body).overflow"));
      }
      await ev(RECORDER);
      const env = await ev(`return {doc:Math.round(document.documentElement.scrollHeight),
        css:matchMedia("(hover: none)").matches, coarse:matchMedia("(pointer: coarse)").matches,
        cls:[].slice.call(document.documentElement.classList).join(" "),
        bands:[].slice.call(document.querySelectorAll(".pinband,.pstory")).map(function(b){var run=b.querySelector(".pinband__run,.pstory__run");
          return (b.id||"-")+"{"+b.className+"} pages="+getComputedStyle(b).getPropertyValue("--pin-pages")+
            (run&&!run.hidden?" run-shown":" run-HIDDEN");}),
        reduce:matchMedia("(prefers-reduced-motion: reduce)").matches,
        bodyOvf:getComputedStyle(document.body).overflow,
        promo:(function(){var b=document.getElementById('home-promo');
          return b?(b.hidden?'card hidden':'CARD OPEN'):'no card';})()}`);
      console.log("\n######## " + page + "   " + env.doc + "   (hover:none " + (env.css ? "yes" : "NO") +
        ", coarse " + (env.coarse ? "yes" : "NO") + ", reduced-motion " + (env.reduce ? "ON" : "off") + ")");
      console.log("  html classes: " + env.cls + "  |  body overflow: " + env.bodyOvf + "  |  " + env.promo);
      console.log("  pinned bands: " + (env.bands.length ? env.bands.join("   ") : "none on this page"));

      SLOW = { peak: 0, type: "" };
      let rows = [], stalls = [], noMove = 0, frozenSteps = 0, ctrlTravel = [];
      for (let d = 0; d < DRAGS; d++) {
        const before = await ev("return Math.round(scrollY)");
        await ev("window.__start();return 1");
        await flick(VW / 2, VH - 120, 0, -DY * STEPS);
        await sleep(700);
        rows = rows.concat(await ev("return window.__stop()"));
        const after = await ev("return Math.round(scrollY)");
        if (after - before < 8) {
          noMove++;
          /* Prove it is the page refusing and not the instrument: an anchor jump to the same
             distance must still work while a drag is being ignored. */
          await ev("scrollTo(0," + (before + 400) + ");return 1");
          await sleep(300);
          const viaScript = await ev("return Math.round(scrollY)");
          const under = await ev(`var n=document.elementFromPoint(${VW / 2},${VH - 120});var out=[];
            for(var w=n;w&&w!==document.documentElement;w=w.parentElement){var cs=getComputedStyle(w);
              if(cs.touchAction!=="auto"||cs.position==="fixed") out.push(w.tagName.toLowerCase()+
                (w.id?"#"+w.id:"")+(w.className&&typeof w.className==="string"?"."+w.className.trim().split(/\s+/).slice(0,2).join("."):"")+
                "[touch-action:"+cs.touchAction+";position:"+cs.position+"]");}
            return (n?n.tagName.toLowerCase()+(n.id?"#"+n.id:"")+" at the finger":"nothing")+" | "+(out.length?out.join(" "):"no touch-action or fixed layer between it and <html>");`);
          stalls.push("drag #" + d + " at y" + before + " moved " + (after - before) + "px (scrollTo of 400 reaches " + viaScript + ")  <=  " + under);
        }
        if (await ev("return Math.round(scrollY)") >= Math.max(0, (await ev("return document.documentElement.scrollHeight")) - VH - 4)) break;
      }
      /* Attribute the stillness to a band rather than to a number. A pinned stage HOLDING the
         picture while the document travels is the design, not a fault — so the honest question
         inside an armed band is whether the track travels SIDEWAYS across the hold. The vertical
         measure is kept for prose only, where a screen that does not move IS the complaint. */
      const track = {};
      for (const r of rows) {
        if (r.gap > 64 && r.dy > 0) stalls.push("frame " + r.gap + "ms at y" + r.y);
        const advancing = r.dy >= 4;
        if (advancing && r.travel !== null && r.travel < 8 && r.probes >= 2 && !r.bands.length) frozenSteps++;
        if (advancing && r.travel !== null && r.probes >= 2 && !r.bands.some((b) => b.onStage)) ctrlTravel.push(r.travel);
        for (const b of r.bands) {
          if (!b.paged) continue;
          const t = (track[b.id] || (track[b.id] = { frames: 0, adv: 0, pans: [], heads: [], steps: [] }));
          t.frames++;
          if (r.dy >= 4) t.adv++;
          if (b.left !== null) t.pans.push(b.left);
          if (b.headL !== null) t.heads.push(b.headL);
          if (b.step !== "-") t.steps.push(parseFloat(b.step));
          if (b.pages && b.pages !== "-") t.pages = b.pages;
        }
      }
      for (const id of Object.keys(track)) {
        const t = track[id];
        const span = t.pans.length ? Math.max(...t.pans) - Math.min(...t.pans) : 0;
        const hspan = t.heads.length ? Math.max(...t.heads) - Math.min(...t.heads) : 0;
        const travel = Math.max(span, hspan);
        const kspan = t.steps.length ? Math.max(...t.steps) - Math.min(...t.steps) : 0;
        console.log("  shelf " + id + ": " + t.frames + " frames on a paged stage (" + t.adv +
          " while scrolling), pages=" + (t.pages || "-") + ", track travelled " + span +
          "px, its first card " + hspan + "px, --pstep swept " + kspan.toFixed(3) +
          (travel < 40 ? "   <= NOTHING ON THIS BAND MOVES" : "   <= pans with the scroll"));
        if (travel < 40) deadPan++;
      }
      const adv = rows.filter((r) => r.dy >= 4).length;
      const ctrl = ctrlTravel.length ? Math.round(ctrlTravel.reduce((a, b) => a + b, 0) / ctrlTravel.length) : null;
      frozen += frozenSteps;
      console.log("  slowest input ack: " + SLOW.peak + "ms (" + SLOW.type + ", budget " + ACK + "ms)");
      console.log("  frames sampled " + rows.length + "  |  prose control travelled " + (ctrl === null ? "NOT SAMPLED" : ctrl + "%") +
        "  |  prose steps where the screen held: " + frozenSteps +
        "  |  drags that moved nothing: " + noMove + "\n  advancing frames " + adv + " of " + rows.length + "  |  a flick carries the page ~" + Math.round((await ev("return Math.round(scrollY)")) / DRAGS) + "px on average");
      if (ctrl === null || ctrl < 40) console.log("  !! CONTROL UNUSABLE: prose did not travel, so the frozen count above proves nothing");
      if (stalls.length) console.log("  stalls: " + stalls.slice(0, 12).join("  |  "));
      if (noMove) dead++;

      /* The swipe a phone reader actually tries: a horizontal flick across the middle of a paged
         shelf. Nothing in the site needs this to work, but everything in the visitor's thumb does,
         and a shelf that ignores it while showing a sideways rail is the second meaning of
         "the scrolling effect does not work on mobile". */
      const shelf = await ev(`var b=[].slice.call(document.querySelectorAll(".pinband--paged,.js-pstory .pstory")).filter(function(x){
        var r=x.querySelector(".pinband__run,.pstory__run"); return r && !r.hidden;})[0];
        if(!b) return null; var q=b.querySelector(".pinband__pin,.pstory__pin"); if(!q) return null;
        scrollTo(0, Math.round(b.getBoundingClientRect().top+scrollY)+40); return 1`);
      if (shelf) {
        await sleep(900);
        const s0 = await ev(`var b=document.querySelector(".pinband--paged,.js-pstory .pstory");var r=b.querySelector(".pinband__run,.pstory__run");
          return {step:b.style.getPropertyValue("--pstep")||"-", left:Math.round(r.getBoundingClientRect().left), page:b.className};`);
        await ev("window.__start();return 1");
        await flick(VW - 60, VH / 2, -(VW - 120), 0);
        await sleep(700);
        const s1 = await ev(`var b=document.querySelector(".pinband--paged,.js-pstory .pstory");var r=b.querySelector(".pinband__run,.pstory__run");
          return {step:b.style.getPropertyValue("--pstep")||"-", left:Math.round(r.getBoundingClientRect().left), y:Math.round(scrollY)};`);
        await ev("window.__stop();return 1");
        const k0 = parseFloat(s0.step), k1 = parseFloat(s1.step);
        const stepped = isFinite(k0) && isFinite(k1) && Math.abs(k1 - k0) > 0.02;
        const moved = Math.abs(s1.left - s0.left) > 4 || stepped;
        swipes++;
        if (!moved) unswipable++;
        console.log("  horizontal swipe over the shelf: pan " + s0.left + " -> " + s1.left +
          ", --pstep " + s0.step + " -> " + s1.step + " => " + (moved ? "ANSWERS" : "IGNORED (the shelf only moves on vertical scroll)") +
          "; the drag also moved the page to y" + s1.y);
      }
    }
    console.log("\n==== " + DRAGS + "-flick sweeps over " + PAGES.length + " pages ====");
    console.log("  pages with a drag that moved nothing: " + dead);
    console.log("  paged shelves that never panned sideways: " + deadPan);
    console.log("  paged shelves asked for a sideways swipe: " + swipes + ", ignored it: " + unswipable);
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
