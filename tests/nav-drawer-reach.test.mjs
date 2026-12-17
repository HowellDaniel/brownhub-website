/*
 * The stacked nav drawer has to be reachable at every phone shape.
 *
 * The drawer is declared at css/style.css:34 as `position:fixed;inset:<nav-h> 0 auto 0` —
 * anchored to the top, with no height limit. Its items are a vertical list, and the row count
 * grew when Luggage joined the markup, so on a short screen the list is now taller than the
 * viewport and the tail (Luggage, the Contact CTA) sits below the fold of a panel that cannot
 * scroll: at 320x568 the Luggage line measures y=597 and is unreachable by touch.
 *
 * A height cap did exist, but only inside
 * `@media (orientation:landscape) and (max-height:520px)` — a portrait phone never enters that
 * query, so the rule that was supposed to protect the drawer protected only a rotated one, and
 * it subtracted a hardcoded 4.5rem while the header the drawer hangs under is 117-125px.
 *
 * One rule, keyed to the width the drawer actually appears at, owns the drawer height now. It
 * subtracts --nav-h (the contract every layer under the nav reads) and the tallest fixed layer
 * at the bottom edge (--cookie-h / --lead-h), because the cookie notice is z-index 9990 over a
 * z-index 100 header: without that term the last visible row is still covered, which is what
 * 375x667 showed.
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

/** Every `.nav__menu{...}` block that sets max-height, with its offset and text. */
function caps() {
  const out = [];
  const re = /\.nav__menu\{[^}]*\}/g;
  let m;
  while ((m = re.exec(css))) {
    if (/max-height:/.test(m[0])) out.push({ at: m.index, rule: m[0] });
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

test("exactly one rule decides how tall the nav drawer may be", () => {
  assert.equal(found.length, 1,
    `a drawer with two height caps is a drawer whose real cap depends on file order — found ${found.length}: ${found.map((f) => f.rule.slice(0, 70)).join(" | ")}`);
});

test("that cap is keyed to the drawer's own width, not to orientation", () => {
  assert.ok(found.length, "no .nav__menu max-height rule exists at all");
  const cond = enclosingMedia(found[0].at);
  assert.ok(cond, "the drawer cap must live inside a media query, because the drawer is only stacked below 1180px");
  assert.match(cond, /max-width:\s*1180px/, `the cap must apply wherever the drawer is stacked (found @media ${cond})`);
  assert.ok(!/orientation\s*:/i.test(cond),
    `an orientation-keyed cap is inert in portrait, which is every phone held upright (found @media ${cond})`);
});

test("the cap subtracts the header and the bottom layers it shares the screen with", () => {
  const rule = found[0].rule;
  assert.match(rule, /max-height:calc\(100vh - [^)]*\bvar\(--nav-h\b\)/,
    "a vh fallback first, and it must reserve --nav-h: the drawer is pinned at inset-top var(--nav-h), so a cap that ignores it overshoots the viewport");
  assert.match(rule, /max-height:calc\(100dvh - [^)]*\bvar\(--nav-h\b\)/,
    "the dvh override has to match the vh line, or a browser that understands dvh keeps the stale fallback");
  assert.match(rule, /max\(var\(--cookie-h,\s*0px\),\s*var\(--lead-h,\s*0px\)\)/,
    "the cookie notice (z-index 9990) and the lead card paint over the drawer's tail, so the cap has to stop above whichever is up");
  assert.match(rule, /overflow-y:auto/,
    "capping the height without scroll still leaves the last links unreachable");
  assert.match(rule, /overscroll-behavior:contain/,
    "the page behind a finger drag would otherwise scroll away while the visitor is reading the menu");
});

test("the landscape-only cap is gone rather than left behind to disagree", () => {
  assert.ok(!/\.nav__menu\{[^}]*4\.5rem/.test(css),
    "the old short-landscape cap hardcoded 4.5rem against a header that measures 117-125px; kept, it is a second answer to the same question");
});

test("the cap is declared after the rule that pins the drawer, so the cascade agrees", () => {
  const pinned = css.indexOf(".nav__menu{position:fixed");
  assert.ok(pinned > -1, "the drawer is pinned by a `position:fixed` rule — the sheet no longer says so?");
  assert.ok(found[0].at > pinned, "equal-specificity rules: the cap has to come later in the file than the pin, or the pin's box wins");
});
