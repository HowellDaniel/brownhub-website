/*
 * The spinning seal in Home's hero artwork column.
 *
 * The owner asked for it on 2026-12-22: "enable my logo to be spinning with the name brownhub studio
 * and my slogan 'intellectual dezigns' all in block letters on my home where those 3 objects are
 * moving, like that of this website own" (the-pass-studio/basalt-and-barley), and then, for the nav,
 * "let it just be the logo spinning as it is when scrolling".
 *
 * What is easy to lose without anything noticing:
 *   - the lower arc's sweep flag. A textPath sets each glyph's "up" 90deg counter-clockwise from the
 *     path direction, so the bottom line only reads if that arc runs left-to-right UNDER the circle.
 *     Flip it back and the badge ships with INTELLECTUAL DEZIGNS upside down — every pixel still
 *     paints, and only a rotation number says otherwise.
 *   - the copy. "dezigns" is the owner's own spelling, not a typo to correct.
 *   - data-i18n-off. The ring is the studio's name, and translate.js only rewrites a node whose whole
 *     text is a dictionary key; an unkeyed span inside a translated page stays English by design.
 *   - the animation. Both the ring and the dotted well turn; a prefers-reduced-motion rule that
 *     stopped covering them would spin a badge in front of someone who asked not to see motion.
 *
 * The visual claims — the letters actually rasterise, they go all the way around the mark, no label
 * stands on them, the mark stays concentric — need a camera. Those live in tools/crest.mjs, which
 * drives headless Chrome over CDP and refuses on any of them.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(root, "index.html"), "utf8");
const css = readFileSync(path.join(root, "css/style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

const crest = html.match(/<div class="hero__crest"[\s\S]*?<\/div>\s*<\/div>/);

test("the seal stands in the hero's artwork column", () => {
  assert.ok(crest, "index.html holds a .hero__crest inside .hero__visual — that is where the three moving labels live, and where the owner pointed");
  const c = crest[0];
  assert.ok(/viewBox="0 0 200 200"/.test(c), "the badge is drawn in a 200-unit box so the arcs and the type scale together");
  assert.ok(/<img class="crest__mark" src="images\/logo\.png" alt=""/.test(c),
    "the studio's own mark sits in the middle, empty alt: it is decoration inside an aria-hidden column");
  assert.ok(/data-i18n-off/.test(c), "the ring's copy is not offered to the translators");
});

test("both arcs run left to right, and only the sweep flag differs", () => {
  const top = c(/id="bhArcTop" d="([^"]+)"/);
  const bot = c(/id="bhArcBot" d="([^"]+)"/);
  assert.equal(top, "M 26,100 A 74,74 0 0 1 174,100", "the upper arc starts left and ends right over the top");
  assert.equal(bot, "M 26,100 A 74,74 0 0 0 174,100",
    "the lower arc starts left and ends right UNDER the bottom. Sweep 1 here once put every glyph of " +
    "INTELLECTUAL DEZIGNS on its head: same ink, unreadable badge.");
  assert.ok(/startOffset="50%" text-anchor="middle"/.test(c(/id="bhArcTop"[\s\S]*?<\/text>/)),
    "each line is centred on its own arc, so the ring turns around a balanced pair of words");
});

test("the words are the owner's, in block letters", () => {
  const lines = [...crest[0].matchAll(/<textPath[^>]*>([^<]*)<\/textPath>/g)].map((m) => m[1]);
  assert.deepEqual(lines, ["BROWNHUB STUDIO", "INTELLECTUAL DEZIGNS"],
    "the name above the slogan, spelled as he spelled it — 'dezigns' is the brand, not a typo");
  assert.ok(lines.every((l) => l === l.toUpperCase()), "block letters, as asked");
});

test("the ring turns, and reduced motion still stops it", () => {
  assert.match(css, /\.crest__ring\{[^}]*animation:bh-crest-spin \d+s linear infinite/, "the group of type rotates at a constant rate — an eased spin looks like it is hunting");
  assert.match(css, /@keyframes bh-crest-spin\{to\{transform:rotate\(360deg\)\}\}/, "one full turn per period");
  assert.match(css, /\.crest__well\{[^}]*animation:bh-crest-spin/, "the dotted well turns with it, which is what makes the badge read as one object");
  const rm = css.match(/@media \(prefers-reduced-motion:reduce\)\{[^}]*\.hero__crest[^}]*\}/);
  assert.ok(rm && /\.crest__ring/.test(rm[0]) && /\.crest__well/.test(rm[0]),
    "the reduce rule names the crest, the ring and the well — animation:none on the wrapper alone leaves both spinning groups running");
});

test("the seal is sized to its column, not to the viewport", () => {
  /* The band clips at overflow:hidden and the three labels are pinned inside it, so a seal sized in
     vw can cover a label at one width and shrink to a sticker at another. Both breakpoints set a
     --crest share plus a px ceiling, and the rule consumes both. */
  assert.match(css, /\.hero__crest\{[^}]*height:min\(var\(--crest,78%\),var\(--crest-max,286px\)\)/,
    "the badge takes the smaller of the column's share and its own ceiling");
  assert.match(css, /\.hero__crest\{[^}]*aspect-ratio:1/, "and it stays round");
  assert.ok(/--crest:\d+%/.test(css), "each breakpoint states its own share");
});

function c(re) {
  const m = html.match(re);
  assert.ok(m, "index.html is missing " + re);
  return m[1] === undefined ? m[0] : m[1];
}
