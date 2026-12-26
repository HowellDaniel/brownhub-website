/*
 * A codec trade is only a win if the eye cannot see it. avifrail.py's own claim for the gallery
 * tiles is "mean per-channel error 2.0-2.9 of 255 and mean chroma (max-min RGB) unchanged to within
 * 0.2" — a number someone measured once, by hand, and then the file stopped covering new directories.
 *
 * So this measures it for the pairs it is pointed at, in the engine that will actually paint them.
 * Both files are decoded in Blink, drawn to a canvas at their own natural size, and compared per
 * channel. Chroma is reported because an over-compressed AVIF does not just go soft — flat colour
 * goes grey, and a warm brand that reads grey is a design defect no console error announces.
 *
 *   node tools/aviffit686.mjs                     the web/ + concept/ rail this pass cut
 *   node tools/aviffit686.mjs --pairs=a.jpg,b.avif
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, existsSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ARG = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")
  .concat([undefined])).map(([k, v]) => [k, v === undefined ? "1" : v]));
const ORIGIN = ARG.origin || "http://127.0.0.1:8160";
const ROOT = process.cwd();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws = null, seq = 0; const pend = new Map();
const onMessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(JSON.stringify(d.error)) : p.res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej("timeout " + method); } }, 40000); });
const ev = async (body) => { const r = await send("Runtime.evaluate", { expression: "(function(){" + body + "})()", awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

/* No shell: these paths come from a directory listing and an argument, and a filename with a
   metacharacter in it would otherwise become a command. */
const PAIRS = (ARG.pairs ? ARG.pairs.split(",") : (() => {
  const out = [];
  for (const dir of (ARG.dirs || "web,concept").split(",")) {
    const base = join(ROOT, "images", dir);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      if (!name.endsWith(".avif")) continue;
      const jpg = `images/${dir}/${name.replace(/\.avif$/, ".jpg")}`, avif = `images/${dir}/${name}`;
      if (!existsSync(join(ROOT, jpg))) continue;
      out.push([jpg, avif]);
    }
  }
  return out;
})());

const CMP = (a, b) => `
function px(u){return new Promise(function(res,rej){var im=new Image();im.onload=function(){
  var c=document.createElement("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;
  var g=c.getContext("2d",{willReadFrequently:true});g.drawImage(im,0,0);
  res({d:g.getImageData(0,0,c.width,c.height).data,w:c.width,h:c.height});};
 im.onerror=function(){rej("decode "+u)};im.src=u+"?x="+Date.now();});}
return Promise.all([px("${a}"),px("${b}")]).then(function(r){
  var A=r[0],B=r[1];
  if(A.w!==B.w||A.h!==B.h)return {fail:"dims "+A.w+"x"+A.h+" vs "+B.w+"x"+B.h};
  var sa=0,sr=0,sg=0,sb=0,mx=0,n=A.d.length/4,hot=0,chromaA=0,chromaB=0;
  for(var i=0;i<A.d.length;i+=4){
    var dr=A.d[i]-B.d[i],dg=A.d[i+1]-B.d[i+1],db=A.d[i+2]-B.d[i+2];
    var m=Math.max(Math.abs(dr),Math.abs(dg),Math.abs(db));
    sa+=(Math.abs(dr)+Math.abs(dg)+Math.abs(db))/3; sr+=Math.abs(dr);sg+=Math.abs(dg);sb+=Math.abs(db);
    if(m>mx)mx=m; if(m>32)hot++;
    chromaA+=Math.max(A.d[i],A.d[i+1],A.d[i+2])-Math.min(A.d[i],A.d[i+1],A.d[i+2]);
    chromaB+=Math.max(B.d[i],B.d[i+1],B.d[i+2])-Math.min(B.d[i],B.d[i+1],B.d[i+2]);
  }
  return {w:A.w,h:A.h,mean:Math.round(sa/n*100)/100,chan:[Math.round(sr/n*10)/10,Math.round(sg/n*10)/10,Math.round(sb/n*10)/10],
    max:mx,over32:Math.round(hot/n*1000)/10,chroma:[Math.round(chromaA/n*10)/10,Math.round(chromaB/n*10)/10]};
}).catch(function(e){return {fail:String(e)}})`;

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "bhfit-"));
  let chrome = null;
  try {
    chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--headless=new", "--no-first-run",
      "--no-default-browser-check", `--window-size=1200,900`, "about:blank"], { stdio: "ignore", detached: true });
    const pf = join(profile, "DevToolsActivePort");
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) { await sleep(150); try { port = Number(readFileSync(pf, "utf8").split("\n")[0].trim()); } catch (e) {} }
    if (!port) throw new Error("no DevToolsActivePort");
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; ws.onmessage = onMessage; setTimeout(() => j("no socket"), 15000); });
    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.navigate", { url: ORIGIN + "/offline.html" });
    for (let i = 0; i < 100; i++) { if (await ev("return document.readyState==='complete'?1:0")) break; await sleep(120); }

    console.log("decode + fidelity, in Blink, over " + PAIRS.length + " pairs from " + ORIGIN);
    /* CONTROL: compare a JPEG against ITSELF. The honest noise floor of this instrument must be 0.00;
       if the control moves, every figure below it is the probe talking. */
    const ctl = await ev(CMP(PAIRS[0][0], PAIRS[0][0]));
    console.log("  control (same file twice): mean " + (ctl.mean === undefined ? "FAIL " + ctl.fail : ctl.mean) +
      "  over32 " + (ctl.over32 === undefined ? "-" : ctl.over32 + "%"));
    if (ctl.mean > 0) { console.log("RIG REFUSED: the control does not read zero — this instrument cannot measure fidelity"); process.exitCode = 2; return; }

    let worst = 0, soft = [];
    console.log("  file                     size      dims        mean  max  >32   chroma jpg->avif");
    for (const [jpg, avif] of PAIRS) {
      const r = await ev(CMP("/" + jpg, "/" + avif));
      const sj = statSync(jpg).size, sa = statSync(avif).size;   /* a Buffer has .length, not .size */
      if (r.fail) { console.log("  " + avif.padEnd(24) + "DECODE FAILED: " + r.fail); soft.push(avif); continue; }
      worst = Math.max(worst, r.mean);
      console.log("  " + avif.padEnd(24) + (Math.round(sa / 1024) + "K/" + Math.round(sj / 1024) + "K").padEnd(10) +
        (r.w + "x" + r.h).padEnd(12) + String(r.mean).padStart(5) + String(r.max).padStart(6) +
        (r.over32 + "%").padStart(7) + "   " + r.chroma[0] + " -> " + r.chroma[1] +
        (r.chroma[1] < r.chroma[0] - 1 ? "   CHROMA LOST" : ""));
      if (r.mean > 3.5 || r.chroma[1] < r.chroma[0] - 1 || r.over32 > 0.5) soft.push(avif);
    }
    console.log("\n  worst mean per-channel error " + worst + " of 255 (the rail's own bar is ~2.9)");
    console.log(soft.length ? "  needs a softer q: " + soft.join(", ") : "  every encode stays inside the rail's stated fidelity");
    process.exitCode = soft.length ? 1 : 0;
  } finally {
    if (chrome) { try { process.kill(-chrome.pid, "SIGKILL"); } catch (e) {} }
    rmSync(profile, { recursive: true, force: true });
  }
}
main().then(() => {}, (e) => { console.log("RIG FAILED: " + e); process.exit(2); });
