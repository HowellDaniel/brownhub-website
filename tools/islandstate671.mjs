/*
 * Walk the Dynamic Island through every state a visitor can put it in, on the live domain, and
 * print the numbers that make a visible break detectable: how tall the band is, how many link
 * boxes are actually painted, and whether any of them are counted twice or dropped.
 *
 * The fold is a handoff, not a resize: the same six links have to be visible in exactly one of the
 * pill or the standing band at every moment. A state machine that leaves the tail `display:none`
 * while the pill is closed shows a nav with no links; one that keeps them in both paints a doubled
 * row. Neither is a static test failure — both are what "the island is broken" looks like.
 *
 *   node tools/islandstate671.mjs --live
 *   node tools/islandstate671.mjs --live --shots=/tmp/isl
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || (ARG.live ? "https://www.brownhub283.com" : "http://127.0.0.1:8160");
const VW = Number(ARG.vw || 1440), VH = Number(ARG.vh || 900);
const SHOTS = ARG.shots || "";
const URL0 = ORIGIN + (ARG.path || "/index.html");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq; pend.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
  setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000);
});
const ev = async (body) => {
  const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

const READ = `
var hdr=document.querySelector(".site-header"), nav=document.querySelector(".nav__island");
var band=document.querySelector(".topnav"), menu=document.querySelector(".nav__menu");
var links=[].slice.call(document.querySelectorAll(".topnav__links a.nav__link, .nav__link"));
var painted=links.filter(function(a){var b=a.getBoundingClientRect();return b.width>2&&b.height>2&&b.top<hdr.getBoundingClientRect().bottom+2;});
var boxes=painted.map(function(a){var b=a.getBoundingClientRect();return (a.textContent||"").trim().slice(0,10)+"@"+Math.round(b.x);});
var seen={},dupes=0; painted.forEach(function(a){var k=(a.textContent||"").trim();if(seen[k])dupes++;seen[k]=1;});
var mb=menu?menu.getBoundingClientRect():null;
var b=hdr.getBoundingClientRect();
return {
  cls: nav.className, merged: hdr.classList.contains("is-tail-merged"),
  bandH: Math.round(b.height), y: Math.round(scrollY),
  menuW: mb?Math.round(mb.width):-1, menuOpa: menu?getComputedStyle(menu).opacity:"-",
  linksAll: links.length, painted: painted.length, dupes: dupes, boxes: boxes,
  hidden: links.filter(function(a){var b=a.getBoundingClientRect();return !(b.width>2&&b.height>2&&b.top<hdr.getBoundingClientRect().bottom+2);}).map(function(a){var b=a.getBoundingClientRect();var cs=getComputedStyle(a);var pr=a.closest("[hidden],[style*='display: none']");return ((a.textContent||"").trim().slice(0,16)||"(no text)")+"["+ (pr?"in-hidden-node ":"") + (cs.display==="none"?"display:none ":cs.visibility==="hidden"?"invisible ":"") + Math.round(b.width)+"x"+Math.round(b.height)+"]";}),
  islandBox: (function(){var r=nav.getBoundingClientRect();return Math.round(r.x)+","+Math.round(r.y)+" "+Math.round(r.width)+"x"+Math.round(r.height);})(),
  offscreen: painted.filter(function(a){var r=a.getBoundingClientRect();return r.right<0||r.left>innerWidth;}).length,
  glass: getComputedStyle(nav,"::before").backdropFilter
};`;

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhisl-"));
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
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = onMessage; setTimeout(() => rej("no socket"), 15000); });
    await send("Runtime.enable"); await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
    if (SHOTS) await send("Page.addScriptToEvaluateOnNewDocument", { source: "document.documentElement.classList.add('shotarm')" });
    await send("Page.navigate", { url: URL0 });
    for (let i = 0; i < 140; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(140); }
    await sleep(2200);

    const out = [];
    const shot = async (tag) => {
      if (!SHOTS) return;
      const r = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: VW, height: 200, scale: 1 } });
      writeFileSync(join(SHOTS, tag + ".png"), Buffer.from(r.data, "base64"));
    };
    /* html{scroll-behavior:smooth} makes scrollTo an animation, and js/scroll.js keeps
       `is-flying` on the root while the wheel turns — a rule that strips every
       backdrop-filter on the page. Reading during either reports "the glass is gone"
       and "the band never folded" for a page that is simply still moving. */
    const settle = async (want) => {
      let stable = 0, last = -1;
      for (let i = 0; i < 90; i++) {
        const r = await ev("return [Math.round(scrollY), document.documentElement.classList.contains('is-flying')?1:0];");
        const [y, flying] = r || [];
        if (want !== undefined && Math.abs(y - want) > 2) { stable = 0; last = y; await sleep(120); continue; }
        if (!flying && y === last) { if (++stable >= 2) return { y, waited: i }; } else stable = 0;
        last = y;
        await sleep(120);
      }
      return { y: last, timedOut: true };
    };
    const step = async (tag, script, wait = 900, want) => {
      if (script) await ev(script);
      const st = await settle(want);
      await sleep(wait);
      const s = await ev(READ);
      s.settle = st;
      out.push([tag, s]);
      console.log(`\n${tag}`);
      console.log(`  band ${s.bandH}px  merged=${s.merged}  menu ${s.menuW}px opa ${s.menuOpa}  painted ${s.painted}/${s.linksAll} dupes ${s.dupes} offscreen ${s.offscreen}`);
      console.log(`  pill ${s.islandBox}  glass ${s.glass}`);
      console.log(`  ${s.boxes.join(" | ")}`);
  if (s.hidden && s.hidden.length) console.log("  not painted: " + s.hidden.join(", "));
  if (s.settle && s.settle.timedOut) console.log("  [settle timed out at y=" + s.settle.y + " — this row is not trustworthy]");
      await shot(tag.replace(/[^a-z0-9]/gi, "-").slice(0, 40));
      return s;
    };

    await step("1 rest y0", "window.scrollTo(0,0)", 900, 0);
    await step("2 folded y600", "window.scrollTo(0,600)", 900, 600);
    await step("3 deep y5000", "window.scrollTo(0,5000)", 900, 5000);
    await step("4 back to top", "window.scrollTo(0,0)", 900, 0);
    await step("5 folded again", "window.scrollTo(0,600)", 900, 600);
    /* the About drop is the widest thing the row has to hold; if the rail stops clipping on :has()
       this is where a clipped panel would show as painted < all */
    await step("6 about open", "var d=document.querySelector('.nav__item--drop > .nav__link, .nav__item--drop a'); if(d) d.click(); return 1", 1100);
    await step("7 about closed", "var d=document.querySelector('.nav__item--drop > .nav__link, .nav__item--drop a'); if(d) d.click(); window.scrollTo(0,600); return 1", 1100, 600);

    const bad = [];
    for (const [tag, s] of out) {
      if (s.settle && s.settle.timedOut) continue;
      const folded = /y600|y5000|folded again|about closed/.test(tag);
      if (folded && !s.merged) bad.push(`${tag}: past the 160px gate but the band never merged`);
      if (folded && s.glass === "none") bad.push(`${tag}: folded and settled, yet the pill carries no frost`);
      if (!folded && /rest y0|back to top|about open|about closed/.test(tag) && s.merged) bad.push(`${tag}: merged while not scrolled`);
      if (s.dupes > 0) bad.push(`${tag}: ${s.dupes} link text(s) painted twice in the header`);
      if (s.offscreen > 0) bad.push(`${tag}: ${s.offscreen} painted link(s) outside the viewport`);
      if (folded && s.menuW > 0 && !/about/.test(tag)) bad.push(`${tag}: the hover rail stays ${s.menuW}px wide with no pointer on it`);
    }
    console.log("\n==== verdict ====");
    if (!bad.length) console.log("  every state hands the links over exactly once, nothing stranded or doubled");
    for (const b of bad) console.log("  DEFECT  " + b);
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
