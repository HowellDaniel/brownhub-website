/*
 * The nav menu has to be reachable at every phone shape — and since 2026-12-21 there are two
 * menus to keep reachable, because the island layer replaced the pinned drawer with a sheet that
 * hangs under the pill.
 *
 * LEGACY (nexus-lab.html, the only page still on it): the drawer is declared at
 * css/style.css:34 as `position:fixed;inset:<nav-h> 0 auto 0` — anchored to the top with no
 * height limit. Its items are a vertical list and the row count grew when Luggage joined the
 * markup, so on a short screen the list is taller than the viewport and the tail sits below the
 * fold of a panel that cannot scroll: at 320x568 the Luggage line measured y=597, unreachable by
 * touch. A cap did exist, but only inside `@media (orientation:landscape) and (max-height:520px)`
 * — a portrait phone never enters that query, so the rule meant to protect the drawer protected
 * only a rotated one, and it subtracted a hardcoded 4.5rem while the header measured 117-125px.
 *
 * ISLAND (the other 54 documents): the menu is not fixed to the viewport at all. It is
 * `position:absolute` under the pill, `width:min(340px, 100vw - 26px)`, centred by
 * `margin-inline-start` of half that width — a margin rather than a transform, because the sheet
 * is measured against the viewport and a transformed ancestor would clip its own fixed language
 * panel. It therefore needs its own cap, and the cap has to reserve three things: --nav-h (the
 * stage above it), 14px (the gap the sheet's own top offset leaves below the pill), and the
 * tallest fixed layer at the bottom edge (--cookie-h / --lead-h) — the cookie notice is z-index
 * 9990 over a z-index 100 header, so without that term the last visible row is still covered.
 * Measured live on the built pages: 340x498 language sheet at 390px, and 294x145 at 320px with
 * the cookie band up.
 *
 * Both layers keep the same two non-negotiables: it must scroll, and it must not drag the page
 * behind it. And both are gated on `html.js-nav`, so a visitor without scripting never meets a
 * collapsed menu they cannot open — the owner's rule is that nothing in the nav depends on JS to
 * be reachable.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Comments blanked, newlines kept, so offsets match the file and a phrase in prose never matches.
const css = readFileSync(path.join(root, "css/style.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/**
 * Every rule that caps .nav__menu with a computed max-height, against the selector it is written
 * from. `max-height:none` is left out on purpose: that is a release, not a cap. The boundary
 * class accepts `{` so a cap written on the same line as its `@media {` is still seen —
 * without it the helper goes blind to exactly the collapsed form a minifier produces.
 * The selector matters: `html.is-island .nav__menu` and a bare `.nav__menu` answer two different
 * pages, so counting them as competing caps for one drawer would be the wrong question.
 */
function caps() {
  const out = [];
  const re = /(^|[;}\n{]\s*)([^;{}()\n]*)\.nav__menu\{[^}]*\}/g;
  let m;
  while ((m = re.exec(css))) {
    if (/max-height:calc\(/.test(m[0])) out.push({ at: m.index + m[1].length, selector: m[2].trim() + ".nav__menu", rule: m[0].slice(m[1].length) });
  }
  return out;
}

/**
 * The condition of the innermost @media whose block still contains `index`, found by walking
 * backwards with a brace counter. Proves where a rule lives rather than trusting a comment.
 */
function enclosingMedia(index) {
  let depth = 0;
  for (let i = index; i >= 0; i--) {
    const c = css[i];
    if (c === "}") depth++;
    else if (c === "{") {
      if (depth === 0) {
        const open = css.lastIndexOf("@media", i);
        if (open > -1) return css.slice(open + 6, i).trim();
        return null;
      }
      depth--;
    }
  }
  return null;
}

const found = caps();
const legacy = found.filter((f) => f.selector === ".nav__menu");
const island = found.filter((f) => f.selector.includes("is-island"));

test("each regime owns exactly one answer to how tall the menu may be", () => {
  assert.equal(found.length, legacy.length + island.length,
    `every max-height on .nav__menu must belong to one regime — found ${found.map((f) => f.selector).join(" | ")}`);
  assert.equal(legacy.length, 1,
    `two legacy caps make the drawer's height depend on file order — found ${legacy.length}`);
  assert.equal(island.length, 2,
    `the island sheet needs its vh line and its dvh override and nothing else — found ${island.map((f) => f.selector).join(" | ")}`);
});

test("the legacy cap is keyed to the drawer's own width, not to orientation", () => {
  const cond = enclosingMedia(legacy[0].at);
  assert.ok(cond, "the drawer cap must live inside a media query, because the drawer is only stacked below 1180px");
  assert.match(cond, /max-width:\s*1180px/, `the cap must apply wherever the drawer is stacked (found @media ${cond})`);
  assert.ok(!/orientation\s*:/i.test(cond),
    `an orientation-keyed cap is inert in portrait, which is every phone held upright (found @media ${cond})`);
});

test("the legacy cap subtracts the header and the bottom layers it shares the screen with", () => {
  const rule = legacy[0].rule;
  assert.match(rule, /max-height:calc\(100vh - [^)]*\bvar\(--nav-h\b\)/,
    "a vh fallback first, and it must reserve --nav-h: the drawer is pinned at inset-top var(--nav-h), so a cap that ignores it overshoots the viewport");
  assert.match(rule, /max-height:calc\(100dvh - [^)]*\bvar\(--nav-h\b\)/,
    "the dvh override has to match the vh line, or a browser that understands dvh keeps the stale fallback");
  assert.match(rule, /max\(var\(--cookie-h,\s*0px\),\s*var\(--lead-h,\s*0px\)\)/,
    "the cookie notice (z-index 9990) and the lead card paint over the drawer's tail, so the cap has to stop above whichever is up");
  assert.match(rule, /overflow-y:auto/, "capping the height without scroll still leaves the last links unreachable");
  assert.match(rule, /overscroll-behavior:contain/,
    "the page behind a finger drag would otherwise scroll away while the visitor is reading the menu");
});

test("the island sheet cap reserves the stage, the pill gap and the bottom layers", () => {
  const vh = island.find((f) => /100vh/.test(f.rule));
  const dvh = island.find((f) => /100dvh/.test(f.rule));
  assert.ok(vh && dvh, "the sheet needs a vh fallback and a dvh override, like the legacy drawer");
  assert.match(vh.selector, /html\.is-island\.js-nav/,
    "the sheet only exists when nav.js runs, so its cap rides the same gate as its display — an ungated cap would clip the no-script flex row");
  for (const f of [vh, dvh]) {
    assert.match(f.rule, /var\(--nav-h\)/, "the sheet hangs under the pill, which sits inside the --nav-h stage");
    assert.match(f.rule, /14px/, "minus the gap between the pill's bottom and the sheet's top, or the cap overshoots");
    assert.match(f.rule, /max\(var\(--cookie-h,\s*0px\),\s*var\(--lead-h,\s*0px\)\)/,
      "the cookie notice covers the sheet's last row without this term — measured at 320px wide");
  }
  assert.match(vh.rule, /overflow:auto/, "the sheet must scroll, or the tail of eight rows is unreachable");
  assert.match(vh.rule, /overscroll-behavior:contain/, "a finger drag inside the sheet must not scroll the page behind it");
  const cond = enclosingMedia(vh.at);
  assert.match(cond, /max-width:\s*1199px/, `the sheet is the drawer only where the pill is at its 80px height (found @media ${cond})`);
  assert.ok(!/orientation\s*:/i.test(cond), "no orientation gate: a phone held upright is the case that broke last time");
});

test("the sheet's centring and its width are the same expression", () => {
  /* margin-inline-start is half the width, written out rather than pulled from a var. If the two
     ever disagree the sheet sits off-centre in the direction the margin points, on every phone. */
  const block = css.slice(css.indexOf("html.is-island.js-nav .nav__menu{display:none"), css.indexOf("island-drop"));
  const w = (block.match(/width:min\(340px,calc\(100vw - 26px\)\)/) || [])[0];
  assert.ok(w, "the sheet is 340px, capped to the viewport less a 26px gutter");
  assert.match(block, /margin-inline-start:calc\(min\(340px, 100vw - 26px\) \/ -2\)/,
    "and it is pulled back by half that same width — a transform would clip its fixed language panel");
});

test("no stale cap is left behind to disagree with either layer", () => {
  assert.ok(!/\.nav__menu\{[^}]*4\.5rem/.test(css),
    "the old short-landscape cap hardcoded 4.5rem against a header that measures 117-125px; kept, it is a second answer to the same question");
  assert.ok(!/html\.is-island[^}]*\.nav__menu\{[^}]*max-height:calc\(100vh - var\(--nav-h\) - max\(/.test(css),
    "the island cap must carry its own 14px gap term, not reuse the legacy drawer's arithmetic");
});

test("each cap is declared after the rule that positions its menu", () => {
  const pinned = css.indexOf(".nav__menu{position:fixed");
  assert.ok(pinned > -1, "the legacy drawer is pinned by a `position:fixed` rule — the sheet no longer says so?");
  assert.ok(legacy[0].at > pinned, "equal-specificity rules: the cap has to come later in the file than the pin, or the pin's box wins");
  assert.ok(island[1].at > island[0].at, "the dvh override must sit after its vh fallback — reversed, the fallback wins in every browser that understands dvh");
  const cond = enclosingMedia(island[1].at);
  assert.equal(cond, enclosingMedia(island[0].at), "both sheet lines must live in the same media block, or one of them applies at the desk width too");
});
