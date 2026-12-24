// "The scrolling freezes." It is not a scroll lock — scrollY answers exactly as asked. It is the
// pinned layer reserving a viewport of scroll per page and then spending none of it continuously:
// both drivers compute a CONTINUOUS progress and throw the fraction away with Math.round, so the
// track holds dead still and teleports at the boundary.
//
// Proof is one instrument walked over both builds on the same day with the same settings, fine
// enough to see a teleport (tools/pandead679.mjs --div=26, ~125px steps against a ~430-630px page,
// reading the pan relative to the track's own container and judging only the STUCK length):
//
//   share of the pinned length that paints no track motion
//                        LIVE (rounded)            LOCAL (this fix)
//   phone 390x844
//     index .shots         45%  (1,123px)               0%
//     index .exp           47%  (1,041px)                0%
//     index .pstory        39%  (639px)                  0%
//     engineering grid     23%  (926px)                  0%
//   desk 1440x900
//     index .shots         45%  (2,281px)                0%
//     index .exp           52%  (2,163px)                0%
//     index .pstory        55%  (1,379px)                0%
//     engineering grid     21%  (1,611px)                0%
//     catalog grid (34pp)   4%  (1,106px)                0%
//
// The live dead windows recur at each page boundary — 7,843..7,968, 8,217..8,467, 8,717..8,841 —
// which is the teleport signature rather than a slow ramp. Coarse sampling hides it: at the default
// --div=10 the same live bands read ~0% dead because a 324px step lands on nearly every jump, so any
// before/after must quote the fine walk.
//
// tools/scrollfreeze677.mjs (a whole-page pass) is NOT this fix's evidence. Judging every node in view
// as "content", it called the same window frozen on the broken and the fixed build alike, because the
// still node there is one class-less paragraph inside the fixed bottom ask queue. Fixed ancestry and
// hold-plate artwork are excluded now (that alone took index.html from 7 dead steps to 1 on live and
// 0 on local), and tools/platefreeze680.mjs settles the surviving windows by splitting the reading
// matter from the parked plate: through 17080..17900 the words travel 90px of a 90px step on every
// step, while the plate holds — which is the effect css/style.css .hold-plate was written to produce.
//
// Nothing is broken, so there is no console error and no failing test: only the motion measure
// sees it. The fix keeps the RAIL discrete — a stone that flickers between two pages tells the
// reader nothing, and inert/aria-current must follow the page that is centred — while the track
// itself is pulled by the unrounded progress, which is what the author's own note in
// Band.prototype.set already asked for: "the page the wheel hands over is held exactly where the
// scroll put it, so a scrub stays tight".

//
// A band that turns by itself (catalog's #featured, data-pin-auto) is driven by a clock with a
// glide, so the glide must survive: the scrub belongs to the frames the visitor is steering.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const pin = strip(readFileSync(path.join(root, "js/pinband.js"), "utf8"));
const story = strip(readFileSync(path.join(root, "js/pstory.js"), "utf8"));
const css = strip(readFileSync(path.join(root, "css/style.css"), "utf8"));

/* The source text from `from` to the brace that closes it. */
function block(text, from, what) {
  const open = text.indexOf("{", from);
  assert.ok(open >= 0, "no " + what + " to read");
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(from, i + 1);
  }
  assert.fail("unbalanced " + what);
}

test("pinband: the strip is placed by an interpolated page coordinate, not only by whole pages", () => {
  const at = pin.indexOf("Band.prototype.pull");
  assert.ok(at >= 0, "pinband has no pull() to place the strip at a fractional page");
  const body = block(pin, at, "pull body");
  assert.ok(/this\.at\b/.test(body) && /at\[/.test(body), "pull() never reads the page offset table, so it cannot interpolate");
  assert.ok(/Math\.floor/.test(body), "pull() does not find the page it sits between");
  /* interpolating needs BOTH neighbours, or the shelf moves in unit steps again */
  assert.ok(/at\[[^\]]*\]\s*\+|\+\s*\(?\s*this\.at\[k\s*\+\s*1\]/.test(body.replace(/\s+/g, " ")) ||
    /-\s*this\.at\[k\s*\+\s*1\]|\[\s*k\s*\+\s*1\s*\]/.test(body),
    "pull() interpolates against nothing — it needs at[k+1] to travel between pages");
});

test("pinband: the wheel path hands the fractional page to the track", () => {
  const at = pin.indexOf("Band.prototype.follow");
  assert.ok(at >= 0, "no follow()");
  const body = block(pin, at, "follow body");
  const page = body.match(/const\s+p\s*=\s*[^;]+;/);
  assert.ok(page, "follow() computes no unrounded page coordinate");
  assert.ok(!/Math\.round\(clamp/.test(body), "follow() still rounds the progress it measures the pan by");
  assert.ok(/this\.pull\(/.test(body), "follow() never asks the strip to travel");
  /* the rail stays discrete: aria-current, data-active and inert follow the centred page */
  assert.ok(/this\.set\(/.test(body), "follow() dropped the discrete page state the rail reads");
});

test("pinband: a scrub kills the stylesheet's own glide, a clock glide still runs", () => {
  const at = pin.indexOf("Band.prototype.pull");
  assert.ok(at >= 0, "no pull()");
  const body = block(pin, at, "pull body");
  /* `transition = ""` does NOT silence motion here — it removes the inline value and lets the
     sheet's own rule fall back in, and css/style.css arms `translate .55s` on exactly these
     strips. The rail would then keep sliding for half a second after the wheel stopped. */
  assert.ok(/transition\s*=\s*"none"/.test(body),
    "pull() does not write an explicit `none`, so .pinband--paged's translate .55s chases every wheel frame");
  const glide = pin.indexOf("Band.prototype.set");
  assert.ok(/transition\s*=\s*glide\s*\?\s*GLIDE/.test(pin.slice(glide, glide + 900)),
    "the self-turning shelf lost the glide that carries its clock");
  /* and the rule pull() is fighting has to still be there for that to mean anything */
  const paged = css.slice(css.indexOf(".pinband--paged .pinband__window .shots"));
  assert.ok(/transition:translate \.55s/.test(paged.slice(0, 700)),
    "the paged strips no longer carry a translate transition, so pull()'s `none` guards nothing");
});

test("pinband: an auto band keeps its monotone walk while the wheel travels it", () => {
  const body = block(pin, pin.indexOf("Band.prototype.follow"), "follow body");
  assert.ok(/this\.auto/.test(body), "follow() no longer separates the clock-driven band from the wheel-driven one");
  assert.ok(/down\s*&&/.test(body),
    "the walk lost its no-rewind rule: scrolling down past a clock-shown page must not drag the shelf backwards");
});

test("pstory: --pstep takes the continuous progress the rail reads as a whole step", () => {
  const at = story.indexOf("function follow()");
  assert.ok(at >= 0, "no follow()");
  const body = block(story, at, "follow body");
  assert.ok(/--pstep/.test(body),
    "follow() no longer writes --pstep, which is the only number the CSS pans the stage by");
  assert.ok(/toFixed/.test(body),
    "--pstep is written as a whole step again — the story holds still for a viewport, then teleports");
  assert.ok(/set\(/.test(body), "follow() stopped handing the discrete step to the rail");
});

test("pstory: the set() guard cannot starve the pan of a frame", () => {
  /* set() returns early while the rounded index is unchanged, which is most frames of a scrub.
     If the pan lived behind that guard, the track would move once per page — the original defect. */
  const at = story.indexOf("function set(");
  assert.ok(at >= 0, "no set()");
  const body = block(story, at, "set body");
  assert.ok(!/--pstep/.test(body),
    "set() still owns --pstep: its `i === index` early return swallows every scrub frame between pages");
});

test("css: a scrubbed stage does not animate the value the scroll already animates", () => {
  const slide = css.slice(css.indexOf("html.js-pstory .pstory__slide{"));
  const rule = slide.slice(0, slide.indexOf("}") + 1);
  assert.ok(/translate:calc\(\(var\(--at,0\)\s*-\s*var\(--pstep,0\)\)/.test(rule),
    "the stage no longer derives its pan from --pstep, so a fractional step cannot move it");
  assert.ok(!/transition:[^;]*translate/.test(rule),
    "a .5s translate transition chases every wheel frame: the track lags half a second behind the scroll");
});

test("the pinned layer still reserves its scroll and its discrete pages", () => {
  /* regression guard for the other half of the design: a band that pans continuously still needs
     the scroll length to pan across, or the story collapses into one screen. */
  assert.ok(/--pin-pages/.test(pin), "pinband stopped handing CSS the page count that sizes the run");
  assert.ok(/--pin-page-h/.test(pin), "pinband stopped handing the narrow layout its per-page length");
  assert.ok(/height:calc\(3 \* \(100vh - var\(--nav-h\)\)\)/.test(css),
    "the story's run no longer reserves the scroll its steps spend");
});
