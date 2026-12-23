/*
 * Sweep every doc on the site for what a green test suite cannot see: uncaught exceptions,
 * console errors/warnings, failed or 4xx/5xx subresources — and, on the same load, whether the
 * Dynamic Island actually forms on THAT page.
 *
 * Why both in one rig: the island was proven on index.html by tools/island660.mjs. Fifty-plus other
 * docs share the header through js/nav.js, and a page whose nav markup or scroll length differs
 * forms no island at all while every static test stays green — the same class of miss as the
 * stranded <script src=" that once killed app.js on five blog pages.
 *
 *   node tools/errscan670.mjs --live                  the eleven main docs on production
 *   node tools/errscan670.mjs --live --sitemap         every <loc> in the live sitemap
 *   node tools/errscan670.mjs --origin=http://127.0.0.1:8160
 *   node tools/errscan670.mjs --live --pages=blog/index.html,haul.html --vw=390 --touch=1
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("="))
  /* a bare --live has no "=", so fromEntries stores undefined and every truthiness test on it lies */
  .map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || (ARG.live ? "https://www.brownhub283.com" : "http://127.0.0.1:8160");
const VW = Number(ARG.vw || 1440), VH = Number(ARG.vh || 900);
const TOUCH = ARG.touch === "1";
const MAIN = ["index.html", "services.html", "engineering.html", "catalog.html", "about.html",
  "blog/index.html", "contact.html", "help.html", "privacy.html", "legal.html", "security.html",
  "haul.html", "404.html"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let chrome = null, ws = null, seq = 0, pend = new Map();
const onMessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); }
  if (d.method) collect(d.method, d.params || {});
};
const send = (method, params = {}, target) => new Promise((res, rej) => {
  const id = ++seq; pend.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params, ...(target ? { sessionId: target } : {}) }));
  setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout: " + method); } }, 45000);
});

let bucket = null;
function collect(method, p) {
  if (!bucket) return;
  if (method === "Runtime.exceptionThrown") {
    bucket.exc.push((p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "?").split("\n")[0]);
  } else if (method === "Runtime.consoleAPICalled" && (p.type === "error" || p.type === "warning")) {
    bucket.con.push(p.type + ": " + (p.args || []).map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 160));
  } else if (method === "Log.entryAdded" && ["error", "warning"].includes(p.entry?.level)) {
    bucket.log.push(p.entry.level + ": " + String(p.entry.text).slice(0, 160) + (p.entry.url ? "  @" + short(p.entry.url) : ""));
  } else if (method === "Network.loadingFailed") {
    bucket.fail.push((p.errorText || "blocked") + (p.blockedReason ? "/" + p.blockedReason : "") + " " + short(p.url || ""));
  } else if (method === "Network.responseReceived" && p.response?.status >= 400) {
    bucket.http.push(p.response.status + " " + short(p.response.url || ""));
  }
}
const short = (u) => { try { const x = new URL(String(u)); return x.pathname + (x.search || "").slice(0, 60); } catch (e) { return String(u).slice(0, 90); } }

/* Read straight off the painted header: is the island layer on, did the band fold past the gate,
   and does the folded pill stay inside the viewport with nothing of its own left behind. */
const ISLAND = `(function(){
  var nav=document.querySelector(".nav__island"), hdr=document.querySelector(".site-header");
  if(!nav||!hdr){
    /* A standalone app shell (haul.html) carries its own <header> with a logo and a link back to the
       studio and never had .site-header, so this is the page's design, not a nav that failed to
       render. The distinction is not cosmetic: without it the by-design carve-out below is
       unreachable, because this early return lands in the st.err branch and counts the page as an
       island defect. Demanding no .topnav either keeps a broken studio header reading as the bug. */
    var sh=document.querySelector("header");
    if(!hdr && !document.querySelector(".topnav") && sh && sh.querySelector('a[href*="index.html"]'))
      return {standalone:true, hdrcls:(sh.className||sh.tagName.toLowerCase()), links:sh.querySelectorAll("a").length};
    return {err:"no .nav__island / .site-header"};
  }
  var cs=getComputedStyle(document.documentElement);
  var pill=document.querySelector(".nav__pill")||nav;
  function box(el){ if(!el) return null; var b=el.getBoundingClientRect(); return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}; }
  var rest={cls:nav.className,island:document.documentElement.classList.contains("is-island"),hdrcls:hdr.className,navh:cs.getPropertyValue("--nav-h").trim(),
    hdrH:Math.round(hdr.getBoundingClientRect().height),pill:box(pill),
    links:(document.querySelectorAll(".topnav__links > li")||[]).length,
    sheet:!!document.querySelector("#nav-sheet, .nav__sheet"), vw:innerWidth, href:location.href};
  window.scrollTo(0,600);
  return new Promise(function(r){setTimeout(function(){
    var m=document.querySelector(".site-header");
    var merged=m.classList.contains("is-tail-merged");
    var seg=document.querySelector(".nav__menu");
    var sb=seg?seg.getBoundingClientRect():null;
    var out={merged:merged,bandH:Math.round(m.getBoundingClientRect().height),
      navh:getComputedStyle(document.documentElement).getPropertyValue("--nav-h").trim(),
      pill:box(document.querySelector(".nav__pill")||document.querySelector(".nav__island")),
      pillRight:box(document.querySelector(".nav__island")).x+box(document.querySelector(".nav__island")).width,
      menuW:sb?Math.round(sb.width):-1, menuVis:seg?getComputedStyle(seg).visibility:"-",
      clipped:box(document.querySelector(".nav__island")).x<0,
      vw:innerWidth, scrollY:Math.round(scrollY), docH:Math.round(document.documentElement.scrollHeight)};
    window.scrollTo(0,0); r({rest:rest,fold:out});
  },900)});
})()`;

async function main() {
  let pages = ARG.pages ? ARG.pages.split(",") : MAIN;
  if (ARG.sitemap) {
    const xml = await (await fetch(ORIGIN + "/sitemap.xml")).text();
    pages = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].replace(ORIGIN, ""))
      .filter((u) => !u.endsWith(".xml") && !/\.(jpg|png|webp|avif|css|js|mp4|pdf|txt|ico|json)$/i.test(u));
    if (!pages.length) throw new Error("sitemap gave no pages");
  }
  const profile = mkdtempSync(join(tmpdir(), "bherr-"));
  try {
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new", "--no-first-run",
      "--no-default-browser-check", "--disable-extensions", "--disable-sync",
      `--window-size=${VW},${VH}`, "about:blank"], { stdio: "ignore", detached: true });
    const pf = join(profile, "DevToolsActivePort");
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) { await sleep(150); try { port = Number(readFileSync(pf, "utf8").split("\n")[0].trim()); } catch (e) {} }
    if (!port) throw new Error("chrome wrote no DevToolsActivePort");
    const t = (await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json());
    ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = onMessage; setTimeout(() => rej("socket never opened"), 15000); });
    await send("Runtime.enable", {}); await send("Page.enable", {});
    await send("Network.enable", {}); await send("Log.enable", {});
    await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: TOUCH ? 2 : 1, mobile: TOUCH });
    if (TOUCH) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });

    console.log("origin " + ORIGIN + "  viewport " + VW + "x" + VH + (TOUCH ? " touch" : " pointer") + "  pages " + pages.length);

    /* Control first. A sweep whose collectors are silently mis-routed reports "0 errors" for every
       doc, which reads exactly like a clean site — so the harness is fed a page that MUST throw and
       MUST 404, and the run stops if the instrument cannot see them. */
    bucket = { exc: [], con: [], log: [], fail: [], http: [] };
    await send("Page.navigate", { url: "data:text/html,<script>notDefined()<\/script><script src=\"nope-404.js\"><\/script>" });
    await sleep(1600);
    const ctl = [...bucket.exc, ...bucket.con, ...bucket.log, ...bucket.fail, ...bucket.http];
    console.log("  control page findings: " + ctl.length + (ctl.length ? "" : "  <-- CONTROL BROKEN"));
    for (const c of ctl.slice(0, 4)) console.log("    ~ " + c.slice(0, 120));
    if (!ctl.length) throw new Error("the instrument detected nothing on a page that definitely errors");

    const agg = new Map();
    let bad = 0, islandBad = 0;
    for (const p of pages) {
      const url = ORIGIN + (p.startsWith("/") ? p : "/" + p);
      bucket = { exc: [], con: [], log: [], fail: [], http: [] };
      let st = {}, ready = false;
      try {
        await send("Page.navigate", { url });
        for (let i = 0; i < 120; i++) {
          const r = await send("Runtime.evaluate", { expression: "document.readyState", returnByValue: true });
          if (r.result.value === "complete") { ready = true; break; }
          await sleep(150);
        }
        await sleep(Number(ARG.settle || 1800));
        const r = await send("Runtime.evaluate", { expression: ISLAND, awaitPromise: true, returnByValue: true });
        st = r.result?.value || { err: "probe returned nothing" };
      } catch (e) { st = { err: String(e).slice(0, 80) }; }
      const errs = [...bucket.exc.map((x) => "JS " + x), ...bucket.con, ...bucket.log,
        ...bucket.fail.map((x) => "NET " + x), ...bucket.http.map((x) => "HTTP " + x)];
      for (const e of errs) agg.set(e, (agg.get(e) || 0) + 1);
      let iNote = "", here = false;
      if (st.standalone) iNote = "out of scope: standalone shell, no island layer by design (header \"" + st.hdrcls + "\", " + st.links + " links, no .site-header)";
      else if (st.err) { iNote = "ISLAND-PROBE: " + st.err; here = true; islandBad++; }
      else {
        const f = st.fold, r = st.rest;
        const problems = [];
        if (!/^https?:/.test(r.href || "")) problems.push("page never loaded: " + r.href);
        else if (r.href.indexOf("/haul.html") >= 0 || r.href.indexOf("/nexus-lab.html") >= 0) iNote = "out of scope: no island layer by design (" + (r.links||0) + " nav links, header \"" + r.hdrcls + "\")";
        else if (r.island === undefined) problems.push("no html.is-island");
        else if (!r.island) problems.push("no html.is-island at rest");
        if (!f.merged) problems.push("band did not fold at 600px");
        if (f.clipped) problems.push("pill left of viewport");
        if (f.pillRight > f.vw + 1) problems.push("pill overflows right by " + (f.pillRight - f.vw));
        if (f.menuW < 0) problems.push("no .nav__menu");
        if (problems.length) { iNote = "ISLAND: " + problems.join(", "); here = true; islandBad++; }
        else iNote = `island ok (rest ${r.hdrH}px --nav-h ${r.navh} links ${r.links} | folded band ${f.bandH}px menu ${f.menuW}px)`;
      }
      if (errs.length || here) bad++;
      console.log(`\n${p}   ${ready ? "" : "[never reached complete]"} ${errs.length} error(s)`);
      console.log("  " + iNote);
      for (const e of [...new Set(errs)].slice(0, 10)) console.log("  ! " + e);
      if ([...new Set(errs)].length > 10) console.log("  ! …+" + ([...new Set(errs)].length - 10) + " more");
    }
    console.log("\n==== distinct findings across " + pages.length + " docs ====");
    for (const [k, v] of [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  x${v}  ${k}`);
    console.log(`\ndocs with anything wrong: ${bad}/${pages.length}   island-defect docs: ${islandBad}/${pages.length}`);
    ws.close();
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
