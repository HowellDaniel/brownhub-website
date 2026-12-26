/*
 * What does a visitor actually DOWNLOAD?
 *
 * Repo bytes lie twice over: GitHub Pages compresses text on the wire, and a page only fetches the
 * slice of images/video/srcset it needs at its own viewport. So this rig listens to the network
 * (Network.* events) while a cold profile loads each page, and reports ENCODED bytes — the number
 * that decides a load — broken down by resource type, plus the individual files that dominate it.
 *
 * It also records the things an optimization has to preserve, so a "win" can be checked against
 * them rather than assumed:
 *   content-encoding per response  — is the big stylesheet actually compressed in production?
 *   render-blocking requests       — stylesheet/SCRIPT in <head> without async/defer
 *   srcset picks                   — did the responsive tiers pay off at 390, or is a desk
 *                                    picture landing on a phone?
 *
 *   node tools/weight682.mjs --live
 *   node tools/weight682.mjs --live --vw=1440 --vh=900 --touch=0
 *   node tools/weight682.mjs --live --pages=index.html,catalog.html --scroll=1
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
const PAGES = (ARG.pages || "index.html,catalog.html,engineering.html,contact.html,about.html,services.html")
  .split(",");
/* Walking the page pulls in the lazy media and the video posters. A load-only number hides the
   weight a reader meets on the way down, which is the weight that matters on a metered line. */
const SCROLL = ARG.scroll !== "0";
const MB = (n) => (n / 1048576).toFixed(2) + "MB";
const KB = (n) => (n / 1024).toFixed(0) + "KB";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhw-"));
  let chrome = null;
  const rows = [];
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
    await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: TOUCH ? 2 : 1, mobile: TOUCH });
    if (TOUCH) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}" });

    /* encodedDataLength is the bytes over the wire. A -1 means the transfer never completed (an
       aborted preload, a cache hit served without a body) — counting it as 0 is honest, counting it
       as the unencoded size would invent weight that no visitor paid. */
    let live = null;
    const byId = new Map();
    ws.addEventListener("message", (m) => {
      const d = JSON.parse(m.data);
      if (!d.method || !live) return;
      const p = d.params;
      if (d.method === "Network.requestWillBeSent") {
        if (p.type) byId.set(p.requestId, { type: p.type.toLowerCase(), url: p.request.url });
      } else if (d.method === "Network.responseReceived") {
        const r = byId.get(p.requestId) || (byId.set(p.requestId, { type: (p.type || "other").toLowerCase(), url: p.response.url }), byId.get(p.requestId));
        r.status = p.response.status;
        r.enc = String(p.response.headers["content-encoding"] || p.response.headers["Content-Encoding"] || "none").toLowerCase();
        r.mime = p.response.mimeType || "";
      } else if (d.method === "Network.loadingFinished") {
        const r = byId.get(p.requestId);
        if (!r) return;
        r.bytes = Math.max(0, p.encodedDataLength || 0);
        if (live) live.push(r);
      }
    });

    console.log("origin " + ORIGIN + "  " + VW + "x" + VH + (TOUCH ? " touch" : " pointer") +
      "  cold profile  " + (SCROLL ? "walked to the footer" : "above-the-fold load only"));

    for (const p of PAGES) {
      live = []; byId.clear();
      /* Two things stand between a page and its true cold weight, and both had to be turned off
         before this rig meant anything:
           - the HTTP cache: catalog/engineering/contact share the stylesheet and every script, so
             from page 2 on they "loaded" in 1 request;
           - the service worker: the versioned cache named at sw.js:1 answers the shell and the
             runtime-cached asset types from CacheStorage, and a cache hit is INVISIBLE to
             Network.* — page 2 came back as 3 requests totalling 10KB with no stylesheet at all.
         --warm=1 measures the other question instead: what a returning visitor pays. */
      await send("Network.setBypassServiceWorker", { bypass: ARG.warm !== "1" });
      await send("Network.clearBrowserCache"); await send("Network.clearBrowserCookies");
      const nav = { done: false };
      const onLoad = (m) => { if (m.method === "Page.loadEventFired") nav.done = true; };
      ws.addEventListener("message", (m) => onLoad(JSON.parse(m.data)));
      await send("Page.navigate", { url: ORIGIN + "/" + p });
      for (let i = 0; i < 160; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(150); }
      await sleep(2500);
      if (SCROLL) {
        const maxY = await ev("return Math.round(document.documentElement.scrollHeight-innerHeight)");
        for (let y = 0; y <= maxY; y += Math.round(VH * 0.8)) {
          await ev("window.scrollTo({top:" + y + ",behavior:'instant'});return 1"); await sleep(260);
        }
        await sleep(2500);
      }
      ws.removeEventListener("message", onLoad);
      const got = live.filter((r) => r.bytes > 0);
      const total = got.reduce((a, r) => a + r.bytes, 0);
      const byType = new Map();
      for (const r of got) {
        const k = /image/.test(r.mime) ? "image" : /video|audio/.test(r.mime) ? "media" : r.type;
        const v = byType.get(k) || { n: 0, b: 0 }; v.n++; v.b += r.bytes; byType.set(k, v);
      }
      const top = got.slice().sort((a, b) => b.bytes - a.bytes).slice(0, 8);
      const blocked = await ev(`return [].slice.call(document.querySelectorAll('head link[rel=stylesheet],head script:not([defer]):not([type=module]):not([async])')).map(function(e){
        return e.tagName.toLowerCase()+":"+(e.href||e.src||'inline').replace(location.origin,'')})`);
      const comp = {};
      for (const r of got) { const k = r.enc || "none"; comp[k] = (comp[k] || 0) + r.bytes; }
      /* `alt=""` is the CORRECT markup for a decorative picture; a missing alt attribute is the
         failure. Reading i.alt conflates them, so ask the DOM whether the attribute exists. */
      const imgs = await ev(`return [].slice.call(document.images).filter(function(i){return i.currentSrc&&i.naturalWidth}).slice(0,400).map(function(i){
        var r=i.getBoundingClientRect(); return {src:i.currentSrc.replace(location.origin,''),
        nat:i.naturalWidth, css:Math.round(r.width), dpr:Math.round(devicePixelRatio*10)/10,
        alt:i.hasAttribute('alt'), txt:(i.alt||'').trim().length, load:i.loading||'auto',
        ss:i.getAttribute('srcset')||'', sz:i.getAttribute('sizes')||'',
        rungs:(i.getAttribute('srcset')||'').split(',').map(function(s){return s.trim().split(/\\s+/)[1]||''}).filter(Boolean).join('/')}})`);
      const wire = new Map();
      for (const r of got) { const k = r.url.replace(ORIGIN, ""); if (!wire.has(k)) wire.set(k, r.bytes); }
      for (const i of imgs) i.bytes = wire.get(i.src) || 0;
      /* 1.35x, not 1.0x: a srcset tier one step up is normal and cheap, and a picture that is
         fractionally wider than its box is not what an optimization pass should chase. */
      const over = imgs.filter((i) => i.nat > i.css * (i.dpr || 1) * 1.35);
      const missing = imgs.filter((i) => !i.alt).length;
      const decorative = imgs.filter((i) => i.alt && !i.txt).length;
      rows.push({ p, total, n: got.length, byType, top, blocked, comp, over, imgs: imgs.length, missing });

      console.log("\n######## " + p + "   " + MB(total) + " over " + got.length + " requests");
      console.log("  by type   " + [...byType.entries()].sort((a, b) => b[1].b - a[1].b)
        .map(([k, v]) => k + " " + KB(v.b) + "/" + v.n).join("   "));
      console.log("  encoding  " + Object.entries(comp).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + " " + KB(v)).join("  |  "));
      console.log("  heaviest  " + top.map((r) => KB(r.bytes) + " " + r.url.replace(ORIGIN, "").split("?")[0].split("/").slice(-2).join("/")).join("\n            "));
      console.log("  render-blocking in head: " + (blocked.length ? blocked.join(", ") : "none"));
      console.log("  images painted " + imgs.length + "  |  " + missing + " with NO alt attribute, " +
        decorative + " decorative alt=\"\" (correct)  |  " +
        over.length + " delivered wider than drawn, " + KB(over.reduce((a, i) => a + i.bytes, 0)) + " of it" +
        (over.length ? ":\n            " + over.slice(0, 14).map((i) => KB(i.bytes) + " " + i.src +
          "  drawn " + i.css + "px @" + i.dpr + "x = needs " + Math.round(i.css * i.dpr) +
          "  got " + i.nat + "w" +
          (i.rungs ? "  rungs " + i.rungs : "  NO SRCSET") +
          (i.sz ? "  sizes \"" + i.sz + "\"" : "")).join("\n            ") : ""));
    }
    console.log("\n==== totals ====");
    let sum = 0;
    for (const r of rows) { sum += r.total; console.log("  " + r.p.padEnd(20) + MB(r.total).padStart(8) + "  " + String(r.n).padStart(4) + " req  " + r.over.length + " oversized imgs"); }
    console.log("  " + "mean per page".padEnd(20) + MB(sum / Math.max(1, rows.length)));
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
