import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const FULL = ['zh', 'tw', 'sw', 'ru', 'pt', 'nl', 'it', 'hi', 'fr', 'es', 'de', 'ar'];

/* ------------------------------------------------------------------ *
 * tools/galcollections.py writes the gallery's prose itself: "Flyer — 10 pictures", the
 * hub's count clause, the enquiry paragraph. None of it passed through a dictionary until
 * these keys landed, so an Arabic visit showed Arabic navigation, an Arabic cookie banner
 * and English nameplates — 122 strings, on 36 pages, for the whole gallery.
 *
 * What makes this gate different from the coverage test in help-feedback.test.mjs is the
 * whitespace rule. js/translate.js looks a node up with trimKey(), and trimKey is
 * String.prototype.trim — the ENDS only. A clause wrapped across two lines in the template
 * therefore produces a key containing a newline, and no dictionary can ever hold it: the
 * lookup misses, translateRecord returns, and the English stays on the page. That is how
 * the generator wrote three of its clauses until it was collapsed, and it fails silently —
 * the page renders fine in English and the Arabic visitor sees English. So the extractor
 * below trims and does NOT collapse, which is what the other test's
 * .replace(/\s+/g, ' ') cannot catch.
 *
 * Count drift is the second thing this holds. The keys carry the numbers, so a catalog that
 * gains a tenth flyer changes "Flyer — 9 pictures" into a string no dictionary knows, and
 * the page falls back to English for exactly that collection. Failing here is the correct
 * behaviour: it says go author the new number's value in all twelve.
 * ------------------------------------------------------------------ */

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·',
  ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
const decode = (s) => s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, body) => {
  if (body[0] === '#') {
    const cp = body[1] === 'x' || body[1] === 'X'
      ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
  }
  return NAMED[body.toLowerCase()] !== undefined ? NAMED[body.toLowerCase()] : m;
});

/* Only <main>, for the reason help-feedback.test.mjs records: the nav, footer and assistant
   shell every page shares carries its own unkeyed strings, and the gallery must not be
   blamed for that debt — nor allowed to add to it. */
function mainSlice(src) {
  const body = src.split('<body')[1] || '';
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(body);
  assert.ok(main, 'no <main> found, so this gate would sweep nothing and report the gallery clean');
  return main[1]
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    // An element translate.js refuses to descend into is removed with its contents, or the
    // strings inside it are demanded as keys the translator was told not to write.
    .replace(/<[a-z]+[^>]*\bdata-i18n-off\b[^>]*>[\s\S]*?<\/[a-z]+>/gi, ' ');
}

// The exact form js/translate.js asks the dictionary about: the raw node, trimmed at the ends.
const keyOf = (raw) => decode(raw).trim();

function keyedStrings(main) {
  const out = new Set();
  for (const m of main.matchAll(/>([^<>]+)</g)) {
    const k = keyOf(m[1]);
    if (k && !/^[|·—–\-\s.]+$/.test(k)) out.add(k);
  }
  // alt is deliberately absent. The generator builds alt as an SEO composite naming the
  // product and its frame, and the site's standing rule keeps machine-facing text in
  // English; no visitor reads it in any language. See the alt boundary test below.
  for (const m of main.matchAll(/(?:placeholder|aria-label|title)="([^"]+)"/g)) {
    const k = keyOf(m[1]);
    if (k) out.add(k);
  }
  return [...out];
}

const galleryPages = readdirSync(path.join(root, 'gallery'))
  .filter((n) => n.endsWith('.html'))
  .map((n) => path.join('gallery', n))
  .filter((rel) => !/http-equiv="refresh"/.test(read(rel)));  // the renamed stub paints nothing

const NEEDS = (() => {
  const set = new Set();
  for (const rel of galleryPages) for (const k of keyedStrings(mainSlice(read(rel)))) set.add(k);
  return [...set];
})();

/* ------------------------------------------------------------------ *
 * The <title> is the one string on these pages that only a WHOLE-string key can move.
 * js/translate.js takes the page's title once (records.metaTitle), asks the dictionary for
 * that entire decoded string, and assigns it only when the answer is defined — so a page
 * whose <h1>, hero and chips all read Arabic keeps an English browser tab and an English
 * line in the search result until the full title is itself a key.
 *
 * The values were composed, not re-translated: each locale's own translation of the collection
 * name — the string that dictionary holds under the bare name and the gallery hub paints on its
 * tile — sits inside that locale's title idiom. A title authored from a different string than
 * the rest of the site reads as one collection in the tab and another on the page.
 *
 * Name, not heading, deliberately: measured across the 35 "<Name> pictures" pages x 12 locales,
 * the translated name appears in every title (35/35 in all twelve) but in the page's own <h1>
 * in only 0 to 6 of them. The heading clause was authored earlier keeping the English name
 * ("Flyer — 10 صور"), so the <h1> is NOT the reference this gate can check against. The second
 * test below holds the property that IS true, and the divergence is reported to the owner.
 *
 * Out of scope, on purpose:
 *   - gallery/sample-of-printing.html. The renamed stub never paints (it meta-refreshes) and
 *     carries no translate.js, so its shorter title is unkey-able rather than unkeyed.
 *   - og:title. translate.js's ATTRS list is placeholder/title/alt/aria-label — the content
 *     attribute of a meta tag is never offered to the dictionary, so a social card stays
 *     English exactly as the generated alt composites do. Crawlers read those, people do not.
 * ------------------------------------------------------------------ */
const EN_TAIL = ' — BrownHub design & print in Accra';
const TITLES = (() => {
  const out = [];
  for (const rel of [...galleryPages, 'gallery.html']) {
    const src = read(rel);
    if (!src.includes('translate.js')) continue;   // the stub: no translator, no localized title
    const m = /<title>([\s\S]*?)<\/title>/.exec(src);
    assert.ok(m, `${rel} carries no <title>, so this gate would sweep nothing and call the gallery titled`);
    const key = decode(m[1]).trim();
    if (!out.some((t) => t.key === key)) out.push({ rel, key });
  }
  return out;
})();

test('the gallery sweep sees the pages and the prose it claims to see', () => {
  assert.ok(galleryPages.length >= 30,
    `only ${galleryPages.length} gallery page(s) swept; the generator writes 36, so this gate is blind`);
  assert.ok(NEEDS.length >= 100,
    `the sweep found ${NEEDS.length} gallery strings; a run of tools/galcollections.py that empties ` +
    '<main> would pass the coverage test below without one real key');
  // Named so a template rewrite that silently drops a clause is caught by this gate too.
  for (const probe of [
    'Send the size, the date it is needed and whatever you already have.',
    'things the studio designs and prints in Accra',
  ]) {
    assert.ok(NEEDS.some((k) => k.includes(probe)),
      `the sweep no longer sees "${probe}", so the gallery body moved out of <main> or changed shape`);
  }
  // A clause the generator wraps across source lines becomes a key with a newline inside it,
  // which is unmatchable forever. Naming those here is what keeps the repair in the template.
  const wrapped = NEEDS.filter((k) => /\s/.test(k) && /\n/.test(k));
  assert.deepEqual(wrapped, [],
    `${wrapped.length} gallery string(s) span source lines, so their key carries a newline and no ` +
    `dictionary can ever hold them. Collapse the clause in tools/galcollections.py:\n` +
    wrapped.slice(0, 6).map((k) => `\n  ${JSON.stringify(k.replace(/\s+/g, ' ').slice(0, 72))}`).join(''));
});

test('every gallery string is keyed in the twelve full dictionaries', () => {
  const missing = [];
  for (const code of FULL) {
    const dict = JSON.parse(read(`i18n/${code}.json`));
    for (const k of NEEDS) {
      // Bare numbers, URLs, emails and a money figure carry nothing a translator renders
      // differently — the same exemption help-feedback.test.mjs argues for.
      if (!/[a-z]/i.test(k)) continue;
      if (/^https?:\/\/|^[a-z0-9._%+-]+@|^GH₵[\d,.]+$/.test(k)) continue;
      if (!(k in dict)) missing.push(`${code}: ${k.replace(/\s+/g, ' ').slice(0, 68)}`);
    }
  }
  assert.equal(missing.length, 0,
    `${missing.length} gallery string(s) are not keys in the full dictionaries — an Arabic, German ` +
    `or Chinese visit reads English for them:\n  ${missing.slice(0, 25).join('\n  ')}` +
    `${missing.length > 25 ? `\n  … ${missing.length - 25} more` : ''}`);
});

test('every gallery title is a whole-string key in the twelve full dictionaries', () => {
  assert.ok(TITLES.length >= 36,
    `only ${TITLES.length} titled gallery documents swept; there are 37 carrying translate.js, ` +
    'so the extractor went blind rather than the dictionary going empty');
  const gaps = [];
  for (const code of FULL) {
    const dict = JSON.parse(read(`i18n/${code}.json`));
    for (const { rel, key } of TITLES) {
      const v = dict[key];
      if (v === undefined) { gaps.push(`${code}  ${rel}  ${key.slice(0, 56)}`); continue; }
      if (typeof v !== 'string' || !v.trim()) { gaps.push(`${code}  ${rel}  value is empty`); continue; }
      // A key or value holding a newline can never come back from trimKey()'s lookup, and a
      // title that lost its brand token stopped being this page's title.
      if (/[\r\n]/.test(key) || /[\r\n]/.test(v)) gaps.push(`${code}  ${rel}  spans lines`);
      if (!v.includes('BrownHub')) gaps.push(`${code}  ${rel}  value lost the studio's name: ${v.slice(0, 56)}`);
    }
  }
  assert.deepEqual(gaps, [],
    `${gaps.length} gallery title(s) cannot be looked up, so their tab and search-result line ` +
    `stay English on a ${FULL.join('/')} visit:\n  ${gaps.slice(0, 18).join('\n  ')}` +
    `${gaps.length > 18 ? `\n  … ${gaps.length - 18} more` : ''}`);
});

test('a localized gallery title names the collection the way its own dictionary does', () => {
  /* The title's whole job is to say which collection this is, and the site already says that
     through the dictionary's translation of the bare collection name — the string the gallery
     hub paints on the tile. The title must contain that same string. A value authored
     independently reads as a different page in the tab than the one that opens, which is worse
     than English. The <h1> is deliberately not the reference: see the note above. */
  let checked = 0;
  const drift = [];
  for (const { rel, key } of TITLES) {
    if (!key.endsWith(EN_TAIL)) continue;                 // hub and gallery.html are authored whole
    const body = key.slice(0, -EN_TAIL.length);
    const base = body.replace(/ pictures$/, '').replace(/ picture$/, '');
    if (base === body) continue;                          // not the "<Name> picture(s)" shape
    for (const code of FULL) {
      const dict = JSON.parse(read(`i18n/${code}.json`));
      const name = dict[base];
      if (name === undefined) { drift.push(`${code}  ${rel}  the collection name is not a key: ${base}`); continue; }
      if (dict[key] === undefined) continue;              // the coverage test owns that failure
      checked++;
      if (!dict[key].includes(name)) {
        drift.push(`${code}  ${rel}  the dictionary names it "${name}" but the title reads ${JSON.stringify(dict[key].slice(0, 64))}`);
      }
    }
  }
  assert.ok(checked >= 35 * 12,
    `only ${checked} title/name pairs were compared; the pages stopped carrying the ` +
    '"<Name> pictures — …" shape this gate reads');
  assert.deepEqual(drift, [],
    `${drift.length} title(s) disagree with the site's own translation of the collection name:\n  ${drift.slice(0, 12).join('\n  ')}`);
});

test('a gallery title keeps the number its collection name carries', () => {
  const digits = (s) => (String(s).match(/\d+/g) || []).sort().join(' ');
  const off = [];
  let numbered = 0;
  for (const { key } of TITLES) {
    if (!/\d/.test(key)) continue;                        // the four VIDEO SAMPLES pages
    for (const code of FULL) {
      const v = JSON.parse(read(`i18n/${code}.json`))[key];
      if (v === undefined) continue;
      numbered++;
      if (digits(key) !== digits(v)) off.push(`\n  ${code}  ${key.slice(0, 42)} → ${String(v).slice(0, 52)}`);
    }
  }
  assert.ok(numbered >= 4 * 12, `only ${numbered} numbered titles checked`);
  assert.deepEqual(off, [],
    `${off.length} translation(s) dropped or moved a number the collection name carries:${off.join('')}`);
});

test('a gallery count keeps its figures, except where the language declines them in words', () => {
  /* The value must carry the key's numbers or the page states a count its pictures do not
     support. Order is not compared: zh and hi legitimately lead with the things phrase and
     put the pictures figure after it, and a sentence is allowed to rearrange itself. What is
     not allowed is a figure appearing or disappearing.
     Arabic is exempt from the letter of that rule, not from its purpose: 1 and 2 are rendered
     as words — صورة واحدة "one picture", صورتان "two pictures" (the dual), and the same for
     مجموعة — so the digit genuinely disappears while the quantity survives. Any other locale
     that drops a number is a translation bug, and says so. */
  const AR_NUMERAL_WORDS = /واحدة|واحد|صورتان|مجموعتان|اثنتان|اثنتين/;
  const digits = (s) => (s.match(/\d+/g) || []).slice().sort();
  const offenders = [];
  let counted = 0;
  for (const code of FULL) {
    const dict = JSON.parse(read(`i18n/${code}.json`));
    for (const k of NEEDS) {
      const inKey = digits(k);
      if (!inKey.length) continue;
      const v = dict[k];
      if (v === undefined) continue; // the coverage test owns that failure
      counted++;
      const inValue = digits(v);
      if (inValue.join(' ') === inKey.join(' ')) continue;
      if (code === 'ar' && inKey.every((d) => inValue.includes(d) || AR_NUMERAL_WORDS.test(v))) continue;
      offenders.push(`\n  ${code}  key ${JSON.stringify(k.replace(/\s+/g, ' ').slice(0, 44))} → ${inKey.join(', ')}` +
        `  value ${JSON.stringify(String(v).replace(/\s+/g, ' ').slice(0, 44))} → ${inValue.join(', ') || 'none'}`);
    }
  }
  assert.ok(counted >= 50,
    `only ${counted} count-bearing gallery keys were checked, so this gate has gone blind`);
  assert.deepEqual(offenders, [],
    `${offenders.length} translation(s) change a figure the generator counted:${offenders.join('')}`);
});

test('the generator cannot rebuild the gallery with unkeyed prose', () => {
  /* Pages are output, so holding only them to account lets the next run of the generator
     write English back over the work — which is exactly how the wrapped clauses survived a
     review cycle. A text node is what the dictionary is asked about, so the templates are
     split on their tags and each run is judged on its own, the way the DOM hands them over.
     A run that fills a @@SLOT@@ is settled by the page sweep above (it differs per page);
     a run with no slot in it is fixed prose, and must already be a key. */
  const gen = read(path.join('tools', 'galcollections.py'));
  const templates = [...gen.matchAll(/"""([\s\S]*?)"""/g)].map((m) => m[1]);
  assert.ok(templates.length >= 3,
    `only ${templates.length} template literal(s) in the generator, so it has been restructured ` +
    'away from the MAIN/HUB strings this gate reads');
  const dict = JSON.parse(read('i18n/ar.json'));
  const unmatchable = [];
  let prose = 0;
  let substituted = 0;
  for (const tpl of templates) {
    for (const m of tpl.matchAll(/<(p|h1|h2|li|a|span)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
      for (const run of m[2].split(/<[^>]*>/)) {
        const raw = keyOf(run);
        if (!/[a-z]{4}/.test(raw)) continue;
        prose++;
        if (/\n/.test(raw)) {
          unmatchable.push(`\n  wrapped clause: ${JSON.stringify(raw.replace(/\s+/g, ' ').slice(0, 66))}`);
          continue;
        }
        if (/@@[A-Z]+@@/.test(raw)) { substituted++; continue; }
        if (!(raw in dict)) unmatchable.push(`\n  template prose is not a key: ${JSON.stringify(raw.slice(0, 66))}`);
      }
    }
  }
  assert.ok(prose >= 5,
    `only ${prose} prose runs found in the generator templates — it no longer writes the copy`);
  assert.ok(substituted >= 3,
    `only ${substituted} template run(s) carry a slot, so the generator stopped substituting and ` +
    'this gate is reading fixed prose where counts used to be');
  assert.deepEqual(unmatchable, [],
    `${unmatchable.length} clause(s) in tools/galcollections.py can never be looked up ` +
    `by js/translate.js:${unmatchable.join('')}`);
});

test('the alt boundary stays declared, not silently untranslated', () => {
  /* Machine-facing text, and a deliberate exception to everything above. tools/place-branding.py
     gal_item() composes every gallery alt as
     "<item>, <category> design and print by BrownHub Studio, Accra — photo N of M".
     That string is for the image sitemap and the crawler: a visitor never reads it in any
     language, and the site's standing rule keeps machine-facing text in English. Counted
     rather than ignored, so the day someone keys the composites (or the generator changes
     their wording) this test says the boundary moved instead of going quiet.
     One gallery alt IS keyed on purpose — the install QR's description, which is a UI label
     the shell owns and the gallery merely reuses. So the rule is specific: no generated
     *composite* is keyed. Detector matches the generator's literal tail, not a word like
     "photo" that the wording around it could drop. */
  const COMPOSITE = /design and print by BrownHub Studio, Accra/i;
  const alts = new Set();
  for (const rel of galleryPages) {
    for (const m of read(rel).matchAll(/\balt="([^"]+)"/g)) {
      const k = keyOf(m[1]);
      if (k) alts.add(k);
    }
  }
  assert.ok(alts.size > 150,
    `the gallery paints ${alts.size} distinct alt strings; the generator changed their shape, ` +
    'so re-decide whether alt text is keyed and update this gate with the new count');
  const composites = [...alts].filter((k) => COMPOSITE.test(k));
  assert.ok(composites.length > 150,
    `only ${composites.length} alt strings carry the generator's composite tail, out of ` +
    `${alts.size} alts — tools/place-branding.py rewrote the alt wording, so re-decide the ` +
    'boundary and update this detector with it');
  const dict = JSON.parse(read('i18n/ar.json'));
  const keyedComposites = composites.filter((k) => k in dict);
  assert.deepEqual(keyedComposites, [],
    `${keyedComposites.length} generated alt composite(s) are keyed while the rest are not — a ` +
    `half-translated alt set. Either key all of them or none:\n  ` +
    keyedComposites.slice(0, 6).map((k) => k.slice(0, 70)).join('\n  '));
});
