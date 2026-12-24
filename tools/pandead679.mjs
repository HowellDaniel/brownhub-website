/*
 * Where exactly does a pinned band stop answering the wheel?
 *
 * A pinned stage is legitimate: it holds its panel still and spends the scroll budget moving the
 * cards sideways. That only reads as intent while the cards ARE moving. If the band reserves more
 * scroll length than the pan consumes, the visitor gets a stretch where the document advances and
 * the screen does not — which is the sentence "the scrolling freezes", with no error anywhere to
 * explain it.
 *
 * So the band's own document range is walked in fine steps and three numbers are kept per step:
 *   travel  — the run's horizontal pan (or the slide x, whichever the driver writes)
 *   progress— the driver's own --pstep / --at, so a stall is attributed to the writer, not guessed
 *   reveal  — how far the band's sticky stage has been pushed out of the viewport
 * Then the stall is expressed as a fraction of the band's length, at the FRONT (pan has not begun)
 * or the REAR (pan finished early and the tail is pure dead scroll).
 *
 * The rig prints the whole profile so a human can see the shape, and refuses to conclude anything
 * if the band never panned at all (that is a different defect: the driver did not arm).
 *
 *   node tools/pandead679.mjs --live
 *   node tools/pandead679.mjs --live --vw=1440 --vh=900 --pages=index.html,engineering.html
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
const DIV = Number(ARG.div || 10);
const PAGES = (ARG.pages || "index.html,engineering.html,catalog.html").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

/* read one band's state without touching scroll.
   The moving node differs per driver: pinband pulls its card strip (win > block) with an inline
   `translate`, pstory pans its .pstory__slide track with a CSS translate keyed to --pstep/--at,
   and both write their page geometry on a node other than the band. Measuring .pinband__run alone
   reads a stationary empty div and reports "no pan" on a band that is panning fine.
   Motion is taken RELATIVE TO THE TRACK'S OWN CONTAINER, so it stays a pull measurement even in
   the steps where the pin has not yet stuck and the whole band is travelling with the document. */
const snap = (sel) => `
var SEL=${JSON.stringify(sel)};
var band=document.querySelector("[data-pin=\\""+SEL+"\\"]")||document.querySelector(SEL);
if(!band) return null;
var pin=band.querySelector(".pstory__pin,.pinband__pin")||band;
var run=band.querySelector(".pinband__run,.pstory__run");
var win=band.querySelector(".pinband__window")||pin;
var strip=band.dataset.pinCards?band.querySelector(band.dataset.pinCards):(band.querySelector(".pinband__window > *")||run);
var track=band.querySelector(".pstory__slides");
var slides=[].slice.call(band.querySelectorAll(".pstory__slide"));
var br=band.getBoundingClientRect(),pr=pin.getBoundingClientRect();
/* how far a node sits from the box it is pulled inside of, on both axes */
function pull(node,host){if(!node||!host)return [null,null];
  var a=node.getBoundingClientRect(),b=host.getBoundingClientRect();
  return [Math.round(a.left-b.left),Math.round(a.top-b.top)]}
var sp=pull(strip,win), tp=pull(slides[0],track);
function rel(p){return p[0]===null?0:Math.max(Math.abs(p[0]),Math.abs(p[1]))}
function prop(k){var src=[band,pin,run,strip,track,slides[0]];for(var i=0;i<src.length;i++){var v=src[i]?(src[i].style.getPropertyValue(k)||"").trim():"";if(v)return v}return ""}
return {bandTop:Math.round(br.top+scrollY),bandH:Math.round(br.height),pinH:Math.round(pr.height),
  pinTop:Math.round(pr.top),pinBottom:Math.round(pr.bottom),pinPos:getComputedStyle(pin).position,
  nSlides:slides.length,axis:band.getAttribute("data-pin-dir")||"",
  stripCls:strip?String(strip.className).split(" ")[0]:"-",
  sdx:sp[0],sdy:sp[1],tdx:tp[0],tdy:tp[1],
  x:Math.max(rel(sp),rel(tp)),
  step:prop("--pstep"),at:prop("--at"),pages:prop("--pin-pages"),pageH:prop("--pin-page-h"),
  js:/js-pinband|js-pstory/.test(document.documentElement.className)};`;

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhpde-"));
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

    console.log("origin " + ORIGIN + "  " + VW + "x" + VH + (TOUCH ? " touch" : " pointer") + "  vh " + VH);

    for (const p of PAGES) {
      await send("Page.navigate", { url: ORIGIN + "/" + p });
      for (let i = 0; i < 140; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(140); }
      await sleep(3500);
      await ev(`var b=document.getElementById("home-promo");if(b&&!b.hidden){var x=document.querySelector(".promo__close")||document.querySelector("[data-promo-close]");if(x)x.click()}`);
      await sleep(600);
      console.log("\n######## " + p);
      const bands = await ev(`return [].slice.call(document.querySelectorAll("[data-pin]")).map(function(b){return b.getAttribute("data-pin")}).concat(
        document.querySelector(".pstory")&&!document.querySelector(".pstory[data-pin]")?[".pstory"]:[])`);
      console.log("  pinned layers: " + (bands.join(", ") || "none"));
      for (const sel of bands) {
        const src = snap(sel);
        /* park at the top of the band to read its document range */
        await ev("var b=document.querySelector('[data-pin=\"' + " + JSON.stringify(sel) + " + '\"]')||document.querySelector(" + JSON.stringify(sel) + ");window.scrollTo(0,Math.max(0,b.getBoundingClientRect().top+scrollY-innerHeight));return 1");
        await sleep(900);
        const pre = await ev(src);
        if (!pre) { console.log("  [" + sel + "] gone"); continue; }
        await ev("window.scrollTo(0," + (pre.bandTop - VH) + ");return 1"); await sleep(900);
        const a = await ev(src);
        await ev("window.scrollTo(0," + (pre.bandTop + pre.bandH - VH) + ");return 1"); await sleep(1200);
        const z = await ev(src);
        if (!a || !z) { console.log("  [" + sel + "] unreadable"); continue; }
        /* the band's own scroll budget: from its top entering to its bottom leaving */
        const from = pre.bandTop - VH, to = pre.bandTop + pre.bandH - VH, span = to - from;
        const dx = Math.abs(z.x - a.x);
        const line = [];
        const steps = DIV;
        for (let i = 0; i <= steps; i++) {
          const y = from + Math.round(span * i / steps);
          await ev("window.scrollTo(0," + y + ");return 1"); await sleep(420);
          const s = await ev(src);
          if (s) line.push({ i, y, x: s.x, sdx: s.sdx, sdy: s.sdy, tdx: s.tdx, tdy: s.tdy, step: s.step, at: s.at, pinTop: s.pinTop, pinH: s.pinH, pos: s.pinPos, pages: s.pages, pageH: s.pageH });
        }
        const xs = line.map(l => l.x);
        const pan = Math.abs(Math.max(...xs) - Math.min(...xs));
        console.log("\n  [" + sel + "] band " + pre.bandH + "px  budget " + span + "px (" + (span / VH).toFixed(2) + " viewports)  pin " + a.pinH + "px @ " + a.pinPos +
          "  pages=" + (a.pages || "-") + " pageH=" + (a.pageH || "-") + "  driver pan travel " + Math.round(dx) + "px");
        console.log("    strip \"" + (a.stripCls || "-") + "\" axis=\"" + (a.axis || "") + "\" slides " + (a.nSlides || 0) + "  js armed:" + a.js);
        console.log("    x      " + line.map(s2 => String(s2.x).padStart(6)).join(""));
        console.log("    stripL " + line.map(s2 => String(s2.sdx).padStart(6)).join(""));
        console.log("    stripT " + line.map(s2 => String(s2.sdy).padStart(6)).join(""));
        console.log("    slideL " + line.map(s2 => String(s2.tdx).padStart(6)).join(""));
        console.log("    slideT " + line.map(s2 => String(s2.tdy).padStart(6)).join(""));
        console.log("    step   " + line.map(s2 => String(s2.step || "-").padStart(6)).join(""));
        console.log("    at     " + line.map(s2 => String(s2.at || "-").padStart(6)).join(""));
        console.log("    pinTop " + line.map(s2 => String(s2.pinTop).padStart(6)).join(""));
        console.log("    y      " + line.map(s2 => String(s2.y - line[0].y).padStart(6)).join(""));
        if (pan < 8) {
          console.log("    NO PAN at all — the driver is not moving this band; that is a different defect from dead scroll");
          continue;
        }
        /* DEAD SCROLL by the per-step rule, not by a 6px threshold: a step is dead when the wheel
           advanced but the track moved less than a tenth of that. A paged driver passes a coarse
           test (it moves 400px in one jump) while still holding the screen for 700px before it.
           Only steps between two STUCK samples count: while the band is still travelling toward the
           sticky point the whole section slides with the document, which the reader plainly sees —
           counting that as dead is the instrument's own blind spot, not a defect. */
        const stuck = (s) => s.pos === "sticky" && s.pinTop <= (Number(s.at) || 0) + 200 && s.pinTop < 400;
        let dead = 0, deadAt = [], held = 0;
        for (let k = 1; k < line.length; k++) {
          if (!stuck(line[k - 1]) || !stuck(line[k])) continue;
          held += line[k].y - line[k - 1].y;
          const dy = line[k].y - line[k - 1].y, dp = Math.abs(line[k].x - line[k - 1].x);
          if (dy > 0 && dp < dy * 0.1) { dead += dy; deadAt.push(line[k - 1].y + ".." + line[k].y); }
        }
        console.log("    stuck length " + held + "px of " + span + "px budget");
        console.log("    DEAD SCROLL while pinned: " + dead + "px (" + (held ? Math.round(dead / held * 100) : 0) +
          "% of the pinned length paints no track motion)" + (deadAt.length ? "  at " + deadAt.join(" ") : ""));
        /* first and last index where the pan actually changed */
        let f = 0, l = line.length - 1;
        while (f < line.length - 1 && Math.abs(line[f + 1].x - line[f].x) < 6) f++;
        l = line.length - 1;
        while (l > 0 && Math.abs(line[l].x - line[l - 1].x) < 6) l--;
        const frontDead = line[f].y - line[0].y, rearDead = line[line.length - 1].y - line[l].y;
        console.log("    pan runs from y" + line[f].y + " (step " + f + ") to y" + line[l].y + " (step " + l + ") of " + line[0].y + ".." + line[line.length - 1].y);
        console.log("    front dead: " + frontDead + "px   rear dead: " + rearDead + "px   of " + span + "px budget");
        console.log("    " + line.map(s2 => String(Math.round((s2.x - xs[0]) / 10)).padStart(5)).join(""));
        console.log("    " + line.map(s2 => String(Math.round((s2.y - line[0].y) / 100)).padStart(5)).join("") + "   (y offset /100)");
        console.log("    pin top: " + line.map(s2 => String(s2.pinTop).padStart(5)).join(""));
      }
    }
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
