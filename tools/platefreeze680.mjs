/*
 * Is the one freeze left by tools/scrollfreeze677.mjs a real one?
 *
 * After the scrub fix the only dead-travel window left at 390x844 is index.html 17080..17780, owned
 * by #reviews. #reviews is a `data-hold` band, and a hold band deliberately parks its .hold-plate
 * (css/style.css:100lvh, position:absolute, z-index:-1) at the fold while its words travel past it.
 * A probe that measures "what fraction of nodes crossing the viewport moved" reads the plate as the
 * dominant node and reports the section as glued.
 *
 * So ask the question the reader asks: while the document advances through that window, does the
 * CONTENT move? Measure the two populations apart — plate (and its img) versus everything else — and
 * print each one's travel against the scroll step. The plate is EXPECTED to sit still; that is the
 * effect. If the words travel ~1:1 with the wheel, there is no freeze to fix and the instrument is
 * reporting a design decision.
 *
 * A control window of ordinary prose is walked in the same pass, because an instrument that reports
 * "still" for everything is not measuring anything.
 *
 *   node tools/platefreeze680.mjs --live
 *   node tools/platefreeze680.mjs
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
const STEP = Number(ARG.step || 90);
/* y ranges to walk: the surviving freeze, plus a prose control. */
const WINDOWS = (ARG.windows || "17000..17900:reviews-hold,24400..25200:journal-control")
  .split(",").map((w) => { const [r, n] = w.split(":"); const [a, b] = r.split("..").map(Number); return { from: a, to: b, name: n || r }; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

/* Every element painting inside the viewport, split into the hold plate and the reading matter.
   Leaf-ish nodes only (a text-bearing element), so a wrapper that happens not to move cannot stand
   in for the paragraph inside it that does. */
const PROBE = `
var plate=[],ink=[];
var els=[].slice.call(document.querySelectorAll("body *"));
for(var i=0;i<els.length;i++){
  var e=els[i];
  if(!e.isConnected) continue;
  var cs=getComputedStyle(e);
  if(cs.visibility==="hidden"||cs.display==="none"||Number(cs.opacity)<0.05) continue;
  var r=e.getBoundingClientRect();
  if(r.bottom<40||r.top>innerHeight-40||r.width<8||r.height<8) continue;
  /* the plate population: a hold band's own shade and the picture inside it */
  var isPlate=!!e.closest(".hold-plate");
  /* reading matter only: an element with its own text, not a container of containers */
  var txt=(e.textContent||"").trim();
  if(!isPlate&&(!txt||txt.length<3||e.children.length)) continue;
  var box={t:Math.round(r.top),d:Math.round(r.top+scrollY),w:Math.round(r.width),h:Math.round(r.height),
    tag:e.tagName.toLowerCase(),cls:String(e.className||"").split(" ")[0]};
  (isPlate?plate:ink).push(box);
}
/* The OTHER rig's population, measured the OTHER rig's way (expando identity, raw viewport delta),
   so the disagreement can be settled on the same page state instead of by argument. scrollfreeze677
   scores this window "0% travel" while ink says 1:1 — the answer has to be WHICH nodes it looked at. */
var SEL="h1,h2,h3,p,a.btn,.card,.shot,.pstory__slide,.pinband__run,.stat,.step,.feature";
var mix=[],stillNames=[];
if(!window.__sid){window.__sid=0;}
document.querySelectorAll(SEL).forEach(function(e){
  var r=e.getBoundingClientRect();
  if(r.bottom<8||r.top>innerHeight-8||r.width<2||r.height<2)return;
  if(r.right<4||r.left>innerWidth-4)return;
  if(!e.__sid)e.__sid=++window.__sid;
  var cs=getComputedStyle(e);
  var d=(e.__px===undefined)?null:(Math.abs(r.left-e.__px)+Math.abs(r.top-e.__py));
  e.__px=r.left;e.__py=r.top;
  var nm=e.tagName.toLowerCase()+"."+String(e.className||"").split(" ")[0]+
    (cs.position!=="static"?"#"+cs.position:"")+
    (((cs.transform&&cs.transform!=="none")||(cs.translate&&cs.translate!=="none"))?" XFORM":"");
  mix.push({t:Math.round(r.top),d:Math.round(r.top+scrollY),w:Math.round(r.width),h:Math.round(r.height),
    tag:e.tagName.toLowerCase(),cls:String(e.className||"").split(" ")[0]});
  if(d!==null&&d<4)stillNames.push(nm);
});
return {plate:plate,ink:ink,mix:mix,still:stillNames,scrollY:Math.round(scrollY)};`;

/* Identity is the node's offset in the DOCUMENT (top + scrollY), not its size and class. Keying on
   tag+class+size makes every card in a wall share one key, and a node then "matches" the identical
   sibling parked at the same viewport row: the delta is 0 however fast the page travels. That is
   how this probe first reported a plain prose band as glued — it failed its own control because the
   journal is a list of repeated items. A document offset is invariant under scrolling, which is
   precisely the property needed to say "same node, different viewport row". */
function keyOf(b) { return b.tag + "." + b.cls + "@" + b.w + "x" + b.h + "x" + b.d; }

function travel(prev, next) {
  const byKey = new Map();
  for (const a of prev) {
    const k = keyOf(a);
    if (!byKey.has(k)) byKey.set(k, a);
  }
  const out = [];
  for (const b of next) {
    const a = byKey.get(keyOf(b));
    /* A node that reflowed to a different document offset between samples is not the same layout
       position any more; a delta of roughly the step is the only thing this can mean. */
    if (a) out.push(Math.abs(a.t - b.t));
  }
  return out;
}

/* The hold plate is measured apart, and not by document identity: a hold band parks its shade at the
   fold by writing --hold-shift against the scroll (css/style.css .hold-plate), so its document offset
   runs away with scrollY and an identity keyed on it matches nothing. The question for the plate is
   the plain one — where does it sit on screen, and where in the document — so print both medians and
   read the pairing by hand. If plate tops stay put while ink tops walk, the section is doing its
   designed thing and "the words are glued" was never true of it. */
function plateView(plate) {
  if (!plate.length) return null;
  return { n: plate.length, t: med(plate.map((b) => b.t)), d: med(plate.map((b) => b.d)) };
}

/* The page scrolls smoothly (html{scroll-behavior:smooth}), so asking for a position and reading it
   back straight away samples the animation rather than the settled layout. Ask for the stop with
   behavior:'instant' and do not read until the document is actually sitting on it, then report the
   scrollY that was really reached — a window that never moved proves the rig was stuck, not the page. */
async function goto(y) {
  await ev("window.scrollTo({top:" + y + ",behavior:'instant'});return 1");
  for (let i = 0; i < 40; i++) {
    const now = Number(await ev("return Math.round(scrollY)"));
    if (Math.abs(now - y) <= 1) return now;
    await sleep(60);
  }
  return Number(await ev("return Math.round(scrollY)"));
}
const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : null);

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhpfe-"));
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
    await send("Page.navigate", { url: ORIGIN + "/index.html" });
    for (let i = 0; i < 200; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(140); }
    await sleep(3500);
    await ev(`var b=document.getElementById("home-promo");if(b&&!b.hidden){var x=document.querySelector(".promo__close")||document.querySelector("[data-promo-close]");if(x)x.click()}`);
    await sleep(700);
    console.log(ORIGIN + "  " + VW + "x" + VH + "  step " + STEP + "px");

    for (const w of WINDOWS) {
      console.log("\n#### " + w.name + "  y " + w.from + ".." + w.to);
      /* A window below the document floor cannot show motion: scrollY stops at the ceiling and every
         node keeps its viewport row, so the walk reports "glued" for content that is moving fine —
         including the control, which makes the whole run worthless. Refuse it by name. */
      const floor = Number(await ev("return document.documentElement.scrollHeight-innerHeight"));
      if (w.from >= floor - STEP) {
        console.log("  SKIPPED — window starts at y" + w.from + " but the document bottoms out at y" + floor);
        continue;
      }
      if (w.to > floor) { w.to = Math.floor(floor / STEP) * STEP; console.log("  trimmed to y" + w.to + " (document floor)"); }
      await goto(w.from); await sleep(500);
      let prev = await ev(PROBE);
      const inkR = [], drift = [];
      let inkStuck = 0, samples = 0, thin = 0;
      const trail = [], ptrail = [];
      const stillTally = new Map();
      const mixR = [];
      const pv0 = plateView(prev.plate);
      if (pv0) ptrail.push("y" + prev.scrollY + " t" + pv0.t + " d" + pv0.d + " n" + pv0.n);
      for (let y = w.from + STEP; y <= w.to; y += STEP) {
        const at = await goto(y);
        const next = await ev(PROBE);
        const it = travel(prev.ink, next.ink);
        const m = med(it);
        const pv = plateView(next.plate);
        const mt = travel(prev.mix, next.mix);
        if (mt.length) mixR.push(med(mt));
        for (const nm of (next.still || [])) stillTally.set(nm, (stillTally.get(nm) || 0) + 1);
        trail.push(at + "/" + (m === null ? "-" : m));
        if (pv) {
          ptrail.push("y" + next.scrollY + " t" + pv.t + " d" + pv.d + " n" + pv.n);
          if (pv0) drift.push(Math.abs(pv0.t - pv.t));
        }
        /* A sample that matched almost nothing says nothing. Counting it as "glued" is how an
           instrument manufactures a defect out of its own blindness. */
        if (it.length < 4) thin++;
        else if (m !== null) { inkR.push(m); if (m < STEP * 0.08) inkStuck++; samples++; }
        prev = next;
      }
      console.log("  per step  scrollY/ink-travel: " + trail.join(" "));
      console.log("  ink (reading matter)   median travel per step " + med(inkR) + "px of " + STEP +
        "px  |  steps glued: " + inkStuck + "/" + samples +
        (thin ? "  |  " + thin + " steps discarded for matching <4 nodes" : ""));
      console.log("  plate on screen        " + (ptrail.length ? ptrail.join("  ") : "no .hold-plate in view"));
      console.log("  plate (hold shade)     drift from its first viewport top: median " + med(drift) +
        "px  (staying at the fold while the words pass IS the effect)");
      /* who the other rig was looking at: same selector list, same raw-delta rule */
      const top = [...stillTally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
      console.log("  other-rig population   median travel " + med(mixR) + "px  |  still nodes by name: " +
        (top.length ? top.map(([n, c]) => n + " x" + c).join(", ") : "none ever still"));
      console.log("  verdict: " + (samples === 0
        ? "INCONCLUSIVE — no step matched enough reading matter to measure"
        : inkStuck === 0
        ? "NOT FROZEN — every step moved the words; the freeze reading was the parked plate alone"
        : "REAL — " + inkStuck + " of " + samples + " steps left the reading matter glued too"));
    }
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
