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
 * The island layer (tools/islandnav.py) went through three rulings, and the third one put the
 * utility band back: "Create a different Nav bar for language and My request like how it was but
 * let it join the Island when scrolling and when hover let it separate from the island and be on
 * it's own" (2026-12-22). So the header is again band + stage, and the band is the thing that
 * moves: it stands at the top of the page, folds when the visitor scrolls past 160px — at which
 * point its two items are relocated into the pill's tail — and comes back when the pill is
 * hovered. The same ruling shortened the pill (60 -> 52) and made it a glass object.
 *   The standing band is the CSS default and `is-tail-merged` is the exception js/nav.js writes,
 *   never the other way round: a class nav.js has to ADD to unfold the band would arrive at t≈460
 *   (the script is `defer`), so the first 460ms of every phone load would paint a 53px strip that
 *   collapses a moment later — the #659 bug wearing a third hat.
 *
 * Two regimes, separated by specificity rather than by file order: `html.is-island` (0,1,1)
 * out-ranks `:root` (0,1,0) at every width.
 *
 *   island  54 docs. 129px = band 45 + stage 84 (pill top 16 + pill 52 + the 16px below it);
 *           123px at ≤1199, where the band grows to 53 for its 44px touch targets and the stage
 *           is 70 (10 + 50 + 10).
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

/** Every @media condition whose block still encloses `index`, outermost first — walked with a
 *  brace counter, because a comment or the file's order is not proof of where a rule applies. */
function mediaStack(index) {
  const out = [];
  let depth = 0;
  for (let i = index; i >= 0; i--) {
    const c = css[i];
    if (c === "}") depth++;
    else if (c === "{") {
      if (depth === 0) {
        const open = css.lastIndexOf("@media", i);
        const cond = open > -1 ? css.slice(open + 6, i).trim() : "";
        if (cond.startsWith("(")) out.unshift(cond);
      } else depth--;
    }
  }
  return out;
}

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
  has(/^html\.is-island\{--nav-h:129px\}$/m, "the island boots --nav-h at the pill's real desk box");
  has(/@media \(max-width:1199px\)\{html\.is-island\{--nav-h:123px\}\}/, "the island answers the drawer box at or under 1199px");
  assert.equal(45 + 16 + 52 + 16, 129, "desk 129 = band 45 (44 + the 1px rule) + top:16 + pill height:52 + the 16px below it");
  assert.equal(53 + 10 + 50 + 10, 123, "drawer 123 = band 53 (52 + rule) + top:10 + min-height:50 + bottom:10");
  has(/^html\.is-island \.site-header \.nav\{position:relative;height:84px;min-height:0;max-width:none;gap:0;margin:0;padding:0;pointer-events:none\}$/m,
    "the island must set its stage height with .site-header in the selector: css/style.css:600 condenses the row on scroll at 0,3,0, which out-ranks a 0,2,1 island rule and used to shrink the stage mid-scroll");
  has(/@media \(max-width:1199px\)\{\s*\n?\s*html\.is-island \.site-header \.nav\{height:70px\}/,
    "the ≤1199 stage rung must be inside the same media query as the pill's own 50px box");
  has(/^html\.is-island \.site-header\{background:none;border-bottom:0;backdrop-filter:none;-webkit-backdrop-filter:none;box-shadow:none\}$/m,
    "the sticky band itself paints nothing — the utility row and the pill are the two boxes that make the header");
});

test("the utility band is the header's second box and answers the same --nav-h maths", () => {
  /* The boot rung has to count the band because the band is in the flow at scroll 0. Its height
     is pinned here rather than inherited from the legacy `@media (max-width:840px)` growth: at
     841-1199 the legacy rule leaves a 44px row while the island rung says 53, and that 9px is a
     visible climb the moment js/scroll.js rewrites the var from the measured box. */
  has(/^html\.is-island \.topnav\{--band-h:45px\}$/m, "the band states its own box so the fold and the boot rung cannot disagree");
  has(/^html\.is-island \.topnav__inner\{min-height:44px\}$/m, "desk row is the legacy 44px strip");
  has(/@media \(max-width:1199px\)\{[\s\S]*?html\.is-island \.topnav\{--band-h:53px\}\n\s*html\.is-island \.topnav__inner\{min-height:52px\}/,
    "the phone rung grows the row and its var together, inside the same media query as the pill's own box");
  has(/html\.is-island\.js-nav \.site-header\.is-tail-merged \.topnav\{max-height:0;opacity:0;border-bottom-color:transparent\}/,
    "the fold is the merged state, and it is gated on js-nav: with scripting off the band never moves and never collapses. The ABSENT class is the standing band, so the first frame is the band-up frame at every width and boot --nav-h needs no script to be true");
  has(/html\.is-island \.topnav\{[^}]*overflow:hidden/, "collapsing a max-height without clipping leaves the row's content painted in the gap");
});

test("the pill is glass, and the blur never captures the language sheet", () => {
  /* backdrop-filter (like filter and transform) makes its box the containing block for
     position:fixed descendants, and the open language panel is fixed and viewport-centred. So the
     blur lives on the pill's ::before — a sibling in the box tree, not an ancestor — while the
     pill itself stays transparent. A rule that moved backdrop-filter onto .nav__island would
     silently shrink the 40-option sheet into the pill's own width. */
  assert.ok(!/^html\.is-island \.nav__island\{[^}]*(backdrop-filter|filter):/m.test(css),
    "the pill box must carry no filter of its own — it would re-anchor the fixed language panel inside the pill");
  const glass = css.match(/html\.is-island \.nav__island::before\{[\s\S]*?\}/);
  assert.ok(glass, "the glass layer is the pill's own ::before");
  const g = glass[0];
  assert.match(g, /content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit/,
    "behind the pill's content (-1, inside the header's isolation:isolate stack) and shaped by the pill's radius");
  assert.match(g, /backdrop-filter:blur\(\d+px\) saturate\(\d+%\)/, "Liquid Glass is blur plus saturation, never blur alone — an unsaturated blur reads grey");
  assert.match(g, /-webkit-backdrop-filter:blur\(\d+px\) saturate\(\d+%\)/, "the -webkit twin must be written, or Safari paints a flat tint with no blur at all");
  assert.equal((g.match(/linear-gradient/g) || []).length >= 2, true, "a specular top edge over an adaptive tint — one flat fill is a sticker, not glass");
  assert.match(g, /box-shadow:[^}]*inset 0 1px 0 rgba\(255,255,255,\.\d+\)/, "the lit hairline along the top edge is what makes a glass rim read as a rim");
  assert.match(g, /inset 0 0 1px 1px rgba\(255,255,255,\.\d+\)/, "and a hairline all the way round the edge, which is what the template's own rim is — one lit side alone reads as a highlight, not a wall");
  assert.ok(/rgba\(255,255,255,0\)/.test(g) || /transparent/.test(g), "the tint fades out, so the shell is translucent rather than opaque");
  has(/^html\.is-island \.nav__island\{[^}]*background:transparent/m, "the pill's own box stays clear: the blur is the fill");
  const glint = css.match(/html\.is-island \.nav__island::after\{[\s\S]*?\}/);
  assert.ok(glint, "a second layer tracks the pointer, which is the part of Liquid Glass that is not a blur");
  assert.match(glint[0], /var\(--gx\)/, "it reads --gx/--gy, written per-pill by js/nav.js so the highlight lands under the cursor");
  assert.match(glint[0], /pointer-events:none/, "the sheen must never eat a click meant for a link");
  has(/@media \(prefers-reduced-motion:reduce\)\{[^\n]*html\.is-island \.nav__island::after/, "and it is inert on reduce, like the seal");
});

test("every island document ships the band and a pill tail, one copy of each item", () => {
  /* Markup, not a script, decides where the two items start: with scripting off they stay in the
     band exactly as the old header had them, so the band is the item's home and the pill's
     #nav-tail is where js/nav.js parks them once the row folds. The old <div class="locale">
     form cannot come back — a div inside a <ul> is invalid, and both containers are lists. */
  const offenders = [];
  for (const f of ISLAND) {
    const h = read(f), why = [];
    if ((h.match(/<div class="topnav">/g) || []).length !== 1) why.push("utility band count != 1");
    if ((h.match(/id="topnav-slot"/g) || []).length !== 1) why.push("#topnav-slot count != 1");
    if ((h.match(/<ul class="nav__tail" id="nav-tail"/g) || []).length !== 1) why.push("#nav-tail count != 1");
    const band = h.slice(h.indexOf('id="topnav-slot"'), h.indexOf("</ul>", h.indexOf('id="topnav-slot"')));
    if (!/<li class="locale" id="locale" data-i18n="off">/.test(band)) why.push("the language item is not an <li> inside the band's slot");
    if (h.indexOf('id="nav-tail"') > h.indexOf('class="nav__actions"')) why.push("#nav-tail must sit before the controls, not after them");
    if (/<div class="locale" id="locale"/.test(h)) why.push("the div language form is back");
    if (why.length) offenders.push(path.relative(root, f) + ": " + why.join("; "));
  }
  assert.deepEqual(offenders, [], "the band and the tail are both written by tools/islandnav.py, so a regenerated page cannot ship a header whose items have nowhere to live");
  assert.ok(ISLAND.length >= 50, `the island is the site's nav — found ${ISLAND.length} documents with a pill`);
  /* Scoped to the island documents. offline.html, the Search Console verification file and the
     pages that never got a pill have no switcher at all, which is correct for them and has nothing
     to do with where the band puts its items. */
  const dupes = ISLAND.filter((f) => ((read(f).match(/id="locale"/g) || []).length) !== 1);
  assert.deepEqual(dupes.map((f) => path.relative(root, f)), [], "one language switcher per island document, wherever the band sits");
});

test("tools/islandnav.py's end state holds on every island document", () => {
  const offenders = [];
  for (const f of ISLAND) {
    const h = read(f);
    const html = (h.match(/<html\b[^>]*>/) || [""])[0];
    const bad =
      (h.split('<div class="nav__island">').length - 1 !== 1 ? "pill wrapper != 1" : "") ||
      (!/class="[^"]*\bis-island\b[^"]*"/.test(html) ? "no is-island on the root element" : "") ||
      (h.split('<li class="locale" id="locale"').length - 1 !== 1 ? "language item != 1" : "") ||
      (!/<header class="site-header"[\s\S]*?<a\b[^>]*class="nav__logo"[^>]*>[\s\S]*?<\/a>/.test(h)
        ? "the header's logo anchor disappeared" : "") ||
      (/<header class="site-header"[\s\S]*?brand-name[\s\S]*?<\/header>/.test(h)
        ? "the header still wears the wordmark" : "");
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

/* ---------------------------------------------------------------- the mark wears itself ------- */

test("the header carries the mark alone — no wordmark in markup, no append at runtime", () => {
  /* "remove the Name Brownhub Studio by it's side, let it just be the logo" (owner, 2026-12-22).
     The name lived in two places, and both had to go or the next rebuild brings it back:
     the span in 54 headers, and the t≈550 append in js/main.js that filled an anchor with none.
     Inside a `width:max-content` pill that append was also a layout writer — it widened the island
     and slid the header, measured at 0.00685 of boot CLS. tools/islandnav.py:brand() now strips
     the span, so a regenerated page cannot grow it either. */
  const worn = ISLAND.filter((f) => {
    const head = (read(f).match(/<header class="site-header"[\s\S]*?<\/header>/) || [""])[0];
    return /brand-name/.test(head);
  });
  assert.deepEqual(worn.map((f) => path.relative(root, f)), [],
    "no island document puts the wordmark in its header");
  assert.ok(!main.includes("brand-name"),
    "js/main.js must not append a name to fill the anchor — that is the late layout writer");
  assert.ok(!css.includes("brand-name"),
    "and no stylesheet rung is left holding a span that no document paints");
  const tool = readFileSync(path.join(root, "tools/islandnav.py"), "utf8");
  assert.ok(!/BRAND\s*=/.test(tool),
    "islandnav.py keeps no wordmark string it could write back into a header");
  assert.ok(/the owner ruled the mark alone/.test(tool),
    "the strip is stated in the tool that performs it, so a future reader knows it is a ruling and not a slip");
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

test("short at rest, long on hover: the clip is the resting state, not a scrolled one", () => {
  /* The owner's ruling of 2026-12-22: "Let the island be short, but becomes long the way it is
     when hover." The shipped layer only clipped the rail past scrollY 160, so the pill was a wide
     bar at the top of every page and a compact one after that. Collapsing the rail to 0 also
     removes the 110px of dead space the old clip left between the mark and the controls. */
  /* The two rules below are matched with the media block's own indent allowed: their placement
     inside (min-width:1200px) and (hover:hover) is proved separately, by walking the enclosing
     braces, so what matters here is that each is one whole rule and not a fragment of another. */
  has(/^ {0,4}html\.is-island\.js-nav \.nav__island:not\(:hover\):not\(:focus-within\) \.nav__menu\{max-width:0;opacity:0;margin-inline-start:0\}$/m,
    "the rail collapses at every scroll position, and the stage's 10px lead margin collapses with it or the pill keeps a dead gap");
  assert.ok(!/is-island-closed/.test(css),
    "the scroll class is retired: nothing about the pill's shape depends on scrollY any more, only on whether a pointer is on it");
  const clip = css.indexOf("html.is-island.js-nav .nav__island:not(:hover):not(:focus-within) .nav__menu{max-width:0");
  assert.ok(clip > 0, "the collapse rule exists");
  const around = mediaStack(clip);
  assert.ok(around.includes("(min-width:1200px)") && around.includes("(hover:hover)"),
    `the collapse must live inside both (min-width:1200px) and (hover:hover) — found @media ${around.join(" / ") || "none"}: below 1200 the links live in the sheet, and a wide touchscreen has no hover to release the clip with, so the nav would simply be gone`);
  has(/^ {0,4}html\.is-island \.site-header\.is-mega-open \.nav__menu\{max-width:830px;opacity:1\}$/m,
    "an open mega panel is a keyboard and click path out of the clip, so the rail has to spring open for it");
  has(/^html\.is-island\.js-nav \.nav__tail\{display:flex;align-items:center;gap:2px;list-style:none;margin:0;padding:0;flex:none\}$/m,
    "the merged items sit in their own list at the pill's tail, outside the rail — so the rail's clip never has to make room for them");
});

test("js/nav.js owns the three states and moves one list, not two items", () => {
  /* One relocation call per state change, targeting whichever <ul> should hold the items: the band
     at rest, the pill's tail on a desk when folded, the sheet's rows on a phone. Moving a node
     rather than duplicating it is what keeps one tab stop and one language switcher, and the
     guard against moving while focus sits inside is what keeps a keyboard user's place. */
  const navjs = readFileSync(path.join(root, "js/nav.js"), "utf8");
  assert.match(navjs, /is-tail-merged/, "the header carries the band's state as a class the sheet can key the fold on");
  assert.match(navjs, /getElementById\("topnav-slot"\)|querySelector\("\.topnav__inner"\)|\.topnav\b/, "the band is one of the two destinations");
  assert.match(navjs, /nav-tail/, "the pill's tail is the other");
  assert.match(navjs, /min-width:\s*1200px/, "and the desk/phone destination is chosen by the same 1200px gate the sheet's own spring uses");
  assert.match(navjs, /contains\(doc\.activeElement\)|activeElement/, "a node holding focus is never yanked: focus would be lost mid-keystroke");
  assert.ok(!/is-island-closed/.test(navjs), "the old scroll toggle is gone, not left behind as a second answer");
  assert.match(navjs, /\{ passive: true \}/, "the scroll leg stays passive — this runs on every frame of a flick");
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
