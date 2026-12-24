/* Diagnostic: where does index.html actually put its bands at 390x844, and how far can the
   document scroll? A motion probe that walks a window below the floor reports "glued" for
   everything, because nothing moved — including the control. */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ORIGIN = process.env.BH_ORIGIN || "http://127.0.0.1:8160";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

const MAP = [
  "var out=[];",
  "var els=[].slice.call(document.body.children);",
  "var mm=document.querySelector('main');",
  "if(mm)els=els.concat([].slice.call(mm.children));",
  "for(var i=0;i<els.length;i++){var e=els[i];var r=e.getBoundingClientRect();",
  "if(r.height<150)continue;",
  "out.push({tag:e.tagName.toLowerCase(),id:e.id||'-',cls:String(e.className||'').split(' ')[0],",
  "top:Math.round(r.top+scrollY),h:Math.round(r.height),",
  "words:e.querySelectorAll('p,li,h3').length,",
  "hold:e.querySelector('.hold-plate')?1:0,pin:e.querySelector('[data-pin],.pstory')?1:0});}",
  "return {max:Math.round(document.documentElement.scrollHeight-innerHeight),",
  "docH:Math.round(document.documentElement.scrollHeight),y:Math.round(scrollY),bands:out};",
].join("");

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhbm-"));
  let chrome = null;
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
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}" });
    await send("Page.navigate", { url: ORIGIN + "/index.html" });
    for (let i = 0; i < 200; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(140); }
    await sleep(4000);
    await ev('var b=document.getElementById("home-promo");if(b&&!b.hidden){var x=document.querySelector(".promo__close")||document.querySelector("[data-promo-close]");if(x)x.click()}');
    await sleep(900);
    /* BH_AT scrolls there first (instantly, settled) so the map can be read from the middle of a
       walk rather than only from the top. Two rigs disagreed about which band owns y17640, and the
       only way to settle it is to stand at y17640 and look. */
    const at = Number(process.env.BH_AT || 0);
    if (at) {
      await ev("window.scrollTo({top:" + at + ",behavior:'instant'});return 1");
      for (let i = 0; i < 40; i++) { if (Math.abs(Number(await ev("return Math.round(scrollY)")) - at) <= 1) break; await sleep(60); }
      await sleep(500);
    }
    const m = await ev(MAP);
    console.log(ORIGIN + "  document " + m.docH + "px  max scrollY " + m.max + "px  (window " + m.y + ")");
    for (const b of m.bands) {
      console.log("  " + String(b.top).padStart(6) + " +" + String(b.h).padStart(5) +
        "  " + (b.id !== "-" ? "#" + b.id : b.tag + "." + b.cls) +
        "  words " + String(b.words).padStart(4) + (b.hold ? "  HOLD" : "") + (b.pin ? "  PIN" : ""));
    }
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => process.exit(0), (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
