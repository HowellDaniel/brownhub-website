/*
  Blink proof that the four repaired privacy paragraphs really travel.

  node tools/legalkeys694-proof.mjs [--live] [--lang=zh,tw,sw,ru,pt,nl,it,hi,fr,es,de,ar,en] [--port=auto]

  tests/legal-i18n-sync.test.mjs asks the file and the dictionary the same question, which is a
  stronger claim than the earlier suites made — but it is still a claim about text, and this repo has
  now been bitten twice by a MATCH property that reads green in a JSON compare and renders English in
  a browser: an entity the source spelled one way, a curly apostrophe, a text node split by an inline
  link. Only the real page with the real dictionary fetch answers that.

  The four paragraphs are found by their position among the document's <p> elements, counted out of
  the file on every run. They cannot be found by their English words: once the page is in Arabic there
  are no English words left to match, and a text finder would read the wrong element and still call it
  proof. The rig therefore first checks that the browser sees the same number of paragraphs the file
  has — if JS ever adds or hides one, the indexes would point somewhere else, and that must be a FAIL
  rather than a comparison of two unrelated sentences.

  Arms:
    - `en` is the negative control. It must come back byte-identical to the source line; if the rig
      "translated" English it would be inventing the result.
    - each locale must render exactly that dictionary's own value for the key, and hold still until two
      consecutive reads agree, so a value caught mid-translation cannot pass.
    - the run refuses to call itself green unless rows actually changed language.

  --live points the same anchors at https://www.brownhub283.com and reads the dictionary from the same
  URL the visitor's browser reads, so the claim is about the deployed site rather than the working
  tree; it refuses if the deployed key count differs from the commit.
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
const FULL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];
const LANGS = (ARG.lang || FULL.join(",") + ",en").split(",").filter(Boolean);
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const http0 = await import("node:http");
const https0 = await import("node:https");
const get = (url) => new Promise((res, rej) => {
  const r = (url.startsWith("https:") ? https0 : http0).get(url, (x) => {
    let b = ""; x.on("data", (d) => b += d); x.on("end", () => res(b));
  });
  r.on("error", rej); r.setTimeout(25000, () => r.destroy(new Error("timed out")));
});
let dict = (code) => JSON.parse(read(`i18n/${code}.json`));

/* The same decoding the browser applies to the source, and the same one the guard uses. */
const decode = (t) => t.replace(/&amp;/g, "&").replace(/&mdash;/g, "—").replace(/&ndash;/g, "–")
  .replace(/&times;/g, "×").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”")
  .replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").trim();

const PAGE = "privacy.html";
const OPENINGS = [
  "The contact form, the quote question in the corner",
  "The help page doubles as a feedback form",
  "Form submissions are relayed to our email by FormSubmit",
  "Email us from the address on your account",
];
const LABEL = ["what the chat keeps", "the feedback form", "who holds the data", "what gets deleted"];

/* Which section each paragraph opens, and how many paragraphs that section holds — counted out of
   the file on every run, so the anchor and the expectation cannot drift apart in silence. Counting
   every <p> in the document would be wrong: the cookie layer adds one at runtime, so the document
   order the rig computes from the file is not the document order the browser sees. Each of these
   paragraphs is a direct sibling of its own <h2>, which the translation never touches. */
const html = read(PAGE);
const targets = OPENINGS.map((head, i) => {
  const line = html.split("\n").find((l) => l.includes(head));
  const m = line && line.match(/<p>([\s\S]*)<\/p>/);
  if (!m) throw new Error(`${head.slice(0, 40)}… is not a single-line <p> on ${PAGE} any more`);
  const before = html.slice(0, html.indexOf(line));
  const h = [...before.matchAll(/<h2 id="(\d+)">/g)].pop();
  if (!h) throw new Error(`no <h2 id> precedes ${head.slice(0, 40)}…`);
  const next = html.slice(h.index + h[0].length);
  const cut = next.search(/<h2[\s>]/);
  const block = cut < 0 ? next : next.slice(0, cut);
  const ps = [...block.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((x) => decode(x[1]));
  const idx = ps.findIndex((t) => t === decode(m[1]));
  if (idx < 0) throw new Error(`${head.slice(0, 40)}… is not a paragraph of section ${h[1]}`);
  return { h2: h[1], idx, count: ps.length, key: decode(m[1]) };
});

function freePort(wanted) {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(wanted || 0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srvPort = Number(ARG.srv || 0) || await freePort(8131);
const dbgPort = Number(ARG.port || 0) || await freePort(9471);

/* --live points the same anchors and the same comparisons at the published site, so a ship can be
   proved where the reader actually reads it. On that arm the dictionary comes from the site too: the
   copy on disk stays as the control that says whether what is deployed matches what was committed. */
const LIVE = !!ARG.live;
const BASE = LIVE ? "https://www.brownhub283.com" : `http://127.0.0.1:${srvPort}`;
const server = LIVE ? null : spawn("python3", [join(ROOT, "tools", "serve-threaded.py"), String(srvPort), ROOT],
  { stdio: ["ignore", "pipe", "pipe"] });
/* A throwaway profile and an OS-chosen debug port: a fixed --remote-debugging-port is shared, so a
   headless Chrome left over from another rig answers on it and every "fresh" read comes from a
   browser that never opened this page. */
const profile = mkdtempSync(join(tmpdir(), "bhlk-profile-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new",
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
  "--window-size=1440,1200", "about:blank",
], { stdio: "ignore" });

let swept = false;
function sweep() {
  if (swept) return;
  swept = true;
  try { chrome.kill(); } catch (e) {}
  try { if (server) server.kill(); } catch (e) {}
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

const grab = (t) => `(function(){var h=document.getElementById('${t.h2}');
  if(!h)return 'NO-HEADING-${t.h2}';
  var ps=[],n=h.nextElementSibling;
  while(n&&n.tagName!=='H2'){if(n.tagName==='P')ps.push(n);n=n.nextElementSibling;}
  if(ps.length!==${t.count})return 'P-COUNT-'+ps.length+'-'+${t.count};
  return ps[${t.idx}]?ps[${t.idx}].textContent.trim():'MISSING';})()`;

if (LIVE) {
  const cache = {};
  const local = dict;
  /* Read the URL the page itself builds, rather than hard-coding one: the browser asks for
     i18n/<code>.json?v=NNN, and a live proof that fetches a different URL is a proof about a
     file nobody reads. */
  const fv = /i18n\/" \+ code \+ "\.json\?v=(\d+)/.exec(read("js/translate.js"));
  if (!fv) throw new Error("js/translate.js no longer builds the dictionary URL this rig expects");
  const DICTQ = `?v=${fv[1]}`;
  dict = async (code) => {
    if (!cache[code]) {
      const body = await get(`${BASE}/i18n/${code}.json${DICTQ}`);
      if (body.charAt(0) !== "{") throw new Error(`${BASE}/i18n/${code}.json${DICTQ} answered ${JSON.stringify(body.slice(0, 60))}, not a dictionary`);
      cache[code] = JSON.parse(body);
    }
    return cache[code];
  };
  /* If the deployed dictionary is not the one just committed, comparing the rendered page against it
     would prove the browser agrees with a stale file. Refuse instead. */
  for (const c of FULL) {
    const live = await dict(c);
    const same = Object.keys(live).length === Object.keys(local(c)).length;
    if (!same) { console.log(`REFUSED: ${BASE}/i18n/${c}.json holds ${Object.keys(live).length} keys, the commit has ${Object.keys(local(c)).length}`); process.exit(2); }
  }
  console.log(`live dictionaries at ${BASE} (fetched as ${DICTQ}) all carry the committed key count.`);
}

let fails = 0, moved = 0, english = 0;
const rows = [];

await sleep(900);
for (const lang of LANGS) {
  const t = await newTarget(`${BASE}/${PAGE}?lang=${lang}`);
  ws = new WebSocket(t.webSocketDebuggerUrl);
  ws.onmessage = onMessage;
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  await send("Runtime.enable");
  /* readyState is polled, not awaited as an event: the target starts loading the moment /json/new
     returns, so Page.loadEventFired usually fires before this socket exists. */
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (await ev("document.readyState") === "complete") { ready = true; break; }
    await sleep(250);
  }
  if (!ready) {
    fails += targets.length;
    rows.push(`${lang.toUpperCase().padEnd(3)} FAIL  the page never reached complete`);
    ws.close();
    continue;
  }
  await sleep(1800); /* the dictionary fetch and the swap run after load */

  /* One dictionary per language, taken before the rows. On --live this is the deployed file, so the
     comparison asks the published page about the published dictionary. English has no dictionary by
     design, and a language whose file cannot be read must fail its whole row set rather than quietly
     reporting every paragraph as "no key matching what the page renders". */
  let D = null;
  if (lang !== "en") {
    try {
      D = await dict(lang);
    } catch (e) {
      fails += targets.length;
      rows.push(`${lang.toUpperCase().padEnd(3)} FAIL  dictionary unread: ${e.message}`);
      ws.close();
      continue;
    }
  }

  for (let i = 0; i < targets.length; i++) {
    /* Two reads half a second apart cannot prove the text "held still" on a live page: the first
       paragraph sits above the fold, so the dictionary swap is free to land between them and read as
       motion. Poll until two consecutive reads agree, with a hard budget — a value that never settles
       still fails, so a snapshot caught mid-translation cannot pass either. */
    let seen = await ev(grab(targets[i])), stable = false, reads = 1;
    while (reads < 16) {
      await sleep(400); reads++;
      const again = await ev(grab(targets[i]));
      if (again === seen) { stable = true; break; }
      seen = again;
    }
    const who = `${lang.toUpperCase().padEnd(3)} ${LABEL[i].padEnd(19)}`;
    if (/^NO-HEADING/.test(String(seen))) {
      fails++;
      rows.push(`${who} FAIL  <h2 id="${seen.replace("NO-HEADING-", "")}"> is gone from the rendered page`);
      continue;
    }
    if (/^P-COUNT-/.test(String(seen))) {
      const [, got, want] = /P-COUNT-(\d+)-(\d+)/.exec(seen);
      fails++;
      rows.push(`${who} FAIL  section ${targets[i].h2} renders ${got} paragraphs, the file has ${want} — the anchor is pointing at a restructured page`);
      continue;
    }
    if (!stable) {
      fails++;
      rows.push(`${who} FAIL  still moving after ${reads} reads, last seen ${JSON.stringify(seen).slice(0, 70)}`);
      continue;
    }
    const src = targets[i].key;
    /* On the --live arm dict() is async, so a bare call here handed back a Promise and every
       comparison read `undefined` — the rig then refused, which is the right reaction to an
       unmeasured row but not a defect in the page. */
    const want = lang === "en" ? src : D[src];
    if (want === undefined) {
      fails++;
      rows.push(`${who} FAIL  ${lang} has no key matching what the page renders — ${JSON.stringify(src).slice(0, 70)}`);
      continue;
    }
    if (lang === "en") {
      if (seen !== src) { fails++; rows.push(`${who} FAIL  the English control moved: ${JSON.stringify(seen).slice(0, 80)}`); }
      else rows.push(`${who}  OK   control holds (English renders as authored)`);
      continue;
    }
    if (seen === src) english++;
    const ok = seen === want;
    if (!ok) fails++; else moved++;
    rows.push(`${who} ${ok ? "OK  " : "FAIL"}  ${seen.slice(0, 84)}`);
    if (!ok) rows.push(`        want ${JSON.stringify(want).slice(0, 96)}\n        got  ${JSON.stringify(seen).slice(0, 96)}`);
  }
  ws.close();
}

console.log(rows.join("\n"));
const localeRows = (LANGS.filter((l) => l !== "en").length) * targets.length;
console.log(`\n${LANGS.length} languages x ${targets.length} paragraphs — ${moved} of ${localeRows} rendered in their own language, `
  + `${english} still English, ${fails} failures.`);
if (moved === 0) { console.log("REFUSED: nothing changed language, so this run proves nothing."); fails++; }
if (english > 0) { console.log(`REFUSED: ${english} paragraph(s) still arrived in English.`); fails++; }
process.exit(fails ? 1 : 0);
