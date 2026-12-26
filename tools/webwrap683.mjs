/*
 * A <picture> is inline by default. Wrap an <img> that a flex or grid parent was sizing and the
 * PARENT now sizes a box the img no longer fills — the picture changes codec and the layout
 * silently changes shape. Nothing in the test suite sees that, and the AVIF paints the same
 * pixels, so it does not show up as a broken image either.
 *
 * So this rig asks the geometry directly: for every still the rail wrapped, what box does the
 * painted <img> actually occupy, and what did the same file occupy on the un-railed build?
 * Two origins, one instrument, and a control arm that compares a tree against itself so a
 * "matched everything" result cannot be the probe being dead.
 *
 * WHAT IT CONCLUDED, and where it stops short: on engineering.html the CONTROL arm — the same
 * tree walked twice, nothing changed between passes — moved 8 of 24 boxes. So on the pinned pages
 * a ±1px gate measures settle noise, not the wrapper, and this rig must be read as
 * "the control says whether this page can be judged at all" rather than as a pass/fail on layout.
 * Layout inertness is proven statically instead, by tests/picture-wrapper.test.mjs: nothing
 * declares picture{display:contents}, and no rule reaches a bare `> img` without a
 * `> picture > img` twin. Use this rig for the one thing only it can see — whether a wrapped
 * still actually TAKES its AVIF (`av:` per row) at a sane box, and which pages are too unsettled
 * to measure.
 *
 *   node tools/webwrap683.mjs
 *   node tools/webwrap683.mjs --vw=1440 --vh=900 --touch=0
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const AFTER = ARG.after || "http://127.0.0.1:8160";
const BEFORE = ARG.before || "http://127.0.0.1:8161";
const VW = Number(ARG.vw || 390), VH = Number(ARG.vh || 844);
const TOUCH = ARG.touch === "1" || (ARG.touch === undefined && VW < 700);
const PAGES = (ARG.pages || "index.html,engineering.html,catalog.html,contact.html").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

/* Keyed by the file it paints (the JPEG name, so the same still matches on both trees) and by
   its order among copies of itself, because engineering.html paints scene-2 twice. */
/* Key: dir/name.jpg#n where n is the still's ordinal among copies of itself IN THE DOCUMENT, so
   engineering.html's two scene-2 tiles stay two rows instead of collapsing into whichever was
   sampled last. Assigned once per node and carried on the node, so it survives re-layout. */
const SAMPLE = `
var out={},cnt={},de=document.images;
for(var q=0;q<de.length;q++){var i=de[q];
  var s=(i.currentSrc||i.src||"").replace(location.origin,"").split("?")[0];
  var base=s.split("/").pop().replace(/\\.avif$/,".jpg"),dir=s.split("/").slice(-2,-1)[0]||"-";
  var key=dir+"/"+base;cnt[key]=(cnt[key]||0)+1;
  if(!i.__wk)i.__wk=key+"#"+cnt[key];}
for(var q2=0;q2<de.length;q2++){var im=de[q2];
  var r=im.getBoundingClientRect();
  if(r.bottom<6||r.top>innerHeight-6||r.width<2)continue;
  var cs=(im.currentSrc||"").replace(location.origin,"");
  out[im.__wk]={w:Math.round(r.width),h:Math.round(r.height),nat:im.naturalWidth,
    ok:!!(im.complete&&im.naturalWidth),par:(im.parentElement||{}).tagName,
    av:/\\.avif/.test(cs),host:(im.closest("[id]")||im.closest("section,.band,.section")||{}).id||"-",
    docTop:Math.round(r.top+scrollY)};}
return out;`;

/* Read a still's box only while it is on screen. Sampling everything after walking back to the top
   is not a measurement: engineering.html's tiles live in a pinned stage, and a slide that left the
   stage reports naturalWidth 0 and a stale rect — which is how this rig first blamed the <picture>
   wrapper for eleven stills it had simply stopped painting by the time it looked. */
async function walk(origin, page) {
  await send("Page.navigate", { url: origin + "/" + page });
  for (let i = 0; i < 160; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(150); }
  await sleep(2000);
  const seen = {};
  const maxY = await ev("return Math.round(document.documentElement.scrollHeight-innerHeight)");
  for (let y = 0; y <= maxY; y += Math.round(VH * 0.5)) {
    await ev("window.scrollTo({top:" + y + ",behavior:'instant'});return 1"); await sleep(240);
    for (const [k, v] of Object.entries(await ev(SAMPLE))) seen[k] = v;   /* the last pass wins */
  }
  for (const [k, v] of Object.entries(await ev(SAMPLE))) seen[k] = v;
  await sleep(1800);
  return { imgs: seen, docH: maxY + VH };
}

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhwk-"));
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
    console.log("wrapped-still geometry  " + VW + "x" + VH + (TOUCH ? " touch" : " pointer"));

    let bad = 0, cmp = 0, ctlBad = 0;
    for (const page of PAGES) {
      /* CONTROL FIRST: the same tree walked twice. If this arm reports movement the probe is
         reading something that settles late (a lazy still arriving, the bottom queue resizing a
         pinned stage), and every number below would be meaningless. Judged on SIZE only: document
         coordinates on these pages genuinely do shift as media loads, so docTop is reported and
         attributed to its band rather than gated. */
      const c1 = await walk(AFTER, page), c2 = await walk(AFTER, page);
      let cdiff = 0;
      for (const k of Object.keys(c1.imgs)) {
        const a = c1.imgs[k], b = c2.imgs[k];
        if (!b || a.w !== b.w || a.h !== b.h) cdiff++;
      }
      const before = await walk(BEFORE, page), after = await walk(AFTER, page);
      const lines = [];
      let rails = 0, drift = 0;
      for (const k of Object.keys(after.imgs)) {
        const a = after.imgs[k], b = before.imgs[k];
        if (!/^web\/|^concept\//.test(k)) continue;      // judge only what the rail touched
        if (!b) { lines.push("  NEW  " + k + " (no twin on the baseline tree)"); bad++; continue; }
        cmp++;
        const dw = Math.abs(a.w - b.w), dh = Math.abs(a.h - b.h);
        if (dw > 1 || dh > 1) { lines.push(`  RESHAPED  ${k}  ${b.w}x${b.h} -> ${a.w}x${a.h}`); bad++; continue; }
        if (!a.ok) { lines.push(`  STOPPED PAINTING  ${k} (was ${b.nat}w, now ${a.nat}w)`); bad++; continue; }
        if (a.par !== "PICTURE") { lines.push(`  UNWRAPPED  ${k} sits in a <${a.par}>`); bad++; continue; }
        if (!a.av) { lines.push(`  JPEG STILL PAINTED  ${k} — the <source> is being skipped`); bad++; continue; }
        rails++;
        const dt = Math.abs(a.docTop - b.docTop);
        if (dt > 2) { drift++; lines.push(`  moved ${dt}px  ${k} (band ${a.host})`); }
      }
      console.log("\n#### " + page + "   control size drift: " + cdiff + " of " + Object.keys(c1.imgs).length +
        "   |   " + rails + " stills take their AVIF at the same box" +
        (drift ? "   |   " + drift + " sit at a different document offset" : "") +
        "   |   document " + (after.docH - before.docH >= 0 ? "+" : "") + (after.docH - before.docH) + "px");
      if (cdiff > 3) { console.log("  !! CONTROL UNSTABLE: this page's boxes move between identical passes"); ctlBad++; }
      console.log(lines.length ? lines.join("\n") : "  all identical");
    }
    console.log("\n==== " + cmp + " wrapped stills compared, " + bad + " discrepancies, control arms " +
      (ctlBad ? "UNSTABLE on " + ctlBad + " pages" : "stable") + " ====");
    process.exitCode = bad || ctlBad ? 1 : 0;
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => {}, (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
