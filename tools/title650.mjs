/*
  Blink proof for #650: the gallery's browser-tab title really changes language.

  node tools/title650.mjs [--lang=ar,de,zh,tw,en] [--pages=all|4] [--port=auto] [--srv=auto]
                          [--out=/tmp/bh650] [--shot=0]

  Why an engine and not a dictionary read. js/translate.js can only move a <title> when the
  WHOLE decoded string is itself a key (translate.js:143), so the property under test is
  "does the tab read Arabic" — and a JSON file cannot answer that. tests/gallery-i18n.test.mjs
  already proves the keys exist and agree with the site's own name strings; this rig proves the
  assignment happens at runtime, on the real page, with the real fetch.

  Three arms, because a single green number proves nothing on its own:
    - `en` never asked to change: if the rig "translated" English into Arabic, the measurement
      would be inventing the result. English must come back byte-identical to the file.
    - the requested locale: the title must equal the dictionary's own value for the page's
      English title, and must contain the collection name that same dictionary holds.
    - og:title in the same run: deliberately NOT keyed (translate.js's ATTRS list never offers
      a meta tag's content to the dictionary). It must stay English while the tab turns Arabic.
      That is the negative control inside the same page load — a title flip that also moved
      og:title would mean something else rewrote the tab.

  Ports are chosen free, not fixed: a hardcoded --remote-debugging-port is shared with any
  headless Chrome left over from an earlier rig, and the stale one answers first, so the run
  measures a page that was never loaded.
*/
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ARG = {};
for (const a of process.argv.slice(2)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  if (m) ARG[m[1]] = m[2] === undefined ? true : m[2];
}
const LANGS = (ARG.lang || "ar,de,zh,tw,en").split(",").filter(Boolean);
const PORT = Number(ARG.port || 0);
const SRV = Number(ARG.srv || 0);
const ALL = ARG.pages === "all";
const SHOT = ARG.shot === "1";
const OUT = ARG.out || "/tmp/bh650";

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·",
  ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
const decode = (s) => s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, b) => {
  if (b[0] === "#") {
    const cp = b[1] === "x" || b[1] === "X" ? parseInt(b.slice(2), 16) : parseInt(b.slice(1), 10);
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
  }
  return NAMED[b.toLowerCase()] !== undefined ? NAMED[b.toLowerCase()] : m;
});
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

/* The stub meta-refreshes and carries no translator, so it is not a page a title could move. */
const galleryPages = readdirSync(join(ROOT, "gallery"))
  .filter((n) => n.endsWith(".html"))
  .map((n) => "gallery/" + n)
  .filter((rel) => !/http-equiv="refresh"/.test(read(rel)));

// A spread that covers every title shape the generator writes: the "<Name> pictures" pages,
// the four digit-bearing VIDEO SAMPLES pages, the hub, and the wall itself.
const chosen = ALL
  ? [...galleryPages, "gallery.html"]
  : ["gallery/flyer.html", "gallery/samples-of-our-print-out-3.html", "gallery/gold-perspex.html",
     "gallery/index.html", "gallery.html"];

const TARGETS = chosen.map((rel) => {
  const src = read(rel);
  const t = /<title>([\s\S]*?)<\/title>/.exec(src);
  return { rel, en: decode(t[1]).trim(), hasTranslator: src.includes("translate.js") };
}).filter((t) => t.hasTranslator);

function freePort(wanted) {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(wanted || 0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srvPort = SRV || await freePort(8123);
const dbgPort = PORT || await freePort(9461);

const server = spawn("python3", [join(ROOT, "tools", "serve-threaded.py"), String(srvPort), ROOT],
  { stdio: ["ignore", "pipe", "pipe"] });
let serverLog = "";
server.stdout.on("data", (d) => { serverLog += d; });
server.stderr.on("data", (d) => { serverLog += d; });

const profile = mkdtempSync(join(tmpdir(), "bh650-profile-"));
if (SHOT) mkdirSync(OUT, { recursive: true });
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new",
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
  "--window-size=1440,1000", "about:blank",
], { stdio: "ignore" });

async function cleanup(code) {
  try { ws && ws.close(); } catch (e) {}
  chrome.kill();
  server.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); }
  catch (e) { console.log("left a temp profile behind: " + profile); }
  process.exit(code);
}

let ws, nextId = 0;
const pending = new Map();
const waits = [];
function fire(method, m) {
  for (const w of waits.slice()) {
    if (w.method === method) { waits.splice(waits.indexOf(w), 1); w.resolve(m); }
  }
}
function onMessage(ev) {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const w = pending.get(m.id); pending.delete(m.id);
    m.error ? w.reject(new Error(m.method + ": " + m.error.message)) : w.resolve(m.result);
    return;
  }
  fire(m.method, m);
}
function send(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
async function ev(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true });
  if (r.exceptionDetails) {
    throw new Error("page threw " + JSON.stringify(r.exceptionDetails.exception &&
      r.exceptionDetails.exception.description));
  }
  return r.result.value;
}

const MEASURE = `JSON.stringify({
  title: document.title,
  h1: (document.querySelector("main h1") || document.querySelector("h1") || {}).textContent || "",
  og: (document.querySelector('meta[property="og:title"]') || {}).content || "",
  dir: document.documentElement.getAttribute("dir") || "",
  lang: localStorage.getItem("brownhub-lang") || "",
  dict: performance.getEntriesByType("resource")
    .filter(function (r) { return /i18n\\/[a-z]{2}\\.json/.test(r.name); })
    .map(function (r) { return r.name.split("/").pop() + " status=" + r.responseStatus; }),
});`;

async function main() {
  let list = [];
  for (let i = 0; i < 160; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${dbgPort}/json/list`);
      if (r.ok) { list = await r.json(); if (list.some((t) => t.type === "page")) break; }
    } catch (e) { /* Chrome still booting */ }
    await sleep(250);
  }
  const page = list.find((t) => t.type === "page");
  if (!page) throw new Error("no page target; server said: " + serverLog.slice(0, 200));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  ws.onmessage = onMessage;
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("ws failed")); });
  await send("Page.enable");
  await send("Runtime.enable");

  const rows = [];
  const failures = [];
  for (const lang of LANGS) {
    for (const t of TARGETS) {
      const url = `http://127.0.0.1:${srvPort}/${t.rel}?lang=${lang}`;
      // The remembered locale outranks nothing but the address, and a previous page in this
      // same profile would otherwise speak through the run being measured.
      await send("Page.navigate", { url: "about:blank" });
      await once("Page.javascriptDialogOpening", 50).catch(() => {});
      await send("Page.navigate", { url });
      let m = null;
      for (let i = 0; i < 80; i++) {
        await sleep(120);
        m = JSON.parse(await ev(MEASURE));
        if (lang === "en" ? m.title === t.en : m.title !== t.en) break;
      }
      // English has no dictionary file: the page is already the source string.
      const dict = lang === "en" ? {} : JSON.parse(read(`i18n/${lang}.json`));
      const want = lang === "en" ? t.en : dict[t.en];
      const body = t.en.replace(/ — BrownHub.*$/, "");
      const base = body.replace(/ pictures$/, "").replace(/ picture$/, "");
      const named = base === body ? null : (dict[base] ?? base);   // the site's own name string
      const heading = m.h1.trim();
      const h1Names = named ? heading.includes(named) : null;      // observed, not asserted
      const digits = (s) => (String(s).match(/\d+/g) || []).sort().join(" ");
      const problems = [];
      if (want === undefined) problems.push(`no key "${t.en.slice(0, 48)}" in ${lang}.json`);
      else if (m.title !== want) problems.push(`tab reads ${JSON.stringify(m.title.slice(0, 64))}, dictionary says ${JSON.stringify(String(want).slice(0, 64))}`);
      if (lang === "en" && m.title !== t.en) problems.push("the English arm moved the title");
      if (lang !== "en" && m.title === t.en) problems.push("the title never left English");
      // The name must be the string the site itself uses for this collection, painted by the
      // engine. The <h1> is not the reference: its clause was authored keeping the English name,
      // so heading agreement is counted below and reported rather than demanded.
      if (lang !== "en" && named && !m.title.includes(named)) {
        problems.push(`title omits the site's own name for the collection: ${JSON.stringify(named)}`);
      }
      if (/\d/.test(t.en) && digits(t.en) !== digits(m.title)) {
        problems.push(`title lost a number: ${digits(t.en)} → ${digits(m.title) || "none"}`);
      }
      if (!m.og || decode(m.og).trim() !== t.en) {
        problems.push(`og:title was expected to stay English and reads ${JSON.stringify(m.og.slice(0, 48))}`);
      }
      // The control arm must not fetch a dictionary at all; every other arm must.
      if (lang !== "en" && !m.dict.length) problems.push("no i18n dictionary was ever fetched");
      if (lang === "en" && m.dict.length) problems.push("the English arm fetched " + m.dict.join(","));
      rows.push({ lang, rel: t.rel, title: m.title, h1: heading, h1Names, name: named, og: m.og,
        dir: m.dir, pref: m.lang, dict: m.dict.join(","), ok: problems.length === 0, problems });
      if (problems.length) failures.push(`${lang} ${t.rel}: ${problems.join(" | ")}`);
      if (SHOT) {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        writeFileSync(join(OUT, `title-${lang}-${t.rel.replace(/[^\w.-]/g, "_")}.png`),
          Buffer.from(shot.data, "base64"));
      }
      console.log(`${problems.length ? "FAIL" : "ok  "} ${lang.padEnd(3)} ${t.rel.padEnd(46)} ` +
        `${m.dir || "-"}  ${m.title.slice(0, 74)}`);
    }
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "title650.json"), JSON.stringify(rows, null, 1));
  /* Recorded, not asserted: how often the page's own <h1> uses the same name string the title
     and the gallery hub tile use. A low count is the heading clause keeping the English name. */
  const report = {};
  for (const r of rows) {
    if (r.h1Names === null || r.h1Names === undefined) continue;
    report[r.lang] = report[r.lang] || { names: 0, total: 0 };
    report[r.lang].total++;
    if (r.h1Names) report[r.lang].names++;
  }
  for (const [code, v] of Object.entries(report)) {
    console.log(`h1 uses the translated name: ${code} ${v.names}/${v.total}`);
  }
  console.log(`\narms: ${LANGS.join(",")} · pages: ${TARGETS.length} · runs: ${rows.length}`);
  console.log(`server 127.0.0.1:${srvPort} · detail ${join(OUT, "title650.json")}`);
  if (failures.length) {
    console.log(`\n${failures.length} FAILED:\n  ` + failures.join("\n  "));
    await cleanup(1);
  }
  console.log("\nevery title arm passed");
  await cleanup(0);
}

function once(method, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    waits.push({ method, resolve: (m) => { clearTimeout(timer); resolve(m); } });
  });
}

main().catch(async (e) => {
  console.log("rig failed: " + e.message);
  if (serverLog) console.log("server: " + serverLog.slice(0, 300));
  await cleanup(2);
});
