/*
  Blink proof for the thirty-nine sweep: a renamed dictionary key really lands.

  node tools/langcount-proof.mjs [--lang=fr,zh,de,en] [--port=auto] [--srv=auto]

  Why an engine and not a JSON read. tests/help-feedback.test.mjs proves the keys exist in the
  shared order, but the property that actually broke twice in this repo's history is a MATCH
  property: translate.js looks a string up by its trimmed text, so a dictionary key that
  disagrees with the page by one character shows English mid-sentence and every test stays
  green. Only the real page, with the real fetch, answers that.

  Arms, because a lone translated string proves nothing on its own:
    - `en` is the negative control. It must come back byte-identical to the source in the file.
      If the rig "translated" English into French the measurement would be inventing a result.
    - each requested locale: the string must equal that dictionary's own value, exactly, and
      must hold still across two reads so a value caught mid-translation cannot pass.
    - the same page must NOT still hold the retired forty-language sentence.
    - the run refuses to call itself green unless some row actually changed language, so a
      dictionary full of English-on-English values could never produce a silent pass.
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
const LANGS = (ARG.lang || "fr,zh,de,en").split(",").filter(Boolean);

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const dict = (code) => (code === "en" ? {} : JSON.parse(read(`i18n/${code}.json`)));

/* The twelve dictionaries that carry the whole page, copied from tests/help-feedback.test.mjs:12.
   The other twenty-seven are the 227-key tier and have never held the engineering checklist
   bullet, so a tier-2 locale showing English on that one line is the shipped design and not a
   regression. The rig says SKIP for it instead of either FAILing the run or quietly passing. */
const FULL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];

/* The four surfaces the sweep touched. Each is reached by a structural anchor rather than by
   matching English words, because once the page is in French there are no English words left
   to match, and a text-based finder would quietly read the wrong element and call it proof.
   `key` is the English source text — what the dictionary has to be keyed by. */
const CASES = [
  { page: "services.html", key: "Website & Software",
    find: `(function(){var w=[].slice.call(document.querySelectorAll('#web-software h2'));
            return w.length===1?w[0].textContent.trim():'H2-COUNT-'+w.length;})()` },
  { page: "engineering.html", fullOnly: true,
    key: "Every page rewritten by hand into thirty-nine languages, right-to-left included",
    find: `(function(){var w=[].slice.call(document.querySelectorAll('#own-product .checklist li:nth-of-type(6)'));
            return w.length===1?w[0].textContent.trim():'LI-COUNT-'+w.length;})()` },
  /* index.html renders data/metrics.json through js/stats.js, so this string was never written
     in HTML at all. The ninth <li> is the language milestone (data/metrics.json:20). */
  { page: "index.html", key: "Thirty-nine languages", fromData: true,
    find: `(function(){var w=[].slice.call(document.querySelectorAll('#milestones-items li:nth-of-type(9) .tl__title'));
            return w.length===1?w[0].textContent.trim():'TITLE-COUNT-'+w.length;})()` },
  { page: "index.html", key: "Every page rewritten into thirty-nine languages.", fromData: true,
    find: `(function(){var w=[].slice.call(document.querySelectorAll('#milestones-items li:nth-of-type(9) .tl__text'));
            return w.length===1?w[0].textContent.trim():'TEXT-COUNT-'+w.length;})()` },
];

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
/* A throwaway profile and a port handed to us by the OS: a fixed --remote-debugging-port is
   shared, so a headless Chrome left over from another rig would answer on it and every
   "fresh" read would come from a browser that never opened this page. */
const profile = mkdtempSync(join(tmpdir(), "bhlct-profile-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new",
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
  "--window-size=1440,1000", "about:blank",
], { stdio: "ignore" });

/* Registered here rather than only at the end, because a rejected read used to leave both
   processes running: the throw skipped the cleanup below and the orphaned Chrome kept the
   debug port, so the next run talked to a browser that had never opened its page. */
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
/* PUT, not GET: current Chrome answers a GET to /json/new with "Using unsafe HTTP verb GET"
   and no target, so the rig would die on its very first read. */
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

let fails = 0, moved = 0, skips = 0;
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
    /* readyState is polled rather than waited for as an event: the target starts loading the
       moment /json/new returns, so Page.loadEventFired usually fires before this socket
       exists and a listener would sit out its whole timeout and prove nothing. */
    let ready = false;
    for (let i = 0; i < 60; i++) {
      if (await ev("document.readyState") === "complete") { ready = true; break; }
      await sleep(250);
    }
    if (!ready) { fails++; rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(16)} FAIL  never reached complete`); }
    await sleep(c.fromData ? 2200 : 1200);

    /* Two reads, compared. A single read can catch the page mid-translation and pass for the
       wrong reason, so the value has to hold still before it is trusted. */
    const seen1 = await ev(c.find);
    await sleep(700);
    const seen = await ev(c.find);
    if (seen1 !== seen) {
      fails++;
      rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(16)} FAIL  unread stable: `
        + `${JSON.stringify(seen1)} then ${JSON.stringify(seen)}`);
      ws.close();
      continue;
    }
    const want = lang === "en" ? c.key : dict(lang)[c.key];
    if (want === undefined && c.fullOnly && FULL.indexOf(lang) === -1 && lang !== "en") {
      skips++;
      rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(16)} SKIP  the 227-key tier never held this line`);
      ws.close();
      continue;
    }
    const ok = want !== undefined && seen === want;
    if (!ok) fails++;
    if (lang !== "en" && ok && want !== c.key) moved++;
    rows.push(`${lang.toUpperCase().padEnd(3)} ${c.page.padEnd(16)} ${ok ? "OK  " : "FAIL"}  `
      + `${ok ? seen : `want ${JSON.stringify(want)}\n              got  ${JSON.stringify(seen)}`}`);

    /* The retired wording, named by its sentence rather than by the number. index.html still
       says "This site reads in forty languages" and "what carrying forty languages costs" on
       purpose — the picker offers forty rows and that post title is the studio's own — so a
       bare /forty languages/ sweep would report a failure on two sentences that are true. */
    const body = await ev("document.body.innerText");
    const stale = /rewritten (by hand )?into forty languages/i.test(body);
    if (stale) { fails++; rows.push(`      ${c.page} STILL HOLDS the retired forty-language sentence in ${lang}`); }
    ws.close();
  }
}

sweep();
await sleep(300);

if (!fails && !moved && LANGS.indexOf("en") !== -1 && LANGS.length > 1) {
  fails++;
  rows.push("      nothing changed language: every locale value equalled the English source,"
    + " so this run proved the rig can read a page and nothing else");
}

console.log(rows.join("\n"));
console.log(`\n${fails ? "FAIL " + fails : "ALL GREEN"} — ${rows.length} reads over ${LANGS.length} `
  + `languages, ${moved} rendered a value that differs from the English source, ${skips} skipped as`
  + ` a line the 227-key tier has never carried`);
process.exit(fails ? 1 : 0);
