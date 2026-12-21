/*
 * The nav answers for its height before it is asked — and since 2026-12-21 it does that in
 * two different shapes, so there are two numbers to keep honest instead of one.
 *
 * Origin (#659): every cold desk visit of Home paid CLS 0.03914. tools/nav659.mjs named both
 * writers at 1440x900 (single shift, t=500ms, reproduced at 0.03909 with --latency=260):
 *
 *   section.hero div.container   prev[40,323,1360,432] -> cur[40,297,1360,432]   (26px up)
 *   ul#nav-menu                  prev[557,65,668,41]   -> cur[645,67,580,36]     (88px across)
 *
 * Neither is a row of links being lost. Both are the first styled frame disagreeing with the
 * settled one. `.hero` is `min-height:calc(100svh - var(--nav-h))` and centres its content, so
 * the hero moves by half the difference between the boot --nav-h and the header that actually
 * paints. js/scroll.js's measureNav keeps the var honest *after* paint, which is exactly when
 * it is too late. Boot `--nav-h` therefore has to be derivable from the sheet's own rules, and
 * this file is the place that derivation is written down.
 *
 * The island layer (tools/islandnav.py, owner ruling 2026-12-21) deleted the utility band out
 * of 54 documents, so the old sum — bar 45 + 1px rule + row — no longer describes anything
 * those pages render. Two regimes remain, and they are separated by specificity rather than by
 * file order: `html.is-island` (0,1,1) out-ranks `:root` (0,1,0) at every width.
 *
 *   island  54 docs. 104px = pill top 24 + pill 60 + the 20px the pill leaves below it;
 *           80px at ≤1199 where the drawer takes the links (12 + 56 + 12).
 *   legacy  nexus-lab only. It has no `.topnav` band either any more, so its header is the nav
 *           row alone, and `:root` must boot the row's own height. Measured on nexus-lab
 *           (tools/nav659.mjs, rest state): 1440→80, 1000→80, 800→72, 600→64, 390→64. The value
 *           this file used to require, 125, cost nexus-lab 0.00819 of boot CLS with no pointer
 *           on the page at all: 45px reserved for a band that was gone.
 *
 * The second writer is unchanged: `.nav__drop` lays out inline until `html.js-nav` exists
 * (css/style.css:5076/5077 are the scripting-off fallback the owner asked for — "nothing in the
 * nav depends on JS to be reachable"), and nav.js is `defer`, so the class landed at t=460 and
 * the bar slid. js/theme.js is parser-blocking in every head, so it records the class pre-paint.
 *
 * The mark's halo is pinned here for the same reason the height is: the island pill is
 * `width:max-content`, so anything that arrives inside it late — the brand span js/main.js used
 * to append, a ring that took part in layout — moves the whole header sideways.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "css/style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
const theme = readFileSync(path.join(root, "js/theme.js"), "utf8");
const main = readFileSync(path.join(root, "js/main.js"), "utf8");

const docs = [];
(() => {
  const walk = (dir) => {
    for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.isDirectory()) { if (dir !== "node_modules" && !e.name.startsWith(".")) walk(path.join(dir, e.name)); }
      else if (e.name.endsWith(".html")) docs.push(path.join(root, dir, e.name));
    }
  };
  walk(".");
})();

const read = (f) => readFileSync(f, "utf8");
const has = (re, why) => assert.ok(re.test(css), why);
const rule = (sel) => css.split("\n").filter((l) => l.trim().startsWith(sel));

const ISLAND = docs.filter((f) => /<div class="nav__island">/.test(read(f)));
const NAV_DOCS = docs.filter((f) => /src="[^"]*js\/nav\.js/.test(read(f)));

/* ---------------------------------------------------------------- legacy --nav-h ---------- */

test("the legacy boot --nav-h is the nav row, because nexus-lab has no band above it", () => {
  /* Rungs must be declared widest-first: they are equal-specificity `:root` rules, so the
     narrowest match has to be the last one the cascade sees. */
  const RUNGS = [
    { at: null, row: 80, note: "desk" },
    { at: 900, row: 72, note: "drawer row" },
    { at: 640, row: 64, note: "phone" },
  ];
  const base = css.match(/:root\{--nav-h:(\d+)px/);
  assert.ok(base, "the base --nav-h must be declared in px: js/scroll.js compares the var against a measured integer");
  assert.ok(!/:root\{--nav-h:125px/.test(css), "125px counted a utility band that no document renders any more");
  for (const r of RUNGS) {
    const where = r.at ? new RegExp(`@media \\(max-width:${r.at}px\\)\\{\\s*:root\\{--nav-h:(\\d+)px\\}\\s*\\}`) : /:root\{--nav-h:(\d+)px/;
    const rung = css.match(where);
    assert.ok(rung, `--nav-h needs its :root rung ${r.at ? `inside (max-width:${r.at}px) ` : "as the base"}— ${r.note}`);
    assert.equal(Number(rung[1]), r.row, `the ${r.at ?? "desk"} rung must read ${r.row}px — ${r.note}`);
    const rowRule = r.at
      ? new RegExp(`@media \\(max-width:${r.at}px\\)\\{[\\s\\S]*?\\.nav\\{height:${r.row}px\\}`)
      : new RegExp(`^\\.nav\\{height:${r.row}px\\}$`, "m");
    has(rowRule, `the same rung's .nav{height} must say ${r.row}px, or boot --nav-h and the measured header disagree`);
  }
  const order = RUNGS.filter((x) => x.at).map((r) => css.indexOf(`@media (max-width:${r.at}px){:root{--nav-h:${r.row}px}}`));
  assert.ok(order.every((i) => i > 0), "both narrow rungs must exist in the sheet");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "narrower rungs must come later in the file, or the cascade answers with the wrong width");
  assert.ok(!/@media \(max-width:840px\)\{\s*:root\{--nav-h/.test(css), "the 840 rung only existed to grow the utility band, which is gone");
});

/* ----------------------------------------------------------------- island --nav-h --------- */

test("the island pill owns its stage height at every scroll position", () => {
  has(/^html\.is-island\{--nav-h:104px\}$/m, "the island boots --nav-h at the pill's real desk box");
  has(/@media \(max-width:1199px\)\{html\.is-island\{--nav-h:80px\}\}/, "the island drops to the drawer box at or under 1199px");
  assert.equal(24 + 60 + 20, 104, "desk 104 = .nav__island top:24 + pill height:60 + the 20px left below it");
  assert.equal(12 + 56 + 12, 80, "drawer 80 = top:12 + min-height:56 + bottom:12");
  has(/^html\.is-island \.site-header \.nav\{position:relative;height:104px;min-height:0;max-width:none;gap:0;margin:0;padding:0;pointer-events:none\}$/m,
    "the island must set its stage height with .site-header in the selector: css/style.css:600 condenses the row on scroll at 0,3,0, which out-ranks a 0,2,1 island rule and used to shrink the stage mid-scroll");
  has(/@media \(max-width:1199px\)\{\s*\n?\s*html\.is-island \.site-header \.nav\{height:80px\}/,
    "the ≤1199 stage rung must be inside the same media query as the pill's own 56px box");
  has(/^html\.is-island \.site-header\{background:none;border-bottom:0;backdrop-filter:none;-webkit-backdrop-filter:none;box-shadow:none\}$/m,
    "the header band contributes nothing to the island's box, so 104 is the whole number");
});

test("the utility band is gone from every document, not just from the CSS", () => {
  assert.deepEqual(docs.filter((f) => /class="topnav"/.test(read(f))), [],
    "a page still carrying the utility band reserves --nav-h twice: the island layer puts language and the account item in the rail instead");
  assert.deepEqual(docs.filter((f) => /id="topnav-slot"/.test(read(f))), [],
    "js/accounts.js renders the account item into #topnav-slot when it finds one and into #nav-menu otherwise — both means the item twice");
  const bands = docs.filter((f) => /<header class="site-header">/.test(read(f)));
  assert.deepEqual(bands.filter((f) => /<div class="locale" id="locale"/.test(read(f))).map((f) => path.relative(root, f)), [],
    "on a site-header page the language switcher must be an <li> in the rail; the div form only ever lived in the band");
  assert.ok(ISLAND.length >= 50, `the island is the site's nav — found ${ISLAND.length} documents with a pill`);
});

test("tools/islandnav.py's end state holds on every island document", () => {
  const offenders = [];
  for (const f of ISLAND) {
    const h = read(f);
    const html = (h.match(/<html\b[^>]*>/) || [""])[0];
    const bad =
      (h.split('<div class="nav__island">').length - 1 !== 1 ? "pill wrapper != 1" : "") ||
      (!/class="[^"]*\bis-island\b[^"]*"/.test(html) ? "no is-island on the root element" : "") ||
      (h.split('<li class="locale" id="locale"').length - 1 !== 1 ? "rail language item != 1" : "") ||
      (!/<header class="site-header"[\s\S]*?<a\b[^>]*class="nav__logo"[^>]*>[\s\S]*?class="brand-name"[\s\S]*?<\/a>[\s\S]*?<\/header>/.test(h)
        ? "the header's logo anchor does not carry the brand name" : "");
    if (bad) offenders.push(path.relative(root, f) + ": " + bad);
  }
  assert.deepEqual(offenders, [], "is-island arrives as markup: it is what makes --nav-h answer before the first frame, and a script that sets it is the bug this file exists to catch");
});

test("nexus-lab keeps the legacy nav, deliberately", () => {
  const nx = path.join(root, "nexus-lab.html");
  assert.ok(!/is-island/.test(read(nx)), "nexus-lab wears the Nexus mark and its own header — the island layer must not reach it, which is why islandnav.py leaves a document with no utility band alone");
  assert.ok(!/class="topnav"/.test(read(nx)), "and it has no band to fold, so nothing on the page can consume the legacy --nav-h sum");
  assert.ok(/class="nav__logo nx-mark"/.test(read(nx)), "the nx-mark class is what keeps the BrownHub halo off another brand's mark");
  assert.ok(!/brand-name/.test(read(nx)), "it names itself; appending the studio brand read \"Nexus Lab BrownHub Studio\"");
});

/* ---------------------------------------------------------------- brand in markup --------- */

test("the brand name is markup, not the late append that slid the pill", () => {
  /* js/main.js:139 used to append the span at t≈550. On the old full-width band that was
     invisible; inside a `width:max-content` pill a 157px span widens the pill and slides the
     header — measured at 0.00685 of boot CLS on a slow desk load with no pointer involved. */
  assert.ok(main.includes('document.querySelectorAll(".site-header .nav__logo:not(.nx-mark)")'),
    "the runtime append must survive as the fallback for a page nobody ran islandnav on, and must stay scoped away from the Nexus mark");
  assert.match(main, /if \(brand\.querySelector\("\.brand-name"\)\) return/,
    "it must skip an anchor that already carries the name, or a regenerated page gets it twice");
  const dupes = ISLAND.filter((f) => ((read(f).match(/class="brand-name"/g) || []).length) !== 1);
  assert.deepEqual(dupes.map((f) => path.relative(root, f)), [], "exactly one brand name per island document");
});

/* -------------------------------------------------------------------- the halo -------------
 * The Safari engine was checked with tools/webkitmark.swift over a tools/webkitfixture.py copy of
 * the built page (dark, 1440 and 390, plus nexus-lab). It parses and paints the whole layer: the
 * ring resolves to 46px around a 32px mark concentric to 0/0, `border:1px dashed`, the conic edge,
 * the radial mask and three drop-shadow blooms in the dark accent. Two harness traps, both of which
 * read as a broken page and are not: the local proxy rewrites the http scheme so WebKit calls a
 * same-directory stylesheet cross-origin (the fixture inlines it), and a windowless process is never
 * marked visible, so the page clock is frozen — `getAnimations({pseudo:"::before"})` returns 0 and
 * every animated transform reads identity. Motion there was proved by driving the same @keyframes to
 * a known time (60.0deg at 10s of 60s) and by pixel-diffing the ring band between 0deg and 18deg.
 */

test("the mark's halo spins like the reference and stops on reduce", () => {
  has(/@keyframes bh-mark-spin\{to\{transform:rotate\(360deg\)\}\}/, "the ring turns about its own centre, so the keyframe is a bare rotation");
  has(/animation:bh-mark-spin 60s linear infinite/, "60s linear is the reference's own rate — eased or fast, a circle of dashes reads as a loading spinner, not a seal");
  has(/\.site-header \.nav__logo:not\(\.nx-mark\)::before,\.site-header \.nav__logo:not\(\.nx-mark\)::after\{animation:none\}/,
    "both pseudos must stop on reduce, the same way the nav's other motion does");
  const both = (css.match(/\.site-header \.nav__logo:not\(\.nx-mark\)::(?:before|after)/g) || []).length;
  assert.ok(both >= 6, `the halo is the shared geometry pair plus the stroke, the leading edge and the reduce rule (${both} pseudo selectors found)`);
});

test("the halo never takes part in layout", () => {
  /* Two hard constraints, both measured: an in-flow ring changes the pill's max-content width,
     and `left:` instead of the logical property strands it in RTL. */
  const block = css.slice(css.indexOf("@keyframes bh-mark-spin"));
  const shared = block.slice(0, block.indexOf("60s linear infinite}"));
  assert.ok(/position:absolute/.test(shared), "position:absolute: the pill is width:max-content and the nav writes --nav-h, so an in-flow ring moves the whole page's rhythm");
  assert.ok(/pointer-events:none/.test(shared), "pointer-events:none: the ring hangs 7px past the mark on every side, over the first link");
  assert.ok(/inset-inline-start:calc\(\(var\(--logo-mark\) - var\(--mark-ring\)\)\/2\)/.test(shared),
    "inset-inline-start, not left: the pill is flex and a physical left leaves the ring circling empty space in Arabic");
  assert.ok(/top:50%;margin-top:calc\(var\(--mark-ring\) \/ -2\)/.test(shared), "centred on the mark's own box, not on the anchor's");
});

test("the ring is sized by the same declaration that sizes the mark", () => {
  /* --logo-mark rides the rule that sets .logo-img height. A ring keyed to a constant drifts the
     moment a later breakpoint resizes the mark, which is how the desk/phone/sheet sizes differ. */
  has(/--mark-ring:calc\(var\(--logo-mark\) \+ 14px\)/, "the ring sits 7px off the mark on every side");
  has(/^html\.is-island \.site-header \.logo-img\{height:32px\}$/m, "island desk mark is 32px");
  has(/^html\.is-island \.site-header \.nav__logo\{--logo-mark:32px\}$/m, "so the desk ring is keyed to 32px");
  has(/@media \(max-width:1199px\)\{[\s\S]*?html\.is-island \.site-header \.logo-img\{height:28px\}\n\s*html\.is-island \.site-header \.nav__logo\{--logo-mark:28px\}/,
    "the drawer rung must resize both together, in this order, inside its own media query");
  const marks = new Set((css.match(/--logo-mark:(\d+)px/g) || []).map((s) => s.match(/(\d+)px/)[1]));
  const heights = new Set((css.match(/logo-img\{height:(\d+)px/g) || []).map((s) => s.match(/(\d+)px/)[1]));
  assert.deepEqual([...marks].filter((m) => !heights.has(m)), [],
    `every --logo-mark must have a .logo-img height beside it (${[...marks].join("/")} vs ${[...heights].join("/")})`);
});

test("the neon follows the brand tokens so a display-mode change moves it", () => {
  /* Neon is a near-white core with a coloured halo, never one flat colour: three blooms of
     widening radius and falling alpha on the stroke, and a conic leading edge on the second ring. */
  const from = css.indexOf("border:1px dashed");
  const stroke = css.slice(from, css.indexOf("}", from) + 1);
  const afterAt = css.indexOf("background:conic-gradient(from 0deg");
  const edge = css.slice(afterAt, css.indexOf("}", afterAt) + 1);
  assert.ok(from > 0, "the dashed stroke is the ring the owner asked for");
  assert.match(stroke, /^border:1px dashed rgba\(var\(--accent-rgb\),\.85\)/,
    "the dashes themselves carry the accent, so both palettes show light rather than one frozen brand red");
  assert.equal((stroke.match(/drop-shadow\(0 0 /g) || []).length, 3, "three blooms of widening radius and falling alpha — a single shadow reads as a smudge, not light");
  assert.ok(/rgba\(var\(--accent-2-rgb\)/.test(stroke), "the widest bloom is copper, so the glow belongs to the brand and not to a stock cyan");
  assert.equal((edge.match(/drop-shadow\(0 0 /g) || []).length, 2, "the leading edge carries its own two blooms");
  assert.match(edge, /conic-gradient\(from 0deg,[\s\S]*?rgba\(255,250,244,1\)/,
    "the sweep ends in a near-white head — that is what makes the rotation legible at 60s a turn");
  assert.match(edge, /-webkit-mask:radial-gradient\(closest-side,transparent calc\(100% - 3px\),#000 calc\(100% - 3px\)\)/,
    "the conic is masked to a 3px annulus, or it paints a disc over the mark");
});

test("only the BrownHub mark gets a halo", () => {
  const offenders = (css.match(/[^,{}\n]*\.nav__logo(?!\.nx-mark)[^{,]*::(?:before|after)/g) || [])
    .filter((s) => !/:not\(\.nx-mark\)/.test(s));
  assert.deepEqual(offenders, [], "every halo selector must exclude the other brand's mark: nexus-lab's nav wears the Nexus hexagon, and a BrownHub ring there puts a second brand face on another page");
  assert.ok(rule(".site-header .nav__logo:not(.nx-mark)").length >= 4, "the halo layer is written against the scoped selector");
});

/* ------------------------------------------------------- unchanged #659 guarantees -------- */

test("the hero and the rails read one --nav-h, so a fix cannot be half-applied", () => {
  has(/\.hero\{[^}]*min-height:calc\(100svh - var\(--nav-h\)\)/, "the hero still reserves the header's height from --nav-h");
  const consumers = (css.match(/var\(--nav-h[,)]/g) || []).length;
  assert.ok(consumers >= 20, `--nav-h is the single contract for everything parked under the nav (${consumers} reads found)`);
  assert.ok(!/var\(--nav-h,/.test(css),
    "a fallback inside var(--nav-h, …) is a second, hidden boot value — :root and html.is-island declare the var, so the fallbacks are dead numbers that lie");
  assert.ok(!/@media[^{]*\{[^}]*\.nav__island[^}]*left:\d/.test(css), "the pill is centred with inset-inline:0 + margin-inline:auto, never with a physical left");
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

test("the island never hides a link from a crawler or a no-script visitor", () => {
  /* html.js-nav is written by a parser-blocking script, so a document loaded without scripting
     never gets it — and every island hiding is gated on it. The fallback is the owner's rule:
     "nothing in the nav depends on JS to be reachable". */
  assert.ok(rule("html.js-nav").length + rule("html:not(.js-nav)").length >= 2,
    "the island's collapsing must be gated on js-nav, so the no-script state is the plain flex row");
  has(/html:not\(\.is-island\) \.nav__island\{display:contents\}/,
    "without the class the wrapper disappears and the old flex row renders exactly as it did");
  const missing = NAV_DOCS.filter((f) => !read(f).includes("js/theme.js"));
  assert.deepEqual(missing.map((f) => path.relative(root, f)), [], "every nav document must load theme.js, which is where js-nav is recorded");
});

test("the Luggage item is in the markup, so nav.js never has to append it", () => {
  const offenders = [];
  for (const f of NAV_DOCS) {
    const h = read(f);
    const menu = h.slice(h.indexOf('id="nav-menu"'));
    const contact = (menu.match(/href="([^"]*)contact\.html"/) || [])[1] ?? "";
    if (!new RegExp(`<li><a href="${contact.replace(/\//g, "\\$&")}haul\\.html" class="nav__link">Luggage</a></li>`).test(menu)) {
      offenders.push(path.relative(root, f));
    }
  }
  assert.deepEqual(offenders, [], "a 56px li arriving at t=405 slides the pill sideways — the same mechanism as the brand name, and the same fix");
});
