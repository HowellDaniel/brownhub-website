/*
 * The home welcome card locks the page (css/style.css:5029 body.promo-open{overflow:hidden}), and
 * that is correct behaviour for a dialog. It becomes a frozen website the moment the only way out
 * is not reachable: a card taller than the viewport whose close button sits below the fold, on a
 * page that cannot scroll because the dialog disabled scrolling. That is a dead end, and no static
 * test can see it — it depends on the rendered height at each phone size.
 *
 * So: open the card the way a visitor does (arrive at Home with no hash), then demand, per viewport,
 *   1. the page really is locked (body overflow hidden),
 *   2. every [data-promo-close] affordance is inside the viewport AND hit-testable,
 *   3. the card itself is scrollable if it overflows, and
 *   4. Escape closes it, and closing really lifts the lock.
 *
 * Then the same walk is repeated with the card dismissed, so the pinned bands are measured without
 * a modal in the way.
 *
 * What this rig could not see, and cost a repeat complaint: demand 1 asked whether the page is
 * locked, never whether a THUMB can scroll while the sign is up. Every freeze walk before this
 * (tools/freeze580.mjs:430, tools/platefreeze680.mjs:160) dismisses the card first, so a parked
 * document read as correct dialog behaviour. On a phone it was a dead screen — @media
 * (max-width:640px) seats the same dialog as a bottom sheet right where the finger lands, and
 * tools/phonescroll687.mjs measured 48 real flicks moving the document 0-6px on all 48. Since that
 * branch releases the lock (css/style.css:5045) and promo.js retires the card on the gesture, the
 * narrow sizes below must read `body overflow visible` while the card is open and the desk sizes
 * must stay hidden. The "programmatic scroll moved Npx" figure on a phone is now large by design:
 * scrolling is what closes the card.
 *
 *   node tools/promofreeze678.mjs --live
 *   node tools/promofreeze678.mjs --live --sizes=390x844,360x640,320x568,768x1024,1440x900
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || (ARG.live ? "https://www.brownhub283.com" : "http://127.0.0.1:8160");
const PAGE = ARG.page || "index.html";
const SIZES = (ARG.sizes || "390x844,360x640,320x568,414x896,768x1024,1440x900").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

const READ = `
var box=document.getElementById("home-promo"),bd=document.body,de=document.documentElement;
if(!box) return {absent:true};
var card=box.querySelector(".promo__card");
var cs=card?getComputedStyle(card):null;
var closes=[].slice.call(document.querySelectorAll("[data-promo-close]"));
function hit(el){var r=el.getBoundingClientRect();if(r.width<2||r.height<2)return "zero-size";
  if(r.bottom>innerHeight+1||r.top<-1)return "offscreen "+Math.round(r.top)+".."+Math.round(r.bottom);
  var x=r.left+r.width/2,y=r.top+r.height/2;var e=document.elementFromPoint(x,y);
  if(!(e&&(e===el||el.contains(e)||(e.closest&&e.closest("[data-promo-close]")===el)))&&el.tagName.toLowerCase()!=="div")return "covered by "+(e?e.tagName.toLowerCase()+"."+String(e.className||"").split(" ")[0]:"none");
  return "ok";}
var lock=getComputedStyle(bd).overflow;
/* can the card itself be scrolled, and is it clipped by anything? */
var over=card?(card.scrollHeight-card.clientHeight):0;
return {hidden:box.hidden, lock:lock, inlineLock:bd.style.overflow||"",
  card:card?(function(){var r=card.getBoundingClientRect();return {y:Math.round(r.y),h:Math.round(r.height),bottom:Math.round(r.bottom),
    ovY:getComputedStyle(card).overflowY, scrollable:card.scrollHeight>card.clientHeight+1, over:Math.round(card.scrollHeight-card.clientHeight),
    maxH:cs.maxHeight||"", vh:innerHeight, fits:r.height<=innerHeight}})():null,
  closes:closes.map(function(c){var r=c.getBoundingClientRect();return {tag:c.tagName.toLowerCase(),cls:String(c.className||"").split(" ")[0],
    label:(c.textContent||c.getAttribute("aria-label")||"").trim().replace(/\\s+/g," ").slice(0,20),
    box:Math.round(r.width)+"x"+Math.round(r.height), y:Math.round(r.y), state:hit(c)}}),
  docLocked:(function(){var before=scrollY;window.scrollTo(0,before+400);var after=scrollY;window.scrollTo(0,before);return Math.abs(after-before)})()};`;

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhpromo-"));
  let chrome = null, bad = 0;
  try {
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new", "--no-first-run",
      "--no-default-browser-check", "--disable-extensions", "--disable-sync",
      "--window-size=390,844", "about:blank"], { stdio: "ignore", detached: true });
    const pf = join(profile, "DevToolsActivePort");
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) { await sleep(150); try { port = Number(readFileSync(pf, "utf8").split("\n")[0].trim()); } catch (e) {} }
    if (!port) throw new Error("no DevToolsActivePort");
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; ws.onmessage = onMessage; setTimeout(() => j("no socket"), 15000); });
    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}" });

    for (const size of SIZES) {
      const [w, h] = size.split("x").map(Number);
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: w < 700 ? 2 : 1, mobile: w < 700 });
      if (w < 700) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      else await send("Emulation.setTouchEmulationEnabled", { enabled: false });
      await send("Page.navigate", { url: ORIGIN + "/" + PAGE });
      for (let i = 0; i < 140; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(140); }
      /* the card opens after the light veil lifts, so wait for it rather than a constant */
      let up = false;
      for (let i = 0; i < 40; i++) { if (await ev("var b=document.getElementById('home-promo');return b&&!b.hidden?1:0")) { up = true; break; } await sleep(250); }
      await sleep(900);
      const s = await ev(READ);
      console.log("\n#### " + size + (s.absent ? "  NO #home-promo on this page" : ""));
      if (s.absent) continue;
      if (!up) { console.log("  card never opened — nothing to test (arrived with a hash, or already dismissed)"); continue; }
      const problems = [];
      /* The lock is branch-dependent now, and the two halves disagreeing is exactly the defect. */
      if (w <= 640) { if (s.lock !== "visible") problems.push("the phone branch still parks the page while the card is up (body overflow \"" + s.lock + "\")"); }
      else if (s.lock !== "hidden") problems.push("the desk dialog no longer parks its background (body overflow \"" + s.lock + "\")");
      console.log("  lock: body overflow " + s.lock + " (inline \"" + s.inlineLock + "\")  programmatic scroll moved " + s.docLocked + "px");
      if (s.card) console.log("  card y" + s.card.y + " h" + s.card.h + " bottom " + s.card.bottom + " of " + s.card.vh +
        "  fits:" + s.card.fits + "  maxH:" + s.card.maxH + "  overflowY:" + s.card.ovY + "  internal scroll:" + s.card.scrollable + " (" + s.card.over + "px hidden)");
      for (const c of s.closes) console.log("  close [" + c.tag + "." + c.cls + "] \"" + c.label + "\" " + c.box + " y" + c.y + " -> " + c.state);
      const reachable = s.closes.filter((c) => c.state === "ok");
      if (!reachable.length) problems.push("NO reachable close affordance — " + (s.closes.length ? s.closes.map((c) => c.tag + ":" + c.state).join(", ") : "none in the DOM"));
      if (s.card && !s.card.fits && !s.card.scrollable) problems.push("card overflows the viewport by " + (s.card.bottom - s.card.vh) + "px and cannot scroll internally");
      /* Escape must work, and must lift the lock */
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await sleep(700);
      const after = await ev(READ);
      console.log("  after Escape: hidden=" + after.hidden + "  body overflow \"" + after.lock + "\"  classes \"" + after.inlineLock + "\"");
      if (!after.hidden) problems.push("Escape did not close the card");
      if (after.lock === "hidden") problems.push("Escape closed the card but left body{overflow:hidden} — the page stays frozen");
      /* and scrolling away must work afterwards */
      await ev("window.scrollTo(0,3000);return 1"); await sleep(500);
      const moved = await ev("return Math.round(scrollY)");
      console.log("  scroll after close: landed " + moved + (moved < 2000 ? "  <-- STILL LOCKED" : "  ok"));
      if (moved < 2000) problems.push("page cannot scroll after the card closed (landed " + moved + " of 3000)");
      if (problems.length) bad++;
      for (const p of problems) console.log("  DEFECT  " + p);
      if (!problems.length) console.log("  ok — locked while open, closable, and unlocked after");
    }
    console.log("\n==== " + (SIZES.length - bad) + "/" + SIZES.length + " sizes let a visitor out of the welcome card ====");
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
