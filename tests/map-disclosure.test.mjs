/*
  Two pages show where the studio works, and the picture there is not ours to serve: it is a
  Google Maps frame, which means the visitor's own browser sends the request to Google. Every
  other company a visitor touches is named in privacy.html §4 and security.html §10, so the map
  was the one hole in an otherwise complete list — and unlike the tag container, no consent
  choice closes it.

  Same discipline as tests/gtm-consent.test.mjs: the sentences are read out of the files that
  publish them rather than restated here. A copied literal passes forever against its own stale
  text while the rendered page says something else, and then the dictionary holds a key no
  element asks about — which renders English under a green suite.
*/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");
const FULL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];

const docs = [];
const walk = (dir) => {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    if (e.isDirectory()) walk(path.join(dir, e.name));
    else if (e.name.endsWith(".html")) docs.push(path.join(dir, e.name));
  }
};
walk(".");

/* The exact form js/translate.js asks the dictionary about: one whole text node, trimmed.
   An inline <a> would split the node and orphan the paragraph's translation. */
function paragraph(file, needle) {
  const hits = [...read(file).matchAll(/<p>([\s\S]*?)<\/p>/g)]
    .map((m) => m[1].trim()).filter((t) => t.includes(needle));
  assert.equal(hits.length, 1, `${file}: "${needle}" matched ${hits.length} paragraphs, want exactly 1`);
  assert.equal(hits[0].includes("<"), false,
    `${file}: the paragraph holds inline markup — an <a> splits the text node and orphans the translation`);
  return hits[0];
}

const MAP = "The map on the contact page and the help page comes from Google Maps";
const THIRD = "Google Maps draws the location on the contact page and the help page";

/* ---------- the facts the two sentences claim ---------- */

test("the map frame is on exactly the two pages the disclosure names", () => {
  const withMap = docs.filter((d) => /<iframe[^>]*google\.com\/maps\?/.test(read(d))).sort();
  assert.deepEqual(withMap, ["contact.html", "help.html"],
    "the disclosure says the contact page and the help page; the frames are elsewhere");
});

test("no script decides whether the map loads, so the disclosure cannot promise a gate", () => {
  const js = [];
  const walkJs = (dir) => {
    for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.isDirectory()) walkJs(path.join(dir, e.name));
      else if (e.name.endsWith(".js")) js.push(path.join(dir, e.name));
    }
  };
  walkJs("js");
  const gated = js.filter((f) => /google\.com\/maps/.test(read(f)));
  assert.deepEqual(gated, [], `these scripts reach the map host: ${gated.join(", ")}`);
  for (const d of ["contact.html", "help.html"]) {
    const at = read(d).search(/<iframe[^>]*google\.com\/maps\?/);
    assert.ok(at > -1, `${d} no longer carries the frame`);
    assert.equal(read(d).lastIndexOf("<template", at) > -1, false,
      `${d} parks the frame in a template, so the sentence about it loading is wrong`);
  }
});

/* ---------- the disclosure itself ---------- */

test("privacy.html tells the reader Google sees the IP behind the map", () => {
  const p = paragraph("privacy.html", MAP);
  assert.ok(p.includes("Google Maps"), "the sentence does not name the service");
  assert.match(p, /IP/, "the request to Google is still described without the IP address");
  assert.match(p, /whether or not you allowed/, "the map is implied to follow the Analytics choice, and it does not");
  assert.match(p, /not part of that choice|not gated/, "the sentence never says the consent centre leaves the map alone");
});

test("security.html adds Google Maps to the list of parties a visitor deals with", () => {
  const p = paragraph("security.html", THIRD);
  assert.ok(p.includes("Google Maps"), "the third-party list does not name the map");
  assert.match(p, /IP/, "Google is listed without what the frame hands it");
  assert.match(p, /your browser asks Google/, "it is still implied that the studio fetches the map");
  assert.match(p, /not part of your cookie choices|refusal/, "the cookie choice is implied to gate the map");
});

test("each page states the map once", () => {
  for (const file of ["privacy.html", "security.html"]) {
    const hits = [...read(file).matchAll(/<p>([\s\S]*?)<\/p>/g)]
      .map((m) => m[1]).filter((t) => t.includes("Google Maps"));
    assert.equal(hits.length, 1, `${file} carries the Google Maps sentence ${hits.length} times`);
  }
});

/* ---------- the sentences have to travel ---------- */

test("all twelve full dictionaries translate both sentences", () => {
  for (const [name, file, needle] of [["privacy", "privacy.html", MAP], ["security", "security.html", THIRD]]) {
    const text = paragraph(file, needle);
    for (const code of FULL) {
      const dict = JSON.parse(read(`i18n/${code}.json`));
      assert.ok(dict[text], `${code} has no key for the ${name} map sentence`);
      const value = dict[text];
      assert.notEqual(value, text, `${code} leaves the ${name} map sentence in English`);
      assert.ok(value.includes("Google"), `${code} translates the sentence without naming Google`);
    }
  }
});

test("a tier dictionary carries neither half of the new keys", () => {
  /* Tier 2 dictionaries hold a short subset; a sentence added to some of them and not others
     means a reader in those languages sees the disclosure in English on one page and translated
     on the next. */
  for (const file of readdirSync(path.join(root, "i18n"))) {
    if (!file.endsWith(".json")) continue;
    const code = file.replace(".json", "");
    const dict = JSON.parse(read(`i18n/${file}`));
    const has = Object.keys(dict).some((k) => k.includes("comes from Google Maps") || k.includes("Google Maps draws"));
    assert.equal(has, FULL.includes(code),
      `${code} ${has ? "does" : "does not"} carry the map sentences; only the twelve full dictionaries should`);
  }
});

test("the dictionaries move under a cache version of their own", () => {
  // sw.js serves i18n/*.json cache-first, so a key added today is invisible to a returning
  // visitor unless the fetch URL changes with it. Pinned as a literal for the same reason the
  // doc-facing translate.js?v= is: a silent miss looks exactly like a working site.
  const m = read("js/translate.js").match(/i18n\/" \+ code \+ "\.json\?v=(\d+)/);
  assert.ok(m, "translate.js no longer busts its dictionary fetch with ?v=");
  assert.equal(m[1], "131",
    "the map sentences are new dictionary content, so the fetch must ask for them under a new ?v=");
});
