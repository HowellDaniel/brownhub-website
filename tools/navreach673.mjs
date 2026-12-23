/*
 * Can a visitor reach every page of the site from the header at EVERY window width?
 *
 * The island folds only when `(min-width:1200px) and (hover:hover)` (js/nav.js:44), so at narrower
 * widths the header falls back to the standing row or to the burger sheet, and which of those a
 * given window gets is a CSS question no static test answers. The invariant that survives every
 * mode is reachability. Measured by HIT-TESTING, not by rects: a link inside the band's own
 * `max-height:45px; overflow:hidden` keeps a perfectly normal bounding box while being invisible,
 * so a rect-based probe passes a stranded nav — and a probe that instead demands the link sit inside
 * the header's box fails the phone sheet, which is designed to paint below the header.
 * elementFromPoint answers the only question that matters: could a pointer land on this link now?
 *
 * Keyed by href, not text: the desktop label is "Website & Software Eng", so name-matching reports a
 * false miss on a nav that works. States walked per width: at rest, scrolled (folded), burger opened,
 * and the About drop opened — Contact and Blog live inside that drop on desktop.
 *
 * Calibrate against widths whose truth is established: 1440 (seven tabs + About drop holds Blog and
 * Contact) and 390 (nothing inline, the sheet carries every row). tools/island660.mjs --arms=phone390.
 *
 *   node tools/navreach673.mjs --live
 *   node tools/navreach673.mjs --live --widths=1440,1200,1199,1024,900,768,640,500,414,390,360,320
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || (ARG.live ? "https://www.brownhub283.com" : "http://127.0.0.1:8160");
const WIDTHS = (ARG.widths || "1440,1280,1200,1199,1100,1024,900,820,768,640,500,414,390,360,320").split(",").map(Number);
const VH = Number(ARG.vh || 900);
/* destination -> the hrefs that count as reaching it */
const WANT = [
  ["Home", ["index.html", "/"]],
  ["Services", ["services.html"]],
  ["Website & Software", ["engineering.html"]],
  ["Catalog", ["catalog.html"]],
  ["About", ["about.html"]],
  ["Blog", ["blog", "blog/index"]],
  ["Contact", ["contact.html"]],
  ["Luggage", ["haul.html"]],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p }));
  setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + m); } }, 40000);
});
const onMessage = (x) => {
  const d = JSON.parse(x.data);
  if (d.id && pend.has(d.id)) { const q = pend.get(d.id); pend.delete(d.id); d.error ? q.rej(JSON.stringify(d.error)) : q.res(d.result); }
};
const ev = async (body) => {
  const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

const WANT_JSON = JSON.stringify(WANT);

/* Five probe points per link, so a link partly under the pill still counts, and the topmost element
   is named when it does not, which separates "clipped away" from "covered by an overlay". */
const SCAN = `
var WANT=` + WANT_JSON + `;
function key(u){try{var p=new URL(u,location.href).pathname.replace(/^\\//, "").replace(/\\/$$/,"");return p==="" ? "index.html":p}catch(e){return ""}}
function spots(r){var cx=r.left+r.width/2, cy=r.top+r.height/2;
  return [[cx,cy],[r.left+Math.min(6,r.width/2),cy],[r.right-Math.min(6,r.width/2),cy],[cx,r.top+Math.min(6,r.height/2)],[cx,r.bottom-Math.min(6,r.height/2)]];}
function where(el){var c=el.closest("#topnav-slot");if(c)return "pill/band";c=el.closest("#nav-tail");if(c)return "tail";
  c=el.closest(".nav__drop");if(c)return "about-drop";c=el.closest(".nav__menu");if(c)return "menu/sheet";
  if(el.classList.contains("nav__logo"))return "logo";c=el.closest(".mega");if(c)return "mega";return "other";}
var out={}, covered={};
WANT.forEach(function(w){ out[w[0]]=null; });
document.querySelectorAll(".site-header a[href], #nav-sheet a[href]").forEach(function(a){
  var k=key(a.getAttribute("href")); if(!k) return;
  var hit=null; WANT.forEach(function(w){ if(w[1].indexOf(k)>=0) hit=w[0]; });
  if(!hit) return;
  var s=getComputedStyle(a); if(s.display==="none"||s.visibility==="hidden"||s.opacity==="0") return;
  var par=a.parentElement,upHide=false;
  while(par){var ps=getComputedStyle(par);if(ps.visibility==="hidden"||ps.opacity==="0"||ps.display==="none"){upHide=true;break}par=par.parentElement}
  if(upHide) return;
  var r=a.getBoundingClientRect(); if(r.width<2||r.height<2) return;
  var ok=false, top="";
  for(var i=0;i<spots(r).length;i++){var x=spots(r)[i];if(x[0]<0||x[1]<0||x[0]>innerWidth-1||x[1]>innerHeight-1)continue;
    var e=document.elementFromPoint(x[0],x[1]); if(e&&(e===a||a.contains(e)||(e.closest&&e.closest("a")===a))){ok=true;break}
    if(e) top=e.tagName.toLowerCase()+"."+(e.className||"").toString().split(" ")[0];}
  var rec={where:where(a), text:(a.textContent||"").trim().replace(/\\s+/g," ").slice(0,22),
    box:Math.round(r.left)+","+Math.round(r.top)+" "+Math.round(r.width)+"x"+Math.round(r.height),
    reachable:ok, cover:top};
  if(ok && !out[hit]) out[hit]=rec;
  if(!ok && !covered[hit]) covered[hit]=rec;
});
var promo=document.getElementById("home-promo");
var hdr=document.querySelector(".site-header");
var tog=document.querySelector(".nav__toggle");
function ctr(el){if(!el)return null;var r=el.getBoundingClientRect();if(r.width<1||r.height<1)return null;
  return {x:Math.round(r.left+Math.min(r.width/2,40)),y:Math.round(r.top+r.height/2)}}
return {vw:innerWidth, hdrH:Math.round(hdr.getBoundingClientRect().height),
  promo:!!(promo && !promo.hidden),
  islandCtr:ctr(document.querySelector(".nav__island")),
  aboutCtr:ctr(document.querySelector(".nav__item--drop > .nav__link"))||ctr(document.querySelector(".nav__item--drop")),
  merged:hdr.classList.contains("is-tail-merged"), island:document.documentElement.classList.contains("is-island"),
  navh:getComputedStyle(document.documentElement).getPropertyValue("--nav-h").trim(),
  expanded:tog?tog.getAttribute("aria-expanded"):"-",
  toggleBox:tog?(function(){var r=tog.getBoundingClientRect();return Math.round(r.width)+"x"+Math.round(r.height)})():"-",
  reach:out, hidden:covered, docScrollW:document.documentElement.scrollWidth};`;

const OPEN_DRAWER = `var t=document.querySelector(".nav__toggle"); if(t){t.click(); return "clicked burger aria-expanded="+t.getAttribute("aria-expanded")} return "no burger"`;
/* NOT ".nav__caret": js/nav.js:266 mints its OWN .nav__caret for the Services mega and inserts it
   before the About one in DOM order, so a bare querySelector opens the mega and never reveals the
   About drop that holds Blog and Contact. aria-controls="nav-about" is the authored markup hook and
   is present in all 54 island docs. */
const OPEN_DROP = `var c=document.querySelector('.nav__item--drop [aria-controls="nav-about"], [aria-controls="nav-about"]');
if(c){c.click(); return "clicked about caret aria-expanded="+c.getAttribute("aria-expanded")+" li="+(c.closest(".nav__item--drop")||{}).className}
return "no about caret"`;
/* js/promo.js opens the welcome card as a modal on every arrival at Home and stops the page behind
   being used, so a visitor reaches the nav only after closing it. Closing it here is what the user
   does, not a workaround: leaving it up reports the whole header unreachable. */
const DISMISS = `var n=0;
function closable(){var b=document.getElementById("home-promo");return b&&!b.hidden}
while(closable()&&n<4){var x=document.querySelector(".promo__close")||document.querySelector("[data-promo-close]");if(!x)break;x.click();n++}
return {closed:n, stillUp:closable()}`;

function show(s) {
  return WANT.map(([n]) => {
    const r = s.reach[n];
    return r ? n + "[" + r.where + "]" : null;
  }).filter(Boolean).join(", ");
}

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhnr-"));
  let chrome = null;
  try {
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new", "--no-first-run",
      "--no-default-browser-check", "--disable-extensions", "--disable-sync",
      `--window-size=${WIDTHS[0]},${VH}`, "about:blank"], { stdio: "ignore", detached: true });
    let port = 0; const pf = join(profile, "DevToolsActivePort");
    for (let i = 0; i < 100 && !port; i++) { await sleep(150); try { port = Number(readFileSync(pf, "utf8").split("\n")[0]); } catch (e) {} }
    if (!port) throw new Error("no DevToolsActivePort");
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; ws.onmessage = onMessage; setTimeout(() => j("no socket"), 15000); });
    await send("Runtime.enable"); await send("Page.enable");
    /* seed consent so the cookie card never sits over the page, and poison the nav on demand — a
       sweep that cannot report a stranded link is a sweep whose "clean" means nothing.
       The poison hides each anchor with its OWN style attribute, not an injected <style>: this page's
       CSP is `style-src 'self' https://paystack.com` with no 'unsafe-inline', so a stylesheet element
       built at runtime is silently discarded and the control reports a pass it never armed (which is
       exactly what the first version of this line did). `style-src-attr 'unsafe-inline'` IS present,
       so the attribute lands — and window.__poisoned counts them so an unarmed control refuses. */
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}"
      + (ARG.poison ? ";window.__poisoned=0;addEventListener('DOMContentLoaded',function(){var f=function(){var n=0;document.querySelectorAll('.site-header a[href], #nav-sheet a[href]').forEach(function(a){a.style.setProperty('display','none','important');n++});window.__poisoned=n};setTimeout(f,0);f();});" : "") });
    console.log("origin " + ORIGIN + "   destinations: " + WANT.map((w) => w[0]).join(", ") + (ARG.poison ? "   [POISONED CONTROL]" : ""));
    let bad = 0;
    for (const w of WIDTHS) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: VH, deviceScaleFactor: 1, mobile: w < 700 });
      await send("Page.navigate", { url: ORIGIN + "/index.html" });
      for (let i = 0; i < 120; i++) { const r = await send("Runtime.evaluate", { expression: "document.readyState", returnByValue: true }); if (r.result.value === "complete") break; await sleep(140); }
      await sleep(2000);
      const dim = await ev(DISMISS);
      const at = await ev(SCAN);
      if (ARG.poison) {
        const pz = await ev("return window.__poisoned|0");
        if (!pz) { console.log("\n==== CONTROL FAILED: __poisoned=" + pz + " — the poison hid nothing, so this arm cannot show a stranded link ===="); process.exitCode = 3; return; }
        console.log("  control armed: " + pz + " header anchors hidden by inline style");
      }
      await ev("window.scrollTo(0,600); return 1"); await sleep(1500);
      const sc = await ev(SCAN);
      const acts = [];
      /* style.css:6857 hides the merged row with `opacity:0;max-width:0` while the island is NOT
         :hover/:focus-within, so synthetic pointerenter cannot reveal it — CDP must actually park the
         mouse over the pill, which is what a desktop visitor does. */
      const hover = async (pt, tag) => {
        if (!pt) return null;
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y, buttons: 0 });
        await sleep(750);
        const s = await ev(SCAN);
        acts.push(tag + "@" + pt.x + "," + pt.y);
        return s;
      };
      const ho = await hover(sc.islandCtr, "hovered pill");
      const hb = await hover(sc.aboutCtr, "hovered About");
      if (await ev("var t=document.querySelector('.nav__toggle');return !!(t&&t.getBoundingClientRect().width>1)")) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: VH - 8, buttons: 0 });
        await sleep(400);
        acts.push(await ev(OPEN_DRAWER)); await sleep(1000);
      }
      const dr = await ev(SCAN);
      if (await ev(`var c=document.querySelector('.nav__item--drop [aria-controls="nav-about"], [aria-controls="nav-about"]');return !!(c&&c.getBoundingClientRect().width>1)`)) {
        acts.push(await ev(OPEN_DROP)); await sleep(900);
      }
      const dp = await ev(SCAN);
      const hv = dp;
      const reachable = new Set();
      for (const s of [at, sc, ho, hb, dr, dp].filter(Boolean)) for (const [n, r] of Object.entries(s.reach)) if (r) reachable.add(n);
      const missing = WANT.map((x) => x[0]).filter((n) => !reachable.has(n));
      const problems = [];
      if (missing.length) problems.push("unreachable from the header: " + missing.join(", "));
      const last = dp;
      if (last.docScrollW > w + 1) problems.push("page scrolls sideways (" + last.docScrollW + " > " + w + ")");
      if (problems.length) bad++;
      console.log(`\n${String(w).padStart(4)}px  hdr ${at.hdrH}/${sc.hdrH}px  --nav-h ${at.navh}  merged ${at.merged}/${sc.merged}  burger ${at.toggleBox}/exp ${sc.expanded}  promo ${at.promo?1:0}/${dr.promo?1:0}  ${acts.join("; ") || "no controls"}`);
      console.log("  rest     : " + show(at));
      console.log("  folded   : " + show(sc));
      console.log("  hov pill : " + (ho ? show(ho) : "n/a"));
      console.log("  hov About: " + (hb ? show(hb) : "n/a"));
      console.log("  drawer   : " + show(dr));
      console.log("  about    : " + show(dp));
      const blk = Object.entries(dp.hidden).filter(([n]) => !reachable.has(n));
      for (const [n, r] of blk) console.log(`  hidden    : ${n} in ${r.where} ${r.box} "${r.text}" covered-by ${r.cover}`);
      if (at.promo || sc.promo || dr.promo || dp.promo) console.log("  NOTE      the welcome card was still up in some state (dismissed " + (dim && dim.closed) + ")");
      for (const p of problems) console.log("  DEFECT  " + p);
      if (!problems.length) console.log("  ok — all " + WANT.length + " destinations reachable");
    }
    console.log(`\n==== ${WIDTHS.length - bad}/${WIDTHS.length} widths reach every destination ====`);
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
