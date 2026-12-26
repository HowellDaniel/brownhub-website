// Arriving at the home page on a phone used to be a dead screen. The welcome card is a dialog, so
// it parks the document with `body.promo-open{overflow:hidden}` — and at ≤640px the very same sheet
// promotes that dialog into a bottom sheet (`@media (max-width:640px){.promo{place-items:end center}}`),
// which is exactly where a thumb lands. A locked page under a full-width card with a 40px × in the
// corner is what a visitor calls "the scrolling is broken on mobile": Escape has no key, the
// backdrop is behind the card, and the only CTA goes to the studio's own offer.
//
// Measured in Blink at 390x844 with tools/phonescroll687.mjs (2026-12-26), which dispatches real
// Input.dispatchTouchEvent sequences rather than calling scrollTo — 48 realistic flicks on
// index.html as delivered gave `body overflow: hidden | CARD OPEN`, every one of the 48 moved the
// document 0–6px, and 0 of the 5,500 sampled frames advanced it. The same rig over HEAD reported
// exactly that and the same rig over this tree reports `overflow: visible`, ~530px per flick and 1
// dead drag (the hero video under the finger on drag #0). The pinned effects themselves are healthy
// on a phone once the page can move: catalog's shelf travelled 12444px sideways, engineering's
// 3294px, home's two shelves 2196px and 1830px, and the process story's slides 1026px across its
// four steps. The card was the whole complaint.
//
// So the card keeps its meaning and loses its grip on the narrow branch only: the page scrolls from
// the first flick, and the flick itself retires the sign. The desk behaviour the owner approved is
// untouched — `overflow:hidden` at the top level and no scroll dismissal there.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "css/style.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
const js = readFileSync(path.join(root, "js/promo.js"), "utf8");
const sheet = readFileSync(path.join(root, "css/style.min.css"), "utf8");

/* The body of the @-rule whose declarations match `needle`, brace-matched so a nested block cannot
   end the scan early. Comments are already blanked, so `{` and `}` only come from real syntax. */
function mediaBody(needle) {
  const re = /@media[^{]*\{/g;
  let m;
  while ((m = re.exec(css))) {
    let depth = 1, i = m.index + m[0].length;
    for (; i < css.length && depth; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") depth--;
    }
    const body = css.slice(m.index + m[0].length, i);
    if (new RegExp(needle).test(body)) return { cond: m[0].replace(/\{$/, "").trim(), body };
  }
  return null;
}

test("the desk keeps parking the page behind the card", () => {
  assert.match(css, /^body\.promo-open\{overflow:hidden\}$/m,
    "the top-level scroll lock is gone, so a desk dialog now scrolls its background");
});

test("the branch that turns the card into a bottom sheet releases the lock", () => {
  const block = mediaBody("\\.promo\\{place-items:end center");
  assert.ok(block, "no @media block seats the card with .promo{place-items:end center}");
  assert.match(block.cond, /@media\s*\(max-width:\s*640px\)/,
    `the sheet is seated by "${block.cond}", which promo.js does not read`);
  const lock = block.body.match(/body\.promo-open\{([^}]*)\}/);
  assert.ok(lock, "the sheet branch parks the page for a finger that has nowhere else to land");
  assert.match(lock[1], /overflow\s*:\s*visible/, `body.promo-open is "${lock[1].trim()}" — the page still cannot scroll`);
});

test("a scroll retires the card on that branch, and only there", () => {
  assert.match(js, /matchMedia\("\(\s*max-width:\s*640px\s*\)"\)/,
    "promo.js does not read the same width the sheet uses to seat the card, so the two can drift");
  assert.match(js, /addEventListener\("scroll",[\s\S]{0,160}\{ passive: true \}\)/,
    "nothing listens for the visitor scrolling away");
  assert.match(js, /removeEventListener\("scroll"/,
    "the scroll watcher outlives the card and dismisses it later for nothing");
  const arm = js.slice(js.indexOf("function show()"), js.indexOf("function hide()"));
  assert.match(arm, /if \(!narrow\.matches\) return;/,
    "the watcher is armed even where the page is locked, so it can never fire — or fires over a desk modal");
  const fire = js.slice(js.indexOf("function onScroll"));
  assert.ok(fire.length > 40, "onScroll is missing, so the watchers bypass the card's own dismissal path");
  for (const h of ["onScroll", "onDrag"]) {
    const at = fire.indexOf("function " + h);
    assert.ok(at >= 0, h + " is missing, so nothing retires the card");
    assert.match(fire.slice(at).split("\n  }")[0], /\bhide\(\);/,
      h + " does not retire the card through hide(), so promo-open and the padding can drift");
  }
  assert.match(fire, /if \(box\.hidden\) return;/,
    "a watcher fires after the card is gone instead of being withdrawn with it");
});

/* The document listener alone does not free a thumb. The sheet is `overflow-y:auto` with
   `overscroll-behavior:contain`, so a drag that starts on it — which is where it sits — is spent
   inside the card and the document never moves. A second watcher takes the same gesture on the sheet
   itself and retires the card, except while the card still has text left to read in that direction. */
test("a drag over the sheet is not swallowed by it", () => {
  assert.match(js, /addEventListener\("touchmove",[\s\S]{0,200}\{ passive: true \}\)/,
    "a swipe that starts on the card scrolls the card and leaves the page parked");
  assert.match(js, /removeEventListener\("touchmove"/,
    "the drag watcher outlives the card");
  assert.match(js, /scrollHeight - card\.clientHeight/,
    "a card with text left to read is dismissed instead of scrolled");
  assert.match(js, /card\.scrollTop > 0/,
    "reading back up inside the card throws it away");
});

test("the shipped sheet carries the same release", () => {
  assert.match(sheet, /@media \(max-width:640px\)\{[^@]*body\.promo-open\{overflow:visible\}/,
    "css/style.min.css was not rebuilt after the source changed");
});
