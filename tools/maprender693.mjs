/*
  Blink proof that the Google Maps disclosure really lands in the reader's language.

  node tools/maprender693.mjs [--lang=fr,zh,de,ar,en] [--port=auto] [--srv=auto]

  Same discipline as tools/langcount-proof.mjs, for the same reason: tests/map-disclosure.test.mjs
  proves the two sentences exist as keys in the shared order, but the property that broke twice in
  this repo's history is a MATCH property. translate.js looks a string up by its trimmed text node,
  so a dictionary key that disagrees with the page by one character — an apostrophe, an em dash,
  an entity the source wrote one way and the file another — renders English mid-paragraph while
  every test stays green. Only the real page, with the real dictionary fetch, answers that.

  The two paragraphs are found from the heading they sit under, never by matching English words:
  once the page is in French there are no English words left to match, and a text finder would read
  the wrong element and still call it proof.

  Arms:
    - `en` is the negative control. It must come back byte-identical to the source in the file; if
      the rig "translated" English into Arabic the measurement would be inventing a result.
    - each locale: the rendered paragraph must equal that dictionary's own value exactly, and hold
      still across two reads so a value caught mid-translation cannot pass.
    - the run refuses to call itself green unless some row actually changed language, and refuses
      to accept a paragraph that lost its text or gained a stray tag.
*/
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ARG = {};
for (const a of process.argv.slice(2)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  if (m) ARG[m[1]] = m[2] === undefined ? true : m[2];
}
const LANGS = (ARG.lang || "fr,zh,de,ar,en").split(",").filter(Boolean);

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const dict = (code) => JSON.parse(read(`i18n/${code}.json`));

/* The paragraph is the nth <p> between two headings, counted in the file so the anchor and the
   expectation cannot drift apart silently. */
function paraBetween(html, fromId, toId, nth) {
  const a = html.indexOf(`<h2 id="${fromId}">`);
  const b = html.indexOf(`<h2 id="${toId}">`);
  if (a < 0 || b < 0 || b < a) throw new Error(`headings ${fromId}/${toId} not found in order`);
  const block = html.slice(a, b);
  const ps = [...block.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1].trim());
  if (ps.length !== nth.length) throw new Error(`between ${fromId} and ${toId}: ${ps.length} paragraphs, expected ${nth.length}`);
  return nth.map((i) => decode(ps[i]));
}
const decode = (t) => t.replace(/&amp;/g, "&").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”")
  .replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").trim();

const CASES = [
  { page: "privacy.html", find: `(function(){
      var h=document.getElementById('4'),ps=[],n=h.nextElementSibling;
      while(n&&n.tagName!=='H2'){if(n.tagName==='P')ps.push(n);n=n.nextElementSibling;}
      return ps.length===2?ps[1].textContent.trim():'P-COUNT-'+ps.length;})()` },
  { page: "security.html", find: `(function(){
      var h=document.getElementById('10'),ps=[],n=h.nextElementSibling;
      while(n&&n.tagName!=='H2'){if(n.tagName==='P')ps.push(n);n=n.nextElementSibling;}
      return ps.length===2?ps[1].textContent.trim():'P-COUNT-'+ps.length;})()` },
];
/* Source text of each paragraph, straight from the published file — the key translate.js must find. */
const sources = {};
for (const c of CASES) {
  const html = read(c.page);
  const id = c.find.includes("getElementById('4')") ? ["4", "5"] : ["10", "11"];
  sources[c.page] = paraBetween(html, id[0], id[1], [0, 1])[1];
}

function freePort(wanted) {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(wanted || 0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srvPort = Number(ARG.srv || 0) || await freePort(8123);
const dbgPort = Number(ARG.port || 0) || await freePort(9461);

const server = spawn("python3", [join(ROOT, "tools", "serve-threaded.py"), String(srvPort), ROOT],
  { stdio: ["ignore", "pipe", "pipe"] });
/* A throwaway profile and an OS-chosen debug port: a fixed --remote-debugging-port is shared, so a
   headless Chrome left over from another rig answers on it and every "fresh" read comes from a
   browser that never opened this page. */
const profile = mkdtempSync(join(tmpdir(), "bhmap-profile-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new",
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
  "--window-size=1440,1000", "about:blank",
], { stdio: "ignore" });

let swept = false;
function sweep() {
  if (swept) return;
  swept = true;
  try { chrome.kill(); } catch (e) {}
  try { server.kill(); } catch (e) {}
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); }
  catch (e) { console.log("left a temp profile behind: " + profile); }
}
process.on("exit", sweep);
process.on("uncaughtException", (e) => { console.log("rig threw: " + e.message); sweep(); process.exit(2); });

let ws, nextId = 0;
const pending = new Map();
function onMessage(ev) {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const w = pending.get(m.id); pending.delete(m.id);
    m.error ? w.reject(new Error(m.method + ": " + m.error.message)) : w.resolve(m.result);
  }
}
function send(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
async function ev(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error("page threw " + JSON.stringify(r.exceptionDetails.exception
    && r.exceptionDetails.exception.description));
  return r.result.value;
}

const http = await import("node:http");
/* PUT, not GET: current Chrome answers a GET to /json/new with "Using unsafe HTTP verb GET" and no
   target, so the rig dies on its very first read. */
function newTarget(url) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: dbgPort, method: "PUT",
      path: "/json/new?" + encodeURIComponent(url) }, (r) => {
      let b = ""; r.on("data", (d) => b += d); r.on("end", () => {
        try { resolve(JSON.parse(b)); } catch (e) { reject(new Error("bad /json/new: " + b.slice(0, 120))); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

let fails = 0, moved = 0;
const rows = [];

await sleep(900);
for (const lang of LANGS) {
  for (const c of CASES) {
    const url = `http://127.0.0.1:${srvPort}/${c.page}?lang=${lang}`;
    const t = await newTarget(url);
    ws = new WebSocket(t.webSocketDebuggerUrl);
    ws.onmessage = onMessage;
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    await send("Runtime.enable");
    /* readyState is polled rather than waited for as an event: the target starts loading the moment
       /json/new returns, so Page.loadEventFired usually fires before this socket exists. */
    let ready = false;
    for (let i = 0; i < 60; i++) {
      if (await ev("document.readyState") === "complete") { ready = true; break; }
      await sleep(250);
    }
    if (!ready) { fails++; rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(15)} FAIL  never reached complete`); }
    await sleep(1600);

    const seen1 = await ev(c.find);
    await sleep(700);
    const seen = await ev(c.find);
    if (seen1 !== seen) {
      fails++;
      rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(15)} FAIL  unread stable: `
        + `${JSON.stringify(seen1).slice(0, 60)} then ${JSON.stringify(seen).slice(0, 60)}`);
      ws.close();
      continue;
    }
    if (/^P-COUNT-/.test(String(seen))) {
      fails++;
      rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(15)} FAIL  the anchor found ${seen.replace("P-COUNT-", "")} paragraphs, want 2`);
      ws.close();
      continue;
    }
    const src = sources[c.page];
    const want = lang === "en" ? src : dict(lang)[src];
    if (want === undefined) {
      fails++;
      rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(15)} FAIL  ${lang} has no key matching what the page renders`);
      ws.close();
      continue;
    }
    const ok = seen === want;
    if (!ok) fails++;
    if (lang !== "en" && ok && want !== src) moved++;
    rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(15)} ${ok ? "OK  " : "FAIL"}  `
      + `${ok ? seen.slice(0, 96) : `want ${JSON.stringify(want).slice(0, 90)}\n               got  ${JSON.stringify(seen).slice(0, 90)}`}`);

    /* The claim itself, on the rendered page: the paragraph must still name Google and still say
       IP, because a translation that drops either is a disclosure in name only. */
    if (lang !== "en") {
      for (const [re, what] of [[/Google/, "Google"], [/IP/, "the IP address"]]) {
        if (!re.test(seen)) { fails++; rows.push(`      ${c.page} in ${lang} never mentions ${what}`); }
      }
    }
    ws.close();
  }
}

console.log(rows.join("\n"));
console.log(`\n${LANGS.length} languages x ${CASES.length} paragraphs — ${moved} rendered in their own language, ${fails} failures.`);
if (moved === 0) { console.log("REFUSED: nothing changed language, so this run proves nothing."); fails++; }
process.exit(fails ? 1 : 0);
