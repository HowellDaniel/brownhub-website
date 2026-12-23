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
  /* "TRANSPARENT" is the owner's word, and it is a number, not a mood. A body above ~.55 passes so
     little of the page through that the panel's composited chroma is just its own grey — which is
     the state he rejected twice. The body is the LAST gradient (the two before it are white specular
     washes), so its alphas are the ones that decide whether any colour survives. Sliced from the
     last `linear-gradient(` rather than matched, because `[^)]*` stops at the first closing paren of
     the first `rgba(...)` and a truncated fragment reads as one alpha — which made this assert on
     nothing at all until it was pointed at the real declaration. */
  const at = g.lastIndexOf("linear-gradient(");
  const body = g.slice(at, g.indexOf(";", at));
  const dark = [...body.matchAll(/rgba\([\d.]+,[\d.]+,[\d.]+,\.(\d+)\)/g)].map((m) => Number("0." + m[1]));
  assert.equal(dark.length, 2, "the glass body is a two-stop gradient top to bottom, so it can be lighter at the rim and deeper in the middle");
  assert.ok(Math.max(...dark) <= 0.24, `the pill's body peaks at .${dark.join("/.")} — the owner's macOS Liquid Glass ruling of 2026-12-22 ("Let the Mac Os golden gate Liquid Glass and transparent effects apply on it") took the scrim down from the .42 ceiling it had shipped at; a body this heavy turns the pill back into a dark slab and the page behind it stops being what colours the glass (that was the .74-.90 state whose chroma measured 6 of 255)`);
  const sat = Number((g.match(/backdrop-filter:blur\(\d+px\) saturate\((\d+)%\)/) || [])[1] || 0);
  assert.ok(sat >= 200, `saturation is the anti-grey spine and it must stay lifted: an unsaturated blur reads grey no matter how clear the body is (found ${sat}%)`);
  assert.match(g, /inset 0 0 \d+px rgba\(255,255,255,\./,
    "the liquid bloom — Apple's material glows inward from its rim, and a hairline alone reads as a sticker edge, not a thickness");
  const light = css.match(/html\.is-island\[data-theme="light"\] \.nav__island::before\{([^}]*)\}/);
  assert.ok(light, "light mode has its own body: the strip behind the header is near-white there and the ink is white, so the same transmission would put #fff on #fff");
  const lit = [...light[1].matchAll(/rgba\([\d.]+,[\d.]+,[\d.]+,\.(\d+)\)/g)].map((m) => Number("0." + m[1]));
  assert.ok(Math.max(...lit) > Math.max(...dark), "the light-mode body stays deeper than the dark one, and the material (blur + saturate) stays shared");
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
  assert.ok(/class="nav__logo nx-mark"/.test(read(nx)), "the class names which mark this anchor is — the retired halo used it as its exclusion, and a BrownHub-only header decoration needs the same handle");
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

/* ---------------------------------------------------------------- the ring came off ---------
 * "remove the spinning ring" (owner, 2026-12-22). The dashed neon halo, the conic arc that travelled
 * it, the 60s keyframe that turned them, and `--logo-mark` — whose only consumer was `--mark-ring` on
 * those two pseudos — were deleted together, and the mark's own sizes were left exactly where they
 * were. What is easy to lose here is that the layer was CSS-only: nothing downstream reads it, so a
 * rebuild of style.css can grow the halo back with no other symptom anywhere on the site. That is why
 * the gate below asserts ABSENCE rather than behaviour.
 *
 * The Safari leg that used to prove the halo — tools/webkitmark.swift over a tools/webkitfixture.py
 * copy of the built page — was retired with it. Its two harness truths survive where they are needed:
 * a local proxy rewrites the http scheme so WebKit calls a same-directory stylesheet cross-origin
 * (inline it), and a windowless process is never marked visible so its clock sits at currentTime:0
 * while playState still reports "running" (freeze the animation and SEEK it). Both are recorded in
 * the header of tools/crestwk.swift, which needs them for the hero crest.
 */

test("the island's mark wears no ring", () => {
  const pseudos = css.match(/\.nav__logo[^{,]*::(?:before|after)/g) || [];
  assert.deepEqual(pseudos, [],
    `nothing may hang off the logo anchor as a pseudo-element (found: ${pseudos.join(", ") || "none"}) — that was the halo`);
  for (const dead of ["bh-mark-spin", "--mark-ring", "--logo-mark", "border:1px dashed"]) {
    assert.ok(!css.includes(dead),
      `${dead} went out with the ring. A keyframe or custom property nothing reads is how the next edit ` +
      `concludes the halo is still wanted and leaves it in place`);
  }
});

test("taking the ring off did not move the mark", () => {
  /* The ring was sized off the mark, never the reverse: each rung states its own .logo-img height and
     those numbers are what the pill's 52/50px box was fitted to. A "cleanup" that drops one of these
     shrinks the logo silently, because nothing else sets it. */
  has(/^html\.is-island \.site-header \.logo-img\{height:32px\}$/m, "the island desk mark is still 32px");
  has(/@media \(max-width:1199px\)\{[\s\S]*?html\.is-island \.site-header \.logo-img\{height:28px\}/,
    "the drawer rung still keeps its own 28px mark");
  const heights = new Set((css.match(/logo-img\{height:(\d+)px/g) || []).map((s) => s.match(/(\d+)px/)[1]));
  assert.ok(heights.has("32") && heights.has("28"),
    `the mark's rungs survived the edit (${[...heights].sort().join("/")})`);
});

test("the hero crest still spins — the ring's removal does not reach it", () => {
  /* Two different objects shared a word. He asked for the seal in Home's artwork column on the same
     day he took the halo off the nav mark, so a sweep that deleted `bh-crest-spin` alongside
     `bh-mark-spin` would remove the thing he wants while keeping the thing he does not. */
  has(/@keyframes bh-crest-spin\{to\{transform:rotate\(360deg\)\}\}/, "the crest keeps its own keyframe");
  has(/\.crest__ring\{animation:bh-crest-spin \d+s linear infinite/, "the ring of TYPE still turns");
  has(/\.crest__well\{animation:bh-crest-spin \d+s linear infinite reverse/, "and the dotted well turns against it");
  has(/@media \(prefers-reduced-motion:reduce\)\{\.hero__crest,\.crest__ring,\.crest__well\{animation:none\}\}/,
    "reduce still stops all three");
  const stack = mediaStack(css.indexOf(".crest__ring{animation:bh-crest-spin"));
  assert.ok(stack.some((c) => c === "(prefers-reduced-motion:no-preference)"),
    `the crest spin sits inside its own no-preference gate (${JSON.stringify(stack)})`);
});

test("short at rest, long on hover: the clip is the resting state, not a scrolled one", () => {
  /* The owner's ruling of 2026-12-22: "Let the island be short, but becomes long the way it is
     when hover." The shipped layer only clipped the rail past scrollY 160, so the pill was a wide
     bar at the top of every page and a compact one after that. Collapsing the rail to 0 also
     removes the 110px of dead space the old clip left between the mark and the controls. Later
     the same day he gave that 110px back for the scrolled state ("Expand the size of the island
     like that of the temple when scrolling") — the merged reserve rule pins it there and
     out-ranks this one; this rule keeps governing the standing rest.
     The release is keyed to the HEADER's :hover rather than the pill's because the pill moves:
     js/nav.js:70 un-merges the band for any pointer entering the header, and the island hangs at
     top:16px INSIDE the 84px stage below it (css/style.css:6657), so the band growing 1px→45px
     pushes the pill from y 17-69 to y 61-113 and leaves the arriving cursor in the band with
     `.nav__island:hover` false — an empty header bar with no reachable tab, measured live by
     tools/islandhover674.mjs. Same lesson this file already teaches about the fold: the header is
     the gate that contains both states. */
  /* The two rules below are matched with the media block's own indent allowed: their placement
     inside (min-width:1200px) and (hover:hover) is proved separately, by walking the enclosing
     braces, so what matters here is that each is one whole rule and not a fragment of another. */
  has(/^ {0,4}html\.is-island\.js-nav \.site-header:not\(:hover\):not\(.is-mega-open\) \.nav__island:not\(:hover\):not\(:focus-within\) \.nav__menu\{max-width:0;opacity:0;margin-inline-start:0;pointer-events:none\}$/m,
    "the standing rail collapses to nothing with its 10px lead and stops taking clicks — the merged reserve out-ranks it while scrolled");
  assert.ok(!/is-island-closed/.test(css),
    "the scroll class is retired: nothing about the pill's shape depends on scrollY any more, only on whether a pointer is on it");
  const clip = css.indexOf("html.is-island.js-nav .site-header:not(:hover):not(.is-mega-open) .nav__island:not(:hover):not(:focus-within) .nav__menu{max-width:0");
  assert.ok(clip > 0, "the collapse rule exists");
  const around = mediaStack(clip);
  assert.ok(around.includes("(min-width:1200px)") && around.includes("(hover:hover)"),
    `the collapse must live inside both (min-width:1200px) and (hover:hover) — found @media ${around.join(" / ") || "none"}: below 1200 the links live in the sheet, and a wide touchscreen has no hover to release the clip with, so the nav would simply be gone`);
  has(/^ {0,4}html\.is-island \.site-header\.is-mega-open \.nav__menu\{max-width:830px;opacity:1\}$/m,
    "an open mega panel is a keyboard and click path out of the clip, so the rail has to spring open for it");
  has(/^html\.is-island\.js-nav \.nav__tail\{display:flex;align-items:center;gap:2px;list-style:none;margin:0;padding:0;flex:none\}$/m,
    "the merged items sit in their own list at the pill's tail, outside the rail — so the rail's clip never has to make room for them");
});

test("scrolled, the tail and the controls fold with the rail, and the glass keeps the template's 110px reserve", () => {
  /* The owner's ruling of 2026-12-22: "When scrolling let the island just have the logo but when i
     hover on it let it show everything." Asked whether Search and display mode hide too, he answered
     "Only the logo — everything else on hover", so the tail and the controls fold with the rail.
     Unlike the rail, the fold is keyed to `is-tail-merged`, which is the scrolled state: at the
     top of the page the language item and My-request stand in their own band ("when it goes to the
     home let the language and my request detach from it and stay at the top the way they where"),
     while search and display mode have no other home at all — folding them there would strand them
     until a pointer happened to find the glass. */
  const SEL = "html.is-island.js-nav:not(.is-searching) .site-header.is-tail-merged .nav__island:not(:hover):not(:focus-within)";
  const at = css.indexOf(SEL);
  assert.ok(at > 0, "the merged resting rule exists");
  const oneRule = css.slice(at, css.indexOf("}", at) + 1);
  assert.ok(oneRule.includes(SEL + " .nav__tail,") && /\.nav__actions\{max-width:0;opacity:0;margin-inline-start:0\}$/.test(oneRule),
    `both surfaces fold in one rule and the 6px lead between them goes with them — found: ${oneRule.replace(/\s+/g, " ").slice(0, 200)}`);
  const around = mediaStack(at);
  assert.ok(around.includes("(min-width:1200px)") && around.includes("(hover:hover)"),
    `and it sits inside both gates like the rail's does — below 1200 the items live in the sheet, and a wide touchscreen has no hover to release a fold with (@media ${around.join(" / ") || "none"})`);

  /* The same day's third clause widened what rests: "Expand the size of the island like that of the
     temple when scrolling but shows everything on hover the way it is." "The temple" is the
     template the island was ported from — dynamiclake.com/liquidglass — whose .closed rail rests at
     max-width:110px;opacity:0, so the merged pill rests wider than the mark instead of wearing the
     mark alone: the rail keeps 110px of blank glass and its 10px lead comes back with it. */
  const RSEL = "html.is-island.js-nav:not(.is-searching) .site-header.is-tail-merged:not(.is-mega-open):not(:hover) .nav__island:not(:hover):not(:focus-within) .nav__menu";
  const rat = css.indexOf(RSEL);
  assert.ok(rat > 0, "the merged rail reserve exists");
  const reserveRule = css.slice(rat, css.indexOf("}", rat) + 1);
  assert.ok(reserveRule.trim() === RSEL + "{max-width:110px;opacity:0;margin-inline-start:10px;pointer-events:none}",
    "the reserve is the template's own 110px with the rail's restored 10px lead, and it takes no clicks while invisible — found: " + reserveRule.replace(/\s+/g, " "));
  const rAround = mediaStack(rat);
  assert.ok(rAround.includes("(min-width:1200px)") && rAround.includes("(hover:hover)"),
    `the reserve sits inside both gates like the fold it completes (@media ${rAround.join(" / ") || "none"})`);

  /* A clip that is not paired with a transition snaps. It also has to be the ≥1200 rule only: below
     the boundary the tail is empty and the controls are the pill's whole content. */
  const fold = css.indexOf("html.is-island .nav__tail,html.is-island .nav__actions{overflow:hidden;");
  assert.ok(fold > 0, "the folded surfaces are clipped and eased, so the spring reads as the rail's does");
  const foldBody = css.slice(fold, css.indexOf("}", fold) + 1);
  assert.ok(/transition:max-width \.6s cubic-bezier\(\.3,1\.25,\.4,1\),opacity \.35s/.test(foldBody),
    "same easing and duration as the rail, or the pill's parts arrive at three different speeds: " + foldBody.replace(/\s+/g, " "));
  assert.ok(mediaStack(fold).includes("(min-width:1200px)"),
    "the clip is gated to the desk regime, not written where a phone would take it too");

  /* The hazard this fold introduces of its own: .theme-menu is absolutely positioned INSIDE
     .nav__actions, so an overflow:hidden on that box cuts the display-mode sheet in half. The
     language sheet survives the same clip only because it is fixed to the viewport. */
  has(/^ {0,4}html\.is-island \.nav__actions:has\(\.theme\.is-open\)\{overflow:visible\}$/m,
    "an open display-mode sheet stops the clip — it hangs off its own button, inside the box being folded away");
  has(/^html\.is-island \.locale\.is-open \.locale__panel\{position:fixed/m,
    "and the language sheet the folded tail holds stays fixed to the viewport, because a plain overflow ancestor would clip it");

  const stray = css.split("\n").filter((l) => /\.nav__actions[^{]*\{[^}]*max-width:0/.test(l) && !l.includes("is-tail-merged"));
  assert.equal(stray.length, 0,
    "search and display mode fold ONLY while the band is merged — at the top of the page the pill is their one home: " + stray.join(" | "));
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
