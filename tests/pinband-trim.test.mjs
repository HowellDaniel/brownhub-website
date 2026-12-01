// A pinned stage trims the picture to pay for the room it lacks, and it must take the money
// from the card that costs the room. Measured on the working tree at 390x844 in Blink
// (tools/phonefx.mjs plus a one-run pass recorder over js/pinband.js, catalog.html, 2026-11-30),
// with the reader walking the page so the band was asked its first real question at t=3238ms:
//
//   owed=368px  room=376px  row=514px  over=138px  floor=150px
//   cards[0]'s picture = 273px   ->  gives 123px, debt 15px  ->  stand aside, plain grid
//   the row's own picture = 380px ->  gives 138px, debt  0px  ->  the stage stands
//
// `row()` answers with the tallest card in the set and `stack()` with the tallest row, but
// `trim()` measured the picture of `cards[0]`. On a shelf whose mats are cut to each picture's
// own ratio — catalog's 35 items mix portrait and landscape — those are not the same card, so
// the driver subtracted the shortfall from a picture that was never what overflowed, found a
// 15px debt it could have paid, and tore the stage down. The sideways pan and the media's 3D
// turn live only on a paged band, so both were dead on every phone visit to the catalog while
// home's two shelves stood untouched.
//
// The rule: the card that sets the row is the card whose picture is asked to give.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const src = strip(readFileSync(path.join(root, "js/pinband.js"), "utf8"));

const at = (re, what) => {
  const found = src.search(re);
  assert.ok(found >= 0, `js/pinband.js: ${what} is not in the driver`);
  return found;
};

/* The text between the braces the block starting at `from` opens and closes. */
function block(text, from) {
  const open = text.indexOf("{", from);
  assert.ok(open >= 0, "no block to read");
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  assert.fail("unbalanced block");
}

/* The ledger is plain arithmetic on three numbers, so the test runs the production text instead
   of paraphrasing it — the way tests/stage-freeze.test.mjs runs the freeze rule. The gates keep
   that text a function of its arguments: no operator this file has not enumerated, and nothing
   that could reach outside them. Quotes are allowed because the second reader names a selector. */
const SAFE = /^[A-Za-z0-9_[\]().,=<>?\s|&+;"-]+$/;
const FORBIDDEN = /\b(require|import|export|globalThis|process|Function|eval|window|document|fetch|this|new|await|async|Math[^.])/;

test("the picture pays what the row owes, once it is asked of the right card", () => {
  const start = at(/const pay = \(over, h, floor\) =>/, "the picture ledger");
  const body = block(src, start);
  assert.ok(SAFE.test(body.trim()), "js/pinband.js: the ledger reaches past its three numbers");
  assert.ok(!FORBIDDEN.test(body), "js/pinband.js: the ledger is not plain arithmetic on its arguments");
  const pay = new Function("over", "h", "floor", body);

  // The reading that killed the stage: 138px short, the first card's 273px picture, a 150px floor.
  assert.deepEqual(pay(138, 273, 150), [150, 15], "js/pinband.js: the first card's picture books a debt");

  // The same 138px asked of the card that made the row 514 tall: it gives 138 and owes nothing.
  assert.deepEqual(pay(138, 380, 150), [242, 0], "js/pinband.js: the row's own picture cannot pay its shortfall");

  // Rounding down is the law the driver already states: a shortfall is a whole pixel or it is
  // nothing. Half a pixel of unfilled room is what turned a standing 1440x900 shelf into a grid.
  assert.deepEqual(pay(31.5, 548, 230), [516, 0], "js/pinband.js: a fractional give leaves a debt behind");

  // A picture already at the floor has nothing left to give, and the stage really is impossible.
  assert.deepEqual(pay(200, 150, 150), [150, 200], "js/pinband.js: a maxed picture is not reported as paid");

  // Nothing owed, nothing given: a row that fits is not handed a cut.
  assert.deepEqual(pay(0, 380, 150), [380, 0], "js/pinband.js: a fitting row is still trimmed");
});

test("the card that sets the row is the card trim() measures", () => {
  const trim = block(src, at(/Band\.prototype\.trim = function/, "trim()"));
  assert.match(trim, /this\.tall \|\| this\.cards\[0\]/,
    "js/pinband.js: trim() measures a card other than the one that set the row");
  assert.match(trim, /pay\(over, h, floor\)/, "js/pinband.js: trim() does not ask the ledger");
  // And the ledger is asked after the row was measured, not before it exists.
  at(/Band\.prototype\.layout = function[\s\S]*?const cut = this\.trim\(h - room\);/, "the cut asked of a measured row");
});

test("both axes name the card that made the row its height", () => {
  for (const [name, re, hand] of [["row()", /Band\.prototype\.row = function/, /return high;/],
    ["stack()", /Band\.prototype\.stack = function/, /return h;/]]) {
    const body = block(src, at(re, name));
    assert.match(body, /this\.tall = /, `js/pinband.js: ${name} returns a height without naming the card that set it`);
    assert.ok(body.search(/this\.tall = /) < body.search(hand),
      `js/pinband.js: ${name} hands back its height before recording the row-setter`);
  }
  /* The band starts every pass knowing nothing, so a card that left the shelf — a filter, a
     hidden item — is never still the one held back for the next measurement. */
  const init = block(src, at(/function Band\(band\)/, "the band constructor"));
  assert.match(init, /this\.tall = null;/, "js/pinband.js: a band is built without a row-setter");
  const layout = block(src, at(/Band\.prototype\.layout = function/, "layout()"));
  assert.match(layout, /this\.tall = null;/, "js/pinband.js: a pass starts with a stale row-setter");
});

test("a band laid plain holds no card back for the next pass", () => {
  const aside = block(src, at(/Band\.prototype\.standAside = function/, "standAside()"));
  assert.match(aside, /this\.tall = null;/, "js/pinband.js: going plain keeps a card from the shelf it left");
});

/* Which card is `this.tall`? The name answers "whose picture did the row get its height from",
   and a shelf aligned by stretch cannot answer that from a card's box: every card in the row
   reports the tallest neighbour's height. Measured on catalog.html at 390x844 (2026-11-30), the
   35-card shelf's first cards stood 384 tall on their own and reported 514 — the height of the
   print-sample cards beside them, whose 608x1081 clips hold a 380px mat against the flyers' 273.
   Named by `offsetHeight` with a strict `>`, the first card won that tie, trim() read its 273px
   picture, and the 138px shortfall it could not pay tore the stage down. */
test("the row-setter is picked by the picture trim() shrinks, not by the box stretch inflates", () => {
  at(/const give = \(c\) =>/, "the picture reader");
  const body = src.match(/^\s*const give = \(c\) => ([^;]+);/m);
  assert.ok(body, "js/pinband.js: the picture reader is not a single expression");
  assert.ok(SAFE.test(body[1]), "js/pinband.js: the picture reader reaches past the card");
  assert.ok(!FORBIDDEN.test(body[1]), "js/pinband.js: the picture reader is not a plain measurement");
  const give = new Function("c", "return " + body[1]);

  // A card stretched to 514 by its neighbours is still worth the 273 of picture it carries.
  const stretched = {
    offsetHeight: 514,
    querySelector: () => ({ offsetHeight: 273, getBoundingClientRect: () => ({ height: 273.328 }) }),
  };
  assert.equal(give(stretched), 273, "js/pinband.js: the reader reports the stretched box, not the picture");

  // A card with no mat is measured on itself, which is the reading trim() already makes: the
  // experience rail's `.exp__card` is the element `--pin-media-h` shortens (css/style.css:2942).
  const bare = { offsetHeight: 514, querySelector: () => null, getBoundingClientRect: () => ({ height: 300 }) };
  assert.equal(give(bare), 514, "js/pinband.js: a card without a .media has nothing to give");

  // trim() asks the same number the picker compared, so the two cannot land on different cards.
  const trim = block(src, at(/Band\.prototype\.trim = function/, "trim()"));
  assert.match(trim, /give\(card\)/, "js/pinband.js: trim() reads a picture the picker never compared");

  for (const [name, re, loopRe] of [["row()", /Band\.prototype\.row = function/, /this\.cards\.forEach/],
    ["stack()", /Band\.prototype\.stack = function/, /row\.forEach/]]) {
    const fn = block(src, at(re, name));
    assert.match(fn.slice(fn.search(loopRe)), /give\(c\)/,
      `js/pinband.js: ${name} names the row-setter off a box every card in the row is stretched to`);
    // The row's own height stays the real box — that is the number the stage is measured against.
    assert.match(fn, /high = c\.offsetHeight|bottom = end/, `js/pinband.js: ${name} stops reporting the row height`);
  }

  const row = block(src, at(/Band\.prototype\.row = function/, "row()"));
  assert.doesNotMatch(row, /c\.offsetHeight > high\) \{[^}]*this\.tall = c/,
    "js/pinband.js: the sideways tie-break still hands the row to the first stretched card");
});

/* Which box the picture is counted in. `pay()` hands its answer back as `--pin-media-h`, and every
   consumer of that number treats it as a layout height: css/style.css:2941 `.media{height:var
   (--pin-media-h,auto)}`, :2942 `.exp__card{height:var(--pin-media-h,…)}`, and :4141 which spends it
   again as a WIDTH (`--mat-fit:calc((var(--pin-media-h,10000px) - 20px) * …)`). Reading the picture
   with `getBoundingClientRect()` counts it in the box the shelf's 3D turn paints it in, which on a
   paged band is taller than the box it lays out in — 2.4% at the 342px card a 390px viewport writes.
   So the ledger subtracted the row's shortfall from an inflated number and handed the inflated
   difference back as a layout height: the card gave up less room than it was charged for. Measured
   on the working tree at 390x844 in Blink with the band settled (/tmp/turnfit.mjs, 2026-11-30),
   every paged shelf then stood taller than the window clipping it before any of the turn's own
   growth was counted — catalog #featured 380 of layout against 376 of window, engineering
   #web-catalog 361 against 356, home #customer-experience 359 against 354. */
test("the picture is billed in the box it lays out in, not the one the turn paints", () => {
  const line = src.match(/^\s*const give = \(c\) => ([^;]+);/m);
  assert.ok(line, "js/pinband.js: the picture reader is not a single expression");
  assert.doesNotMatch(line[1], /getBoundingClientRect/,
    "js/pinband.js: the picture is billed in its painted box, which --pin-media-h cannot hold");
  const give = new Function("c", "return " + line[1]);

  // The 390px phone's card: laid out 276 tall, painted 282.6 by the eight-degree turn. trim() can
  // only ever write the first number, so it is the only one worth asking for.
  const turned = {
    querySelector: () => ({ offsetHeight: 276, getBoundingClientRect: () => ({ height: 282.6 }) }),
  };
  assert.equal(give(turned), 276, "js/pinband.js: a lean is counted twice — once in the bill, once in the paint");
});

/* The lean is the desk's own problem, and the desk already solves it. css/style.css:3263: "A turned
   card paints taller than the box it stands in — measured, 27px off the top of each near corner was
   being sheared away by the window's own clip — and standing the card back by the same fraction the
   turn brings it forward puts the corner home again", which is what `--turn-fit:0.89` (style.css:
   3236) is for. The phone block answered the same clip with `--turn-fit:1` on the theory that eight
   degrees is "too shallow to lift the near corner out". Measured at 390x844 in Blink on the settled
   band, it is not: catalog #featured painted 389 tall into a window 376 and lost 13px across its two
   near corners, and the same clip took 15px on home #portfolio, 14px on #customer-experience and
   13px on engineering #web-catalog. The gain is a function of the CARD's own width — a perspective
   of 1000px brings the near edge forward by (w/2)·sin θ — so one constant cannot serve the whole
   range the phone query covers: 0.976 at the 342px a 390px viewport writes, 0.955 at the 640px of
   `--pin-one-w` a 719px viewport reaches. Every card has to be stood back by its own number, and
   never past the number CSS already chose (0.89 on a desk is tighter than its own 0.893, so a desk
   card must come out of this exactly as it went in). */
test("every turning card is stood back by exactly its own turn", () => {
  const start = at(/const standBack = \(w, deg, persp\) =>/, "the stand-back");
  const body = block(src, start);
  // The formula is plain arithmetic on three numbers, so this runs the driver's text.
  const MATH = /^[A-Za-z0-9_[\]().,=<>?\s|&+;:!*/-]+$/;
  assert.ok(MATH.test(body.trim()), "js/pinband.js: the stand-back reaches past the card's own turn");
  assert.ok(!/\b(require|import|window|document|this|new|eval|Function)\b/.test(body),
    "js/pinband.js: the stand-back is not a function of its arguments");
  const standBack = new Function("w", "deg", "persp", body);

  assert.equal(standBack(342, 8, 1000), 0.976, "js/pinband.js: the 390px phone's card is not stood back far enough");
  assert.equal(standBack(640, 8, 1000), 0.955, "js/pinband.js: the widest card a phone reaches is not stood back far enough");
  // Rounded DOWN, because a stand-back that rounds the wrong way leaves a corner outside the clip:
  // the desk shelf's 0.893 needs 0.893 or tighter, and the same rounding is what `pay()` obeys.
  assert.equal(standBack(620, 20, 1000), 0.893, "js/pinband.js: a stand-back rounded up still cuts the corner");
  // No turn, nothing to cancel: a band laid plain, and a shelf whose CSS never leaned it, keep the
  // scale the stylesheet gave them.
  assert.equal(standBack(640, 0, 1000), 1, "js/pinband.js: a flat card is stood back anyway");
  assert.equal(standBack(640, 8, 0), 1, "js/pinband.js: a band with no perspective is given a guess");
  // A sign never matters — the odd and even cards lean opposite ways and gain the same height.
  assert.equal(standBack(640, -8, 1000), 0.955, "js/pinband.js: an even card's lean is counted backwards");

  /* Where it is written decides whether it is obeyed. The rule that leans the card
     (`.pinband--paged .pinband__window .cards>*`) declares `--turn-fit` on the card itself, and an
     inherited value from the strip loses to a declaration on the element — so the number has to
     land on the card, be read from the card, and come off again when the band gives the shelf back. */
  const row = block(src, at(/Band\.prototype\.row = function/, "row()"));
  assert.match(row, /c\.style\.setProperty\("--turn-fit"/,
    "js/pinband.js: a stand-back written on the strip loses to the card's own declaration");
  assert.match(row, /getComputedStyle\((c|probe|this\.cards\[0\])\)/,
    "js/pinband.js: the turn is not read off a card at all");
  assert.doesNotMatch(row, /getComputedStyle\(this\.band\)[\s\S]{0,90}--turn-/,
    "js/pinband.js: --turn-deg read off the band never sees the phone's eight degrees");
  assert.match(row, /if \(leans\[i\] < chose\)/,
    "js/pinband.js: a stand-back overrides the scale CSS already chose instead of tightening it");
  const uncard = block(src, at(/Band\.prototype\.uncard = function/, "uncard()"));
  assert.match(uncard, /removeProperty\("--turn-fit"\)/,
    "js/pinband.js: a band laid plain keeps the stand-back of the shelf it was");
});

/* `chose` is meant to be the scale the stylesheet declared, and the driver is the only inline writer
   of --turn-fit anywhere in the repo — so reading a card's computed value while it still wears the
   number a previous pass published measures the driver against itself. The next pass then finds
   0.976 < 0.976 false, strips the property, and the corner goes back under the clip: the band
   oscillates, and which side it settles on is only how many re-layouts it has had. Measured on
   index.html at 390x844 in Blink (/tmp/turnfit.mjs, 2026-11-30), #portfolio answered fit=1 and lost
   4px top and 4px bottom to its window while #customer-experience — one pass fewer — held every
   corner, and the same pair swapped at 340px. Taking the publish off the reading card first makes
   the comparison mean what it says: the stylesheet's number, come what may. */
test("the stand-back is clamped against the stylesheet, never against its own last answer", () => {
  const row = block(src, at(/Band\.prototype\.row = function/, "row()"));
  const cleared = row.search(/\.style\.removeProperty\("--turn-fit"\)/);
  const read = row.search(/getComputedStyle\((probe|c)\)/);
  assert.ok(cleared >= 0, "js/pinband.js: the reading card is not stripped of its published scale");
  assert.ok(read >= 0, "js/pinband.js: the turn is not read off a card");
  assert.ok(cleared < read,
    "js/pinband.js: --turn-fit is read while the card still wears the driver's own last answer");
  /* The strip has to be paid back by the write pass that follows, or the card the band measured
     with ends the pass with no stand-back at all. */
  assert.match(row.slice(read), /setProperty\("--turn-fit"/,
    "js/pinband.js: stripping the reading card's publish leaves it standing with none");
});
