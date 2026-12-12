/*
 * #659 — the desk nav answers before it is asked.
 *
 * Every cold desk visit of Home paid CLS 0.03914. tools/nav659.mjs named both writers
 * at 1440x900 (single shift, t=500ms, reproduced at 0.03909 with --latency=260):
 *
 *   section.hero div.container   prev[40,323,1360,432] -> cur[40,297,1360,432]   (26px up)
 *   ul#nav-menu                  prev[557,65,668,41]   -> cur[645,67,580,36]     (88px across)
 *
 * Neither is a row of links being lost. Both are the first styled frame disagreeing
 * with the settled one:
 *
 * 1. `.hero` is `min-height:calc(100svh - var(--nav-h))` and centres its content, so the
 *    hero's own height moves the words by half the difference. `:root` booted `--nav-h` at
 *    72px — a number the header has not been since before the twilio rows existed — while the
 *    real header measured 125px from the very first sample, before any script had run
 *    (nav659: `hdr=125 navh=72px` at t=385). 53px of error, 26.5px of climb. js/scroll.js's
 *    measureNav keeps the var honest *after* paint, which is exactly when it is too late.
 *    The header is two CSS-declared rows, so the boot value is derivable, not guessed:
 *    `.topnav__inner{min-height:…}` + `.topnav{border-bottom:var(--t-bw)}` + `.nav{height:…}`.
 *    Measured composition at boot (nav659, --latency=320, first row, all `navh=72px` still):
 *
 *      390  bar 53 + row 64 = 117      900   bar 45 + row 72 = 117
 *      640  bar 53 + row 64 = 117      1440  bar 45 + row 80 = 125
 *      768  bar 53 + row 72 = 125
 *
 *    The rung boundaries are the sheet's own breakpoints: 900 and 640 set `.nav{height}` and
 *    840 sets `.topnav__inner{min-height:52px}`. This file is the only place the sum is
 *    written down, so a change to either row has to come and say so here.
 *
 * 2. `.nav__drop` lays out inline until `html.js-nav` exists (css/style.css:5076/5077: the
 *    base rule is the scripting-off fallback the owner asked for — "nothing in the nav depends
 *    on JS to be reachable"), and nav.js is `defer`, so the class landed at t=460 and the About
 *    item collapsed 177x41 -> 65x36. The bar is right-anchored, so losing 88px of width slid
 *    four links across the header while the visitor watched. The fallback has to stay, which
 *    means the class has to arrive before the first frame instead of after it: js/theme.js is
 *    loaded parser-blocking in every document's head, and it is already the file that paints the
 *    theme and the frame-buster "before the first frame is painted on every page". Recording
 *    that scripting runs is the same job.
 *
 * The caret nav.js inserts beside Services (li 58x28 -> 82x36) is deliberately not gated here:
 * once the drop is out of flow from frame one, that 24px is worth ~0.0003 of CLS, and reserving
 * it would mean writing a JS-owned button into 56 documents.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "css/style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
const theme = readFileSync(path.join(root, "js/theme.js"), "utf8");

const docs = [];
(() => {
  const walk = (dir) => {
    for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.isDirectory()) { if (dir !== "node_modules" && !e.name.startsWith(".")) walk(path.join(dir, e.name)); }
      else if (e.name.endsWith(".html")) docs.push(path.join(dir, e.name));
    }
  };
  walk(".");
})();

const has = (re, why) => assert.ok(re.test(css), why);

/* The two rows as the sheet actually declares them, plus the rule token that joins them. */
const BW = Number((css.match(/--t-bw:(\d+)px/) || [])[1]);
assert.equal(BW, 1, "the utility bar's bottom rule is what makes its box 1px taller than its min-height");
has(/\.topnav\{[^}]*border-bottom:var\(--t-bw\)/, "the utility bar carries the 1px rule that is part of the header's box");
has(/\.topnav__inner\{[^}]*min-height:44px/, "the utility bar is a 44px row above the nav");
has(/@media \(max-width:840px\)\{[\s\S]*?\.topnav__inner\{min-height:52px\}/, "the utility bar grows to 52px at or under 840px");
has(/^\.nav\{height:80px\}$/m, "the main row is 80px tall");
has(/@media \(max-width:900px\)\{\.mega\{display:none\}\.nav\{height:72px\}/, "the main row condenses to 72px at or under 900px");
has(/@media \(max-width:640px\)\{[\s\S]*?\.nav\{height:64px\}/, "the main row condenses to 64px at or under 640px");

/*
 * Each rung: the widest width still inside it, the two rows in force there, and the header
 * height nav659 measured. Rungs must be declared in this order — 900, then 840, then 640 —
 * because they are equal-specificity `:root` rules and the narrowest match has to win.
 */
const RUNGS = [
  { at: null, bar: 44, row: 80, h: 125, note: "desk" },
  { at: 900, bar: 44, row: 72, h: 117, note: "drawer row" },
  { at: 840, bar: 52, row: 72, h: 125, note: "utility bar wraps to two whole lines" },
  { at: 640, bar: 52, row: 64, h: 117, note: "phone" },
];

test("every --nav-h rung equals the sum of the header rows that build it", () => {
  for (const r of RUNGS) assert.equal(r.bar + BW + r.row, r.h, `the ${r.at ?? "desk"} rung: ${r.note}`);
});

test("the boot --nav-h is the header's real height, not a stale 72px", () => {
  assert.ok(!/:root\{--nav-h:72px/.test(css), "--nav-h must not boot at 72px: no header has been that short since the twilio rows landed");
  const base = css.match(/:root\{--nav-h:(\d+)px/);
  assert.ok(base, "the base --nav-h must be declared in px, because js/scroll.js compares the var against a measured integer");
  assert.equal(Number(base[1]), 125, "the desk frame is 45 + 80");
  for (const r of RUNGS.filter((x) => x.at)) {
    const rung = css.match(new RegExp(`@media \\(max-width:${r.at}px\\)\\{\\s*:root\\{--nav-h:(\\d+)px\\}\\s*\\}`));
    assert.ok(rung, `--nav-h needs its own :root rung inside the (max-width:${r.at}px) media query — ${r.note}`);
    assert.equal(Number(rung[1]), r.h, `the (max-width:${r.at}px) rung must read ${r.h}px — ${r.note}`);
  }
  const order = RUNGS.filter((x) => x.at).map((r) => css.indexOf(`@media (max-width:${r.at}px){:root{--nav-h:${r.h}px}}`));
  assert.ok(order.every((i) => i > 0), "all three rungs must exist in the sheet");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "narrower rungs must come later in the file, or the cascade answers with the wrong width");
});

test("the hero and the rails read one --nav-h, so a fix cannot be half-applied", () => {
  has(/\.hero\{[^}]*min-height:calc\(100svh - var\(--nav-h\)\)/, "the hero still reserves the header's height from --nav-h");
  const consumers = (css.match(/var\(--nav-h[,)]/g) || []).length;
  assert.ok(consumers >= 20, `--nav-h is the single contract for everything parked under the nav (${consumers} reads found)`);
  assert.ok(!/var\(--nav-h,/.test(css),
    "a fallback inside var(--nav-h, …) is a second, hidden boot value — :root declares the var, so the fallbacks are dead numbers that lie");
});

test("js-nav is recorded before the first frame, not by the deferred nav.js", () => {
  assert.match(theme, /root\.classList\.add\("js-nav"\)/,
    "theme.js owns the pre-paint js-nav class; without it the About drop lays out inline and the bar slides 88px when nav.js arrives");
  const at = theme.indexOf('classList.add("js-nav")');
  const paint = theme.indexOf("paint();");
  assert.ok(at > -1 && paint > -1 && at < paint, "the class must be set on the same blocking path that paints the theme, before paint() runs");
  assert.match(theme, /if \(self !== top\)[\s\S]*?classList\.add\("js-nav"\)/,
    "it lands after the frame-buster, so a page refused out of an iframe never advertises a nav it will not show");
});

test("the Luggage item is in the markup, so nav.js never has to append it", () => {
  /* js/nav.js:155 writes the last nav item on every page that omits it, and the row is
     right-anchored, so a 56px li arriving at t=405 slides the whole bar. Home has carried
     the link in HTML since then, and nav.js skips the insert when it finds one — so the
     markup is the fix, and it also means a crawler sees the Luggage page from 54 documents
     instead of 3. The href must use the same prefix the page's own Contact link uses. */
  const offenders = [];
  for (const f of docs.filter((x) => /src="[^"]*js\/nav\.js/.test(readFileSync(x, "utf8")))) {
    const h = readFileSync(f, "utf8");
    const menu = h.slice(h.indexOf('id="nav-menu"'));
    const contact = (menu.match(/href="([^"]*)contact\.html"/) || [])[1] ?? "";
    if (!new RegExp(`<li><a href="${contact.replace(/\//g, "\\$&")}haul\\.html" class="nav__link">Luggage</a></li>`).test(menu)) {
      offenders.push(f);
    }
  }
  assert.deepEqual(offenders, [], "every document whose nav js/nav.js wires must declare Luggage in the row");
});

test("the pre-paint class only exists where the sheet expects it", () => {
  const navDocs = docs.filter((f) => /src="[^"]*js\/nav\.js/.test(readFileSync(f, "utf8")));
  assert.ok(navDocs.length >= 50, `the nav is written into every page — found ${navDocs.length} documents loading js/nav.js`);
  const missing = navDocs.filter((f) => {
    const head = readFileSync(f, "utf8").split("</head>")[0];
    return !/<script src="[^"]*js\/theme\.js\?v=\d+"><\/script>/.test(head);
  });
  assert.deepEqual(missing, [], "a document whose nav depends on js-nav must load theme.js parser-blocking in its head, or it keeps the shift");
});
