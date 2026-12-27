/*
  Google Tag Manager is a door, not a measurement: the container decides what runs, and this
  site's promise is that the door stays shut until a visitor says yes to Analytics.

  The rail was installed by tools/gtmwire692.mjs across the 54 documents that load
  js/cookies.js. These tests are the guard on that install — mostly because a container that
  loads but cannot report is the failure mode nobody notices: the script tag is present, no
  error is thrown in the page's own console that a visitor would see, and the numbers simply
  never arrive. So the content policy is checked in pairs (script-src AND the endpoint
  directives) rather than for the loader alone, which is how the Meta Pixel rail was pinned in
  tests/meta-pixel.test.mjs.

  js/gtm.js deliberately has no event bridge. GA4 hits go out on their own once the container
  loads; pushing a page-specific value into dataLayer would be a second, undocumented thing
  leaving the page, and none is asked for yet.
*/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");
const FULL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];

const consentDocs = (() => {
  const found = [];
  for (const dir of ["", "blog", "gallery"]) {
    for (const name of readdirSync(path.join(root, dir))) {
      if (!name.endsWith(".html")) continue;
      const rel = path.join(dir, name);
      if (read(rel).includes("js/cookies.js")) found.push(rel);
    }
  }
  return found;
})();

const csp = (file) =>
  (read(file).match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || null;
const directive = (policy, name) => {
  if (!policy) return null;
  const hit = policy.split(";").map((d) => d.trim()).find((d) => d.startsWith(name + " ") || d === name);
  return hit ? hit.slice(name.length).trim() : null;
};

/* Same fixture shape as tests/meta-pixel.test.mjs: every tag is defer, so this file runs at
   readyState "interactive" with js/cookies.js still unexecuted. `inline` models a script in
   <head>, which would meet a consent centre that already exists. */
function runGtm(source, { analytics, decided, asked, inline, events }) {
  const injected = [];
  const listeners = {};
  const window = {};
  const publish = () => {
    window.bhConsent = () => ({ decided, analytics: !!analytics, advertising: false });
  };
  if (asked !== false && inline) publish();
  const document = {
    readyState: inline ? "loading" : "interactive",
    head: { appendChild: (node) => injected.push(node) },
    createElement: (tag) => ({ tagName: tag }),
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
  };
  const sandbox = { window, document, console };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  if (asked !== false && !inline) publish();
  const fire = (type) => (listeners[type] || []).forEach((fn) => fn({}));
  if (events) for (const t of events) fire(t);
  else { fire("DOMContentLoaded"); fire("bhconsent"); }
  return { injected, window, fire };
}

const withId = (value) =>
  read("js/gtm.js").replace(/var CONTAINER_ID = "[^"]*";/, `var CONTAINER_ID = ${JSON.stringify(value)};`);

const yes = { analytics: true, decided: true };
const settleOnly = { events: ["DOMContentLoaded"] };

/* ---------- the loader ---------- */

test("the shipped container id is a real one, not a placeholder", () => {
  const m = read("js/gtm.js").match(/var CONTAINER_ID = "([^"]*)";/);
  assert.ok(m, "js/gtm.js has no CONTAINER_ID to configure");
  assert.match(m[1], /^GTM-[A-Z0-9]{8}$/, `"${m[1]}" is not shaped like a GTM container id`);
});

test("a container that was never configured reaches out for nothing", () => {
  for (const idle of ["", "   ", "GTM-"]) {
    const { injected } = runGtm(withId(idle), yes);
    assert.equal(injected.length, 0, `${JSON.stringify(idle)} still loaded Google's script`);
  }
});

test("only a container id is honoured, and a measurement id is refused", () => {
  // The value is pasted out of a Google UI with several lookalike ids on one screen. A
  // GA4 measurement id (G-XXXXXXXXXX) or a UA property loads a container that does not
  // exist, so the wrong field is refused rather than sent.
  for (const good of ["GTM-MDZGSJMS", "gtm-mdzgsjms", "GTM-ABCD1234", "  GTM-MDZGSJMS  "]) {
    const { injected } = runGtm(withId(good), yes);
    assert.equal(injected.length, 1, `${JSON.stringify(good)} was refused`);
    assert.equal(injected[0].src,
      "https://www.googletagmanager.com/gtm.js?id=" + good.trim().toUpperCase(),
      `${JSON.stringify(good)} produced the wrong request`);
  }
  for (const bad of ["G-1234567890", "UA-12345678-1", "AW-123456789", "GTM-123", "GTM-1234567890123",
    "https://www.googletagmanager.com/gtm.js", "dataLayer"]) {
    const { injected } = runGtm(withId(bad), yes);
    assert.equal(injected.length, 0, `${JSON.stringify(bad)} was treated as a container id`);
  }
});

/* ---------- consent ---------- */

test("only an explicit yes to Analytics opens the door", () => {
  const source = withId("GTM-MDZGSJMS");
  for (const [label, state] of [
    ["no consent centre on the page", { asked: false }],
    ["no decision yet", { decided: false, analytics: false }],
    ["analytics refused", { decided: true, analytics: false }],
  ]) {
    const { injected } = runGtm(source, state);
    assert.equal(injected.length, 0, `${label} still loaded the container`);
  }
  assert.equal(runGtm(source, { ...yes, ...settleOnly }).injected.length, 1,
    "a stored yes loaded nothing when the document settled");
  assert.equal(runGtm(source, { ...yes, inline: true, ...settleOnly }).injected.length, 1,
    "a loader placed in head waited for an event that had no answer to give");
});

test("the container loads once, not once per consent event", () => {
  const { injected, fire } = runGtm(withId("GTM-MDZGSJMS"), { decided: false, analytics: false });
  assert.equal(injected.length, 0);
  fire("bhconsent");
  fire("bhconsent");
  fire("DOMContentLoaded");
  assert.ok(injected.length <= 1, `the container was asked for ${injected.length} times`);
});

test("no script-less fallback loads the container for a visitor who could not consent", () => {
  // Same refusal recorded in js/pixel.js: a <noscript> tag would run for a visitor with
  // scripting off, and that visitor never saw the consent centre.
  for (const doc of consentDocs) {
    assert.equal(read(doc).includes("googletagmanager.com/ns.html"), false,
      `${doc} carries the noscript container fallback`);
  }
});

/* ---------- wiring ---------- */

test("every page that offers the consent centre carries the loader, and no page that does not", () => {
  assert.ok(consentDocs.length >= 50, `only ${consentDocs.length} pages offer a consent centre`);
  for (const doc of consentDocs) {
    const html = read(doc);
    assert.match(html, /<script src="(?:\.\.\/)?js\/gtm\.js\?v=\d+" defer><\/script>/,
      `${doc} lets a visitor decide about analytics but cannot act on the answer`);
    const at = html.indexOf("js/gtm.js");
    const cookieAt = html.indexOf("js/cookies.js");
    assert.ok(cookieAt > -1 && at < cookieAt,
      `${doc} runs the loader after the consent centre, so the first pass reads a stale answer`);
  }
  for (const dir of ["", "blog", "gallery"]) {
    for (const name of readdirSync(path.join(root, dir))) {
      if (!name.endsWith(".html")) continue;
      const rel = path.join(dir, name);
      if (consentDocs.includes(rel)) continue;
      assert.equal(read(rel).includes("js/gtm.js"), false,
        `${rel} loads the container but never asks the visitor for permission`);
    }
  }
});

/* A gallery page sits a directory down and loads "../js/…". A tag written for the root would
   404 there, and the page would look wired while nothing ever loaded. */
test("nested pages ask for the loader at their own depth", () => {
  let nested = 0;
  for (const doc of consentDocs) {
    const m = read(doc).match(/<script src="((?:\.\.\/)?)js\/gtm\.js\?v=\d+"/);
    assert.ok(m, `${doc} has no loader tag to read`);
    const depth = (doc.match(/\//g) || []).length;
    assert.equal(m[1], depth ? "../" : "", `${doc} asks for the loader at the wrong depth`);
    if (depth) nested++;
  }
  assert.ok(nested > 30, `only ${nested} nested pages carry the loader`);
});

test("one ledger version of the loader is asked for across the site", () => {
  const seen = new Set();
  for (const doc of consentDocs) {
    const m = read(doc).match(/<script src="(?:\.\.\/)?js\/gtm\.js\?v=(\d+)"/);
    assert.ok(m, `${doc} loads the container without a cache version`);
    seen.add(m[1]);
  }
  assert.equal(seen.size, 1, `the loader is referenced at ${seen.size} different versions`);
});

/* ---------- the content policy ---------- */

test("the policy admits the container and where its numbers go", () => {
  for (const doc of consentDocs) {
    const policy = csp(doc);
    assert.ok(policy, `${doc} has no content policy to widen`);
    assert.match(directive(policy, "script-src") || "", /https:\/\/www\.googletagmanager\.com\b/,
      `${doc} would block the container script`);
    assert.match(directive(policy, "connect-src") || "", /https:\/\/www\.googletagmanager\.com\b/,
      `${doc} would stop the container fetching its own tags`);
    assert.match(directive(policy, "connect-src") || "", /google-analytics\.com/,
      `${doc} would load the container and then silently drop every hit`);
    assert.match(directive(policy, "img-src") || "", /google-analytics\.com/,
      `${doc} would block the image transport fallback`);
  }
});

/* The whole point of a whitelist is that the container cannot simply call anywhere. Widening
   it to a host group rather than the endpoints turns the site's CSP into decoration. */
test("the policy admits the container only as far as it needs to go", () => {
  const tooWide = [/\*\.googletagmanager\.com/, /googletagmanager\.com\/\*/, /'unsafe-/,
    /\*\.googleapis\.com/, /\*\.google\.com/, /doubleclick\.net\/\*/];
  for (const doc of consentDocs) {
    const policy = csp(doc);
    for (const name of ["script-src", "connect-src", "img-src", "frame-src", "default-src"]) {
      const list = directive(policy, name) || "";
      for (const re of tooWide) {
        assert.equal(re.test(list), false, `${doc} admits ${name} wider than the container needs: ${re}`);
      }
    }
  }
});

test("a page with no consent centre never admits Google's tag hosts", () => {
  for (const dir of ["", "blog", "gallery"]) {
    for (const name of readdirSync(path.join(root, dir))) {
      if (!name.endsWith(".html")) continue;
      const rel = path.join(dir, name);
      if (consentDocs.includes(rel)) continue;
      assert.equal(/googletagmanager|google-analytics/.test(csp(rel) || ""), false,
        `${rel} admits a tag host without asking`);
    }
  }
});

test("the deploy renames the cache so a returning visitor gets the loader", () => {
  assert.match(read("sw.js").split("\n")[0], /const CACHE = "brownhub-v\d{3}";/,
    "sw.js no longer names its cache in the form every deploy renames");
});

/* ---------- the disclosure has to travel with the door ---------- */

/*
  These read the published sentence out of the file it is published in rather than restating
  it, because a copied literal drifts: the day someone reworded the paragraph the test would
  still pass against its own stale string while the dictionary held a key no element asks
  about — which renders English under a green suite. tools/gtmcopycheck692.mjs is the same
  check as a repair aid; this is the version that runs on every commit.
*/
function analyticsDesc() {
  const s = read("js/cookies.js");
  const at = s.indexOf('id: "analytics"');
  assert.ok(at > -1, "js/cookies.js no longer has an analytics category");
  const m = s.slice(at).match(/\n\s+desc: "((?:[^"\\\n]|\\.)*)"/);
  assert.ok(m, "the analytics desc is not a single-line literal, so translate.js cannot key it");
  return m[1];
}

/* the exact form js/translate.js asks the dictionary about: one text node, trimmed */
function paragraph(file, needle) {
  const hits = [...read(file).matchAll(/<p>([\s\S]*?)<\/p>/g)]
    .map((m) => m[1].trim()).filter((t) => t.includes(needle));
  assert.equal(hits.length, 1, `${file}: "${needle}" matched ${hits.length} paragraphs, want exactly 1`);
  assert.equal(hits[0].includes("<"), false,
    `${file}: the paragraph holds inline markup — an <a> splits the text node and orphans the translation`);
  return hits[0];
}

test("the consent centre names Google Tag Manager, and all twelve say it too", () => {
  const desc = analyticsDesc();
  assert.ok(desc.includes("Google Tag Manager"), "the Analytics category does not name the Google script");
  assert.match(desc, /IP/, "the consent centre still hides that Google sees the IP address");
  for (const code of FULL) {
    const dict = JSON.parse(read(`i18n/${code}.json`));
    assert.ok(dict[desc], `${code} has no translation for the analytics description`);
    assert.match(dict[desc], /Google Tag Manager|Google 标签管理器/,
      `${code} translates the description without naming what runs`);
  }
});

test("the privacy page discloses the Google cookie and the IP address", () => {
  for (const file of ["privacy.html", "security.html"]) {
    assert.ok(read(file).includes("Google Tag Manager") || file === "security.html",
      `${file} dropped the container name`);
  }
  const visits = paragraph("privacy.html", "the studio counts its own page reads");
  assert.ok(visits.includes("Google Tag Manager"), "Counting visits does not say the Google script runs");
  assert.match(visits, /IP address/, "Counting visits still implies no IP is collected");
  const storage = paragraph("privacy.html", "This site saves a few small things");
  assert.match(storage, /belongs to Google|Google rather/, "the storage list never mentions Google's cookie");
  for (const [name, key] of [["Counting visits", visits], ["Storage on your device", storage]]) {
    for (const code of FULL) {
      const dict = JSON.parse(read(`i18n/${code}.json`));
      assert.ok(dict[key], `${code} has no translation for the privacy ${name} paragraph`);
    }
  }
});

test("the security page no longer claims a complete list", () => {
  const kept = paragraph("security.html", "Allowing Analytics adds Google");
  assert.ok(kept.includes("Google"), "the device list does not name the new storage");
  for (const code of FULL) {
    const dict = JSON.parse(read(`i18n/${code}.json`));
    assert.ok(dict[kept], `${code} has no translation for the device-storage paragraph`);
  }
});

/*
  Three sentences this site used to publish, each true until a consent-gated Google script
  joined the Analytics category. If one survives anywhere — a source file, or worse a
  dictionary key nobody renders — a visitor can be told the count is ours alone while Google
  is writing a cookie.
*/
test("no retired promise survives in a source file or a dictionary key", () => {
  const retired = [
    "not another company's",
    "That is the whole list",
    "the counter does not run on a refusal",
  ];
  for (const phrase of retired) {
    for (const file of ["js/cookies.js", "privacy.html", "security.html"]) {
      assert.equal(read(file).includes(phrase), false, `${file} still publishes "${phrase}"`);
    }
    for (const code of FULL) {
      const hits = Object.keys(JSON.parse(read(`i18n/${code}.json`))).filter((k) => k.includes(phrase));
      assert.equal(hits.length, 0, `${code} still keys the retired claim "${phrase}"`);
    }
  }
});

/*
  A deep review read the widened help.html policy as a removed one. Nothing was lost, but the
  suite could not have said so: tests/chat-media.test.mjs only checks pages that host the
  assistant, and nothing anywhere counted policies per document. This is the removal detector
  that gap left open — the check that makes "the meta is still there, just wider" a fact the
  suite holds rather than a claim in a commit message.
*/
test("every document that states a policy states exactly one", () => {
  /*
    google6f29a84dcee68241.html is the Search Console verification file and must stay byte-exact.
    haul.html has never carried a policy; naming it here is the disclosure, not the fix, and it
    is the page that would otherwise pass this test by being absent from it.
  */
  const NO_POLICY = ["google6f29a84dcee68241.html", "haul.html"];
  /* .gitignore:21 — the page never reaches the remote, so GitHub Pages never serves it. */
  const NOT_SHIPPED = ["nexus-lab.html"];
  const docs = [];
  const walk = (dir) => {
    for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name));
      else if (e.name.endsWith(".html") && !NOT_SHIPPED.includes(e.name)) docs.push(path.join(dir, e.name));
    }
  };
  walk(".");
  assert.equal(docs.length, 59, `${docs.length} documents swept; the site has 59`);
  for (const rel of docs) {
    const hits = (read(rel).match(/<meta http-equiv="Content-Security-Policy"/g) || []).length;
    if (NO_POLICY.includes(rel)) {
      assert.equal(hits, 0, `${rel} is listed as policy-free but now carries ${hits}`);
      continue;
    }
    assert.equal(hits, 1, `${rel} carries ${hits} policies; a page must state one, and sw.js adds none`);
  }
});
