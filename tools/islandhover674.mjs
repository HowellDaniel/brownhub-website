/*
 * The arrival test: a pointer that comes to use the nav must find a nav.
 *
 * Scrolled past 160px the band folds (js/nav.js:51) and css/style.css:6857 rests the rail at the
 * template's 110px reserve, which is the owner's ruling of 2026-12-22 — "When scrolling let the
 * island just have the logo but when i hover on it let it show everything." What the ruling assumes
 * is that the pill is still under the cursor when the hover lands. It is not: js/nav.js:70 answers
 * pointerenter on the WHOLE header by splitting the band out, and because the island sits at
 * `top:16px` inside an 84px stage (css/style.css:6657) that is *below* the band, the band growing
 * from 1px to 45px pushes the pill from y 17-69 down to y 61-113. The pointer that aimed at the pill
 * it saw is left in the band, :hover is false on the island, and css/style.css:6830 collapses the
 * rail to max-width:0 — an empty header bar with nothing clickable (measured on services.html:
 * "clickable: NONE"). Only a cursor parked inside the pill's NEW position opens it.
 *
 * So the invariant is not "hovering the pill opens the rail" (that already passes) — it is that
 * arriving at the header opens it. Arms, because a rig that only measures the broken state can
 * report a break it invented:
 *   ARRIVE    pointer at the pill's visible centre-x, inside the header, above the relocated pill
 *   ONPILL    pointer inside the pill's own box            <- known good, calibrates the instrument
 *   REST      pointer outside the header, no classes added  <- the clip must hold; also MEGA's control
 *   MEGA      is-mega-open set, pointer still outside       <- the documented escape must work
 *   MEGA-OFF  class removed again                           <- and must not leave the rail open
 *
 *   node tools/islandhover674.mjs --live
 *   node tools/islandhover674.mjs --origin=http://127.0.0.1:8160
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || (ARG.live ? "https://www.brownhub283.com" : "http://127.0.0.1:8160");
const PAGE = ARG.page || "services.html";
const VW = Number(ARG.vw || 1440), VH = Number(ARG.vh || 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

/* The six authored top-level tabs. Blog and Contact live inside the About drop, so they are not
   demanded here — this rig is about the rail opening, not the drop. */
const TABS = ["Home", "Services", "Website", "Catalog", "About", "Luggage"];

const READ = `
function box(el){var b=el.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}}
var hdr=document.querySelector(".site-header"),isl=document.querySelector(".nav__island"),menu=document.querySelector(".nav__menu");
var ms=getComputedStyle(menu),hb=hdr.getBoundingClientRect();
var links=[].slice.call(document.querySelectorAll(".nav__menu > li > a.nav__link"));
var clickable=links.filter(function(a){var b=a.getBoundingClientRect();if(b.width<2||b.height<2)return false;
  var e=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!(e&&(e===a||a.contains(e)||(e.closest&&e.closest("a")===a)))})
  .map(function(a){return (a.textContent||"").trim().replace(/\\s+/g," ").slice(0,10)});
var invisible=links.filter(function(a){var b=a.getBoundingClientRect();if(b.width<2||b.height<2)return false;
  var e=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);if(!(e&&(e===a||a.contains(e))))return false;
  return getComputedStyle(menu).opacity==="0"}).map(function(a){return (a.textContent||"").trim().slice(0,10)});
return {merged:hdr.classList.contains("is-tail-merged"),hdr:box(hdr),isl:box(isl),islHover:isl.matches(":hover"),
  hdrHover:hdr.matches(":hover"),menuW:Math.round(menu.getBoundingClientRect().width),maxW:ms.maxWidth,opa:ms.opacity,
  pe:ms.pointerEvents,clickable:clickable,invisibleClickable:invisible};`;

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhiv-"));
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
    await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}" });
    await send("Page.navigate", { url: ORIGIN + "/" + PAGE });
    for (let i = 0; i < 140; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(140); }
    await sleep(2500);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: VH - 20, buttons: 0 });
    await ev("window.scrollTo(0,600); return 1"); await sleep(2000);

    console.log("origin " + ORIGIN + "  page " + PAGE + "  " + VW + "x" + VH + "  scrolled to 600 (folded)");
    const base = await ev(READ);
    console.log("  folded rest: header " + base.hdr.w + "x" + base.hdr.h + "  pill " + base.isl.x + "," + base.isl.y + " " + base.isl.w + "x" + base.isl.h +
      "  rail " + base.maxW + "/" + base.opa + "  clickable: " + (base.clickable.join(",") || "NONE"));

    /* The point a visitor aims at is the centre of the pill AS DRAWN while folded. Reaching it is
       what un-merges the band and moves the pill, so the calibration arm has to arrive here first
       and only then step into wherever the pill ended up. */
    const aimX = base.isl.x + Math.round(base.isl.w / 2);
    const aimY = base.isl.y + Math.round(base.isl.h / 2);

    /* The band's own max-height and the rail's max-width are both .6s transitions, so a single
       sample can land mid-flight and read as a state that never exists at rest. Poll until two
       consecutive reads agree, then nudge the pointer 1px: Chrome keeps the :hover node until the
       next mouse event, and the pill MOVES 44px under the cursor when the band expands, so hover
       must be recomputed against the settled boxes before it is believed. */
    const key = (s) => [s.merged, s.isl.y, s.isl.w, s.maxW, s.opa, s.pe, s.hdrHover, s.islHover, s.clickable.join("|")].join("~");
    const settle = async (x, y, cap) => {
      let prev = null, same = 0, s = null, waited = 0;
      while (waited < (cap || 6000)) {
        await sleep(250); waited += 250;
        s = await ev(READ);
        if (key(s) === prev) { if (++same >= 2) break; } else { same = 0; prev = key(s); }
      }
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 1, y, buttons: 0 });
      prev = null; same = 0; waited = 0;
      while (waited < 3000) {
        await sleep(250); waited += 250;
        s = await ev(READ);
        if (key(s) === prev) { if (++same >= 2) break; } else { same = 0; prev = key(s); }
      }
      return s;
    };
    const move = (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0 });

    const arm = async (tag, x, y, want) => {
      await move(x, y);
      const s = await settle(x, y);
      const got = TABS.filter((t) => s.clickable.some((c) => c.indexOf(t) === 0));
      const miss = TABS.filter((t) => !got.includes(t));
      const ok = !miss.length;
      console.log(`\n[${tag}] pointer ${x},${y}  merged=${s.merged} hdrHover=${s.hdrHover} pill@${s.isl.y}-${s.isl.y + s.isl.h} islandHover=${s.islHover}  rail maxW ${s.maxW} op ${s.opa} pe ${s.pe}`);
      console.log("  clickable: " + (s.clickable.join(",") || "NONE") + (s.invisibleClickable.length ? "   [INVISIBLE BUT CLICKABLE: " + s.invisibleClickable.join(",") + "]" : ""));
      console.log(`  ${want}: ${ok ? "PASS" : "FAIL — missing " + miss.join(", ")}`);
      return { ok, want, miss, s };
    };

    /* calibration first: if the pill's own hover cannot pass, nothing below means anything */
    await move(aimX, aimY);
    await settle(aimX, aimY);
    const moved = await ev(READ);
    const onpill = await arm("ONPILL", aimX, moved.isl.y + Math.round(moved.isl.h / 2), "expect PASS");
    if (!onpill.ok) { console.log("\n==== RIG BROKEN: the pill's own hover does not open the rail — this instrument cannot judge the defect ===="); process.exitCode = 3; return; }

    await move(4, VH - 20);
    await settle(4, VH - 20);
    await ev("window.scrollTo(0,600); return 1"); await sleep(1200);
    const arrive = await arm("ARRIVE", aimX, aimY, "expect PASS");


    /* and the resting state must stay the owner's mark-only pill, or the "fix" just disabled the fold */
    await move(4, VH - 20);
    const rest = await settle(4, VH - 20);
    const restOk = rest.maxW !== "830px" && Number(rest.opa) === 0 && rest.pe === "none" && !rest.clickable.length;
    console.log(`\n[REST] pointer outside the header  merged=${rest.merged} hdrHover=${rest.hdrHover} pill@${rest.isl.y} rail maxW ${rest.maxW} op ${rest.opa} pe ${rest.pe}`);
    console.log("  clickable: " + (rest.clickable.join(",") || "NONE") + (rest.invisibleClickable.length ? "   [INVISIBLE BUT CLICKABLE: " + rest.invisibleClickable.join(",") + "]" : ""));
    console.log("  expect PASS: " + (restOk ? "PASS" : "FAIL — rail " + rest.maxW + "/" + rest.opa + " pe " + rest.pe + " hdrHover " + rest.hdrHover + " (the fold is not holding at rest)"));

    /* The standing clip carries `:not(.is-mega-open)`, and that key is load-bearing: an About panel
       the visitor opened stays open after the pointer wanders off (js/nav.js:280 holds the class),
       while css/style.css:6843 clips the rail under it to max-width:0;pointer-events:none. The
       documented release below cannot out-rank that clip on specificity — 4 classes against 8 — so
       without the key the open panel hides the very links it is standing next to. This arm sets the
       class the same way nav.js does and demands the rail open with the pointer PROVEN outside the
       header (hdrHover false, still folded): otherwise a lingering :hover would open it and the
       escape would pass without being tested. REST above is the negative control — the same pointer
       position with no class must stay closed, so a MEGA pass here cannot be an always-open rig. */
    await move(4, VH - 20);
    await settle(4, VH - 20);
    await ev("document.querySelector('.site-header').classList.add('is-mega-open'); return 1");
    const mega = await arm("MEGA", 4, VH - 20, "expect PASS");
    if (mega.s.hdrHover) {
      console.log("\n==== RIG BROKEN: the header still reports :hover at 4," + (VH - 20) + " — the rail could be open from hover alone, so this arm cannot attribute the release to is-mega-open ====");
      process.exitCode = 3; return;
    }
    await ev("document.querySelector('.site-header').classList.remove('is-mega-open'); return 1");
    const unmega = await settle(4, VH - 20);
    const unmegaOk = unmega.maxW !== "830px" && Number(unmega.opa) === 0 && unmega.pe === "none";
    console.log(`\n[MEGA-OFF] class removed  rail maxW ${unmega.maxW} op ${unmega.opa} pe ${unmega.pe}`);
    console.log("  expect PASS: " + (unmegaOk ? "PASS" : "FAIL — the clip did not come back, so the pill is short only until a panel is opened once"));

    const leak = rest.invisibleClickable.length || arrive.s.invisibleClickable.length || onpill.s.invisibleClickable.length;
    console.log("\n==== verdict ====");
    console.log("  ONPILL " + (onpill.ok ? "ok" : "FAIL") + "   ARRIVE " + (arrive.ok ? "ok" : "FAIL") +
      "   MEGA " + (mega.ok ? "ok" : "FAIL") + "   MEGA-OFF " + (unmegaOk ? "ok" : "FAIL") +
      "   REST-short " + (restOk ? "ok" : "FAIL") + "   invisible-but-clickable leaks: " + (leak || 0));
    if (!arrive.ok) console.log("  DEFECT  arriving at the header leaves an empty bar: " + arrive.miss.join(", ") + " unreachable");
    if (!mega.ok) console.log("  DEFECT  an open mega panel strands the rail: " + mega.miss.join(", ") + " unreachable while :not(.is-mega-open) should have released the clip");
    if (leak) console.log("  DEFECT  links hit-test while opacity:0 (" + rest.invisibleClickable.join(",") + " at rest) — a blind click navigates");
    process.exitCode = (arrive.ok && mega.ok && unmegaOk && restOk && !leak) ? 0 : 1;
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => {}, (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
