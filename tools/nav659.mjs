#!/usr/bin/env node
/*
 * #659 rig: name the writer of the desk-nav layout shift on Home.
 *
 * Every cold desk visit of Home pays CLS 0.03914 at ~165ms: ul#nav-menu goes from a
 * two-row 668x41 box to a one-row 580x36 box and the hero climbs 26px. This rig does
 * not re-measure that number, it finds who caused it: a layout-shift observer with
 * full per-source rects, an rAF trace of the nav box, and wrappers around every DOM
 * mutation / classList toggle / CSS-variable write that could move the nav.
 *
 *   node tools/nav659.mjs                     local build on 127.0.0.1:8159
 *   node tools/nav659.mjs --live             production
 *   node tools/nav659.mjs --runs=5 --path=/catalog.html
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const argv = process.argv.slice(2);
const ARG = Object.fromEntries(argv.map((a) => a.replace(/^--/, "").split("=")));
const LIVE = "live" in ARG;
const PORT = Number(ARG.port || 8159);
const RUNS = Number(ARG.runs || 3);
const VW = Number(ARG.w || 1440);
const VH = Number(ARG.h || 900);
const PATHNAME = ARG.path || "/index.html";
const LAT = Number(ARG.latency || 0);
const HORIZON = Number(ARG.horizon || (LAT ? 4600 : 2600));
const ORIGIN = ARG.origin || (LIVE ? "https://www.brownhub283.com" : `http://127.0.0.1:${PORT}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SEED = `
(function () {
  var W = window.__n659 = { shifts: [], muts: [], sets: [], rects: [], errs: [] };
  addEventListener("error", function (e) {
    if (e instanceof ErrorEvent) W.errs.push(e.message + " @" + String(e.filename||"").split("/").pop() + ":" + e.lineno);
  }, true);
  function path(n) {
    if (!n) return "null";
    if (n.nodeType !== 1) n = n.parentElement;
    if (!n) return "#text";
    if (n === document.documentElement) return "html";
    var s = n.nodeName.toLowerCase();
    s += n.id ? "#" + n.id : (typeof n.className === "string" && n.className.trim() ? "." + n.className.trim().split(/\\s+/)[0] : "");
    var p = n.parentElement;
    return (p ? path(p).split(" > ").pop() + " " : "") + s;
  }
  function box(r) { return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }
  new PerformanceObserver(function (l) {
    for (var e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      W.shifts.push({ v: Math.round(e.value * 100000) / 100000, t: Math.round(e.startTime),
        src: (e.sources || []).slice(0, 8).map(function (s) { return { n: path(s.node), p: box(s.previousRect), c: box(s.currentRect) }; }) });
    }
  }).observe({ type: "layout-shift", buffered: true });
  function stack() {
    return String(new Error().stack || "").split("\\n").slice(2, 7)
      .map(function (l) { return l.trim().replace(/^at\\s+/, "").replace(/^https?:\\/\\/[^/]*\\//, ""); })
      .filter(function (l) { return l && l !== "<anonymous>"; }).join(" <- ");
  }
  function nearNav(n) {
    if (!n || !n.closest) return false;
    return !!(n.closest("#nav-menu") || n.closest("header") || n.closest(".nav") || n === document.documentElement);
  }
  ["appendChild", "insertBefore", "removeChild", "replaceChild"].forEach(function (op) {
    var orig = Element.prototype[op];
    Element.prototype[op] = function (a, b) {
      if (nearNav(this) || nearNav(a)) W.muts.push({ op: op, t: Math.round(performance.now()), host: path(this), node: path(a), stack: stack() });
      return orig.apply(this, arguments);
    };
  });
  ["add", "remove", "toggle"].forEach(function (op) {
    var orig = DOMTokenList.prototype[op];
    DOMTokenList.prototype[op] = function (tok) {
      var el = this.ownerElement || (this === document.documentElement.classList ? document.documentElement : null);
      if (el === document.documentElement || nearNav(el)) W.muts.push({ op: "class:" + op, t: Math.round(performance.now()), host: path(el), node: String(tok), stack: stack() });
      return orig.apply(this, arguments);
    };
  });
  var sp = CSSStyleDeclaration.prototype.setProperty;
  CSSStyleDeclaration.prototype.setProperty = function (k, v) {
    if (/nav|menu|hero|pin|queue|stage/i.test(String(k))) W.sets.push({ k: String(k), v: String(v).slice(0, 40), t: Math.round(performance.now()), stack: stack() });
    return sp.apply(this, arguments);
  };
  var ts = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
  if (ts && ts.set) Object.defineProperty(Node.prototype, "textContent", {
    configurable: true, get: ts.get,
    set: function (v) {
      if (nearNav(this)) { var before = ts.get.call(this); if (before !== v) W.muts.push({ op: "textContent", t: Math.round(performance.now()), host: path(this), from: String(before).slice(0, 34), to: String(v).slice(0, 34), stack: stack() }); }
      return ts.set.call(this, v);
    } });
  var menu = null, hero = null, logo = null;
  (function sample() {
    if (!menu) menu = document.getElementById("nav-menu");
    if (!hero) hero = document.querySelector(".hero .container");
    if (!logo) logo = document.querySelector(".nav__logo");
    if (menu) {
      var r = menu.getBoundingClientRect(), h = hero ? hero.getBoundingClientRect() : null;
      var l = logo ? logo.getBoundingClientRect() : null;
      var rec = {
        t: Math.round(performance.now()), w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.top),
        x: Math.round(r.left), n: menu.children.length,
        items: Array.prototype.map.call(menu.children, function (li) { var q = li.getBoundingClientRect(); return Math.round(q.x) + ":" + Math.round(q.width) + "x" + Math.round(q.height); }).join(" "),
        hy: h ? Math.round(h.y) : -1, hh: h ? Math.round(h.height) : -1,
        hdr: Math.round((document.querySelector(".site-header") || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height),
        th: Math.round((document.querySelector(".topnav") || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height),
        nrh: Math.round((document.querySelector(".site-header .nav") || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height),
        nh: getComputedStyle(document.documentElement).getPropertyValue("--nav-h").trim(),
        lx: l ? Math.round(l.width) : -1,
        brand: logo && logo.querySelector(".brand-name") ? 1 : 0,
        carets: menu.querySelectorAll(".nav__caret").length,
        cls: document.documentElement.className.replace(/\\s+/g, " "),
        font: getComputedStyle(menu).fontSize + "/" + getComputedStyle(menu).fontFamily.split(",")[0].replace(/["']/g, "")
      };
      var last = W.rects[W.rects.length - 1];
      if (!last || last.w !== rec.w || last.h !== rec.h || last.x !== rec.x || last.hy !== rec.hy || last.hh !== rec.hh || last.hdr !== rec.hdr || last.th !== rec.th || last.nrh !== rec.nrh || last.nh !== rec.nh || last.lx !== rec.lx || last.brand !== rec.brand || last.carets !== rec.carets || last.n !== rec.n || last.cls !== rec.cls) W.rects.push(rec);
    }
    if (performance.now() < ${HORIZON}) requestAnimationFrame(sample);
  })();
})();
`;

let chrome, profile, server, ws;
async function cleanup(keepServer) {
  try { if (ws) ws.close(); } catch (e) {}
  ws = null;
  if (chrome) { chrome.kill(); await sleep(250); }
  if (server && !keepServer) server.kill();
  if (profile) { try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch (e) { console.log("left profile " + profile); } }
}
process.on("exit", () => void 0);

if (!LIVE) {
  server = spawn("python3", [join(process.cwd(), "tools/serve-threaded.py"), String(PORT)], { stdio: "ignore" });
  await sleep(700);
}

const results = [];
for (let run = 1; run <= RUNS; run++) {
  profile = mkdtempSync(join(tmpdir(), "n659-chrome-"));
  chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
    `--remote-debugging-port=${9400 + run}`, `--user-data-dir=${profile}`, "--headless=new",
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
    `--window-size=${VW},${VH}`, "about:blank",
  ], { stdio: "ignore" });

  let nextId = 0;
  const pending = new Map();
  const waits = [];
  const onMessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const w = pending.get(m.id); pending.delete(m.id); m.error ? w.reject(new Error(m.method + ": " + m.error.message)) : w.resolve(m.result); return; }
    for (const w of waits.slice()) if (w.method === m.method) { waits.splice(waits.indexOf(w), 1); w.resolve(m); }
  };
  const send = (method, params) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const once = (method, ms) => new Promise((res) => { const t = setTimeout(() => res(null), ms); waits.push({ method, resolve: (m) => { clearTimeout(t); res(m); } }); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true }); if (r.exceptionDetails) throw new Error("page threw " + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description)); return r.result.value; };

  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    await sleep(200);
    try { const r = await fetch(`http://127.0.0.1:${9400 + run}/json/version`); up = !!(await r.json()).webSocketDebuggerUrl; } catch (e) {}
  }
  if (!up) { console.log(`run ${run}: chrome devtools never answered`); await cleanup(true); continue; }

  try {
    const list = await (await fetch(`http://127.0.0.1:${9400 + run}/json/list`)).json();
    const page = list.find((p) => p.type === "page");
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; ws.onmessage = onMessage; });
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    if (LAT) await send("Network.emulateNetworkConditions", { offline: false, latency: LAT, downloadThroughput: -1, uploadThroughput: -1 });
    await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: SEED });
    await send("Page.navigate", { url: ORIGIN + PATHNAME + (ORIGIN.includes("127.0.0.1") ? "" : "") });
    for (let i = 0; i < 120; i++) { if (await ev("document.readyState === 'complete' ? 1 : 0")) break; await sleep(200); }
    await sleep(HORIZON);
    const data = await ev("JSON.stringify(window.__n659)");
    const W = JSON.parse(data);
    const cls = W.shifts.reduce((a, s) => a + s.v, 0);
    results.push({ run, cls: Math.round(cls * 10000) / 10000, W });
    console.log(`\n########## run ${run}  ${ORIGIN}${PATHNAME}  ${VW}x${VH}  CLS=${cls.toFixed(5)}  shifts=${W.shifts.length}  navTrace=${W.rects.length}`);
    for (const s of W.shifts.slice(0, 6)) {
      console.log(`  shift v=${s.v} t=${s.t}ms`);
      for (const x of s.src) console.log(`     ${x.n}  prev${JSON.stringify(x.p)} -> cur${JSON.stringify(x.c)}`);
    }
    console.log("  nav box trace:");
    for (const r of W.rects.slice(0, 24)) console.log(`     t=${String(r.t).padStart(4)} menu ${r.w}x${r.h} x=${r.x} n=${r.n} carets=${r.carets} hero ${r.hy}+${r.hh} hdr=${r.hdr} top=${r.th} row=${r.nrh} navh=${r.nh || "-"} lx=${r.lx} brand=${r.brand} font=${r.font} [${r.cls}] ${r.items}`);
    const win = Math.max(0, ...(W.shifts.map((s) => s.t)));
    console.log(`  mutations / writes within ${win + 400}ms:`);
    for (const m of W.muts.filter((m) => m.t <= win + 400).slice(0, 26)) console.log(`     t=${String(m.t).padStart(4)} ${m.op} ${m.host}${m.node ? " [" + m.node + "]" : ""}${m.from ? ` "${m.from}" -> "${m.to}"` : ""}  ${m.stack}`);
    for (const s of W.sets.filter((s) => s.t <= win + 400).slice(0, 20)) console.log(`     t=${String(s.t).padStart(4)} setProperty ${s.k}=${s.v}  ${s.stack}`);
    if (W.errs.length) console.log("  page errors: " + W.errs.join(" ; "));
  } catch (e) {
    console.log(`run ${run}: ${e.message}`);
  }
  await cleanup(true);
  await sleep(400);
}

if (server) server.kill();

const worst = results.filter((r) => r.W.shifts.length).sort((a, b) => b.W.shifts[0].v - a.W.shifts[0].v)[0];
if (worst) {
  console.log(`\n===== verdict (run ${worst.run}, CLS ${worst.cls}) =====`);
  const big = [...worst.W.shifts].sort((a, b) => b.v - a.v)[0];
  console.log(`biggest shift ${big.v} at ${big.t}ms`);
  const t = big.t;
  console.log("last DOM writes before it:");
  const before = [...worst.W.muts, ...worst.W.sets.map((s) => ({ op: "setProperty " + s.k + "=" + s.v, t: s.t, host: "", stack: s.stack }))].filter((m) => m.t <= t + 5).slice(-8);
  for (const m of before) console.log(`  t=${m.t} ${m.op} ${m.host || ""}  ${m.stack}`);
}
process.exit(0);
