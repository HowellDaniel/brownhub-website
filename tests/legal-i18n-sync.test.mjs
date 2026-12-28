/*
  The privacy page is the one document on this site where an untranslated paragraph is not a
  cosmetic miss. Four of its paragraphs are currently English-only for every reader who picked
  another language, and none of the existing suites saw it: the keys exist, the values exist, the
  dictionaries are all the same length — the page was simply edited afterwards and the key was
  left behind holding the old sentence.

  That is a MATCH property, and it fails silently. translate.js looks a text node up by its
  trimmed text, so a key that disagrees with the page by one clause renders English mid-document
  while every dictionary file still validates. The only guard that catches it is the one that asks
  the published page and the published dictionary the same question.

  Scope: the five documents a visitor reads before deciding to trust the studio. Other pages build
  their prose through js/*.js and data/*.json, where the string a reader sees is not a text node in
  the HTML at all, so asking this question there would report a defect that does not exist.
*/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");
const FULL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];
const PAGES = ["privacy.html", "security.html", "legal.html", "help.html", "contact.html"];

const dicts = {};
for (const code of FULL) dicts[code] = JSON.parse(read(`i18n/${code}.json`));

/* Entities are decoded before matching because translate.js reads textContent: by then the browser
   has already turned &mdash; into an em dash. A paragraph that "disagrees" only in how the source
   spelled a dash is not a defect — page and dictionary already agree, and claiming otherwise would
   send every future edit of these pages chasing a key that was never broken. */
const decode = (t) => t.replace(/&amp;/g, "&").replace(/&mdash;/g, "—").replace(/&ndash;/g, "–")
  .replace(/&times;/g, "×").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”")
  .replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").trim();

/* Only paragraphs that live on one source line and hold no inline markup. Both conditions are
   the ones translate.js keys on: it reads a text node and trims it without collapsing whitespace,
   so a paragraph wrapped across lines, or split by an <a>, is a different key entirely. */
function plainParagraphs(file) {
  return read(file)
    .split("\n")
    .map((l) => (l.match(/<p>([^<]*)<\/p>/) || [])[1])
    .filter(Boolean)
    .map(decode)
    .filter((t) => t.length > 24);
}

const P = PAGES.flatMap((f) => plainParagraphs(f).map((t) => [f, t]));

test("the support pages hold paragraphs to check at all", () => {
  // If this collapses to a handful of rows the extractor broke, and the next two tests would pass
  // by asking nothing.
  assert.ok(P.length > 40, `only ${P.length} plain paragraphs found across ${PAGES.length} pages`);
});

test("every plain paragraph on the support pages is keyed in all twelve dictionaries", () => {
  for (const [file, text] of P) {
    for (const code of FULL) {
      assert.ok(dicts[code][text],
        `${file}: this paragraph is not a key in ${code}, so it renders English —\n  ${text.slice(0, 160)}`);
      assert.notEqual(dicts[code][text], text,
        `${file}: ${code} holds the English sentence as its own translation`);
    }
  }
});

test("no retired sentence is left holding a translation", () => {
  /* The drift signature: an old key that opens exactly like the current paragraph but is not it.
     Leaving one behind is how a paragraph ends up translated twice, with the stale copy winning
     nothing and hiding the fact that the live text was never keyed. */
  for (const [file, text] of P) {
    const head = text.slice(0, 40);
    if (head.length < 40) continue;
    for (const code of FULL) {
      const share = Object.keys(dicts[code]).filter((k) => k.slice(0, 40) === head && k !== text);
      assert.deepEqual(share, [],
        `${file}: ${code} still keys a retired version of this paragraph —\n  live: ${text.slice(0, 120)}\n  stale: ${share[0] ? share[0].slice(0, 120) : ""}`);
    }
  }
});
