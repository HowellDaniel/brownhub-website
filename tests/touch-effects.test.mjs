// A cursor gets two things from this stylesheet that a finger has to be given back: the motion
// itself, and a rule that takes the motion away again when the pointer leaves. The second half is
// the one that breaks. `css/style.css` grants the phone press feedback in one `@media (hover:none)`
// block (3976-4044: 252ed9f opened it, this patch extended it) and a second at the tail (6411-6467),
// but rules outside either set a transform on `:hover` with a
// selector those blocks never name, or name with less specificity — so on a phone the card lifts,
// the tap ends, and the lift stays. On the pinned shelves that is worse than cosmetic: the pan
// paints through the stage's `overflow:hidden` clip, so a card parked 3px out of its row leans
// over the window edge it was just measured against.
//
// Measured in Blink at 390x844 on the pre-patch tree (tools/phonefx.mjs, 2026-11-30), tapping each
// and reading getComputedStyle().transform 400ms after the finger left. Left column is the rule's
// line then, with what a phone was left holding; right column is where the answer lives now.
//
//   .card / .feature on home    5924  matrix(1,0,0,1,0,-4)  → gated hover:hover at 5946, pressed 6462
//   light theme cards           5603  matrix(1,0,0,1,0,-4)  → gated hover:hover at 5622, pressed 6464
//   .shot in a paged shelf      3281  3D, m42=-3            → restated 6417 with --turn/--turn-fit, pressed 6419
//   .chat-widget__toggle       5970+133  matrix(1.08,…,0,0)  → restates var(--lift) 6442, pressed 6446
//   .collection                2318  matrix(1,0,0,1,0,-3)  → 4033, transform only, .is-on ring kept
//   .company--out              4541  matrix(1,0,0,1,0,-2)  → answered 6423, pressed 6424
//   .eng-sectors li            2287  matrix(1,0,0,1,0,-3)  → 4034 (it was named only under reduced motion)
//   .proof__card               6347  matrix(1,0,0,1,0,-3)  → answered 6423, pressed 6425
//   .tool / .more-item / .msg-mic / .filter__btn / .footer-social a — 4033, 4035-4041
//
// Two of these — home's cyan lift and the light-theme card pool — are not neutralised at all. Each
// is one wide `:is(…)` chain at (0,3,1)/(0,7,1); an `@media (hover:none)` rule that out-ranks it
// necessarily out-ranks the press twin meant to replace it, and a touch answer naming `:is()` cannot
// be matched to its base by this file's `answers()` at all. They are gated by capability instead,
// and the press earns the same movement from a separate rule.
//
// The rule these tests hold: a transform a cursor moves an element with must be answered inside
// `@media (hover:none)` by a rule that wins the cascade — same element, same property, equal
// specificity and later in the file, or higher. And where the move is the site's own press
// language (the glass sheen, the footer underline, the primary button's sweep, the assistant's
// halo), the press has to earn it back rather than only lose it.
//
// Opacity-only hovers are deliberately outside this gate: a stuck tint on a thumbnail or a code
// tab clears on the next tap and moves nothing. The `.story-rail` and `.social-rail` labels stay
// desk-only by the owner's ruling, recorded at the head of the touch block.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Comments blanked, not dropped, so `at` is the real line number in the file.
const raw = readFileSync(path.join(root, "css/style.css"), "utf8");
const css = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
/* haul.html dresses itself: its whole sheet is one inline <style>, copied with the tokens, and it
   carries hover rules style.css never sees. A finger leaves that page marked too, so the same gates
   read it — padded to the tag's own line so an assertion names the real line in the file. */
const haulFile = readFileSync(path.join(root, "haul.html"), "utf8");
const haulBody = (haulFile.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
const haul = "\n".repeat(haulFile.slice(0, haulFile.indexOf("<style>") + 7).split("\n").length - 1)
  + haulBody.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/* Every declaration block, with the @-conditions wrapping it, the line it opens on, and the
   selector flattened to the elements it can actually paint. */
function parse(text) {
  const line = (i) => text.slice(0, i).split("\n").length;
  const out = [];
  const st = [];
  let p = 0;
  while (p < text.length) {
    const open = text.indexOf("{", p);
    if (open < 0) break;
    while (st.length && st[st.length - 1].end <= open) st.pop();
    // A block's own closing `}` is never consumed (a rule is closed at the first `}` of its body,
    // and an at-rule is closed by the frame scan), so it is left at the head of whatever prelude
    // comes next. Without this strip `}\n@media (hover:none)` is not read as an at-rule, the frame
    // is never pushed, and every rule in that block parses as if it applied on the desk too —
    // which is exactly how the block added at the end of the sheet looked unanswered.
    const prelude = text.slice(p, open).trim().replace(/^[\s}]+/, "");
    if (/^@/.test(prelude)) {
      const name = prelude.slice(1).split(/[\s(]/)[0].toLowerCase();
      let depth = 0, j = open;
      for (; j < text.length; j++) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}" && --depth === 0) break;
      }
      st.push({ kind: name === "media" ? "media" : name === "keyframes" ? "skip" : "skip",
        cond: prelude.slice(1), end: j });
      p = open + 1;
      continue;
    }
    const close = text.indexOf("}", open);
    const blocked = st.some((f) => f.kind === "skip");
    if (prelude && !blocked) {
      for (const sel of list(prelude)) {
        out.push({
          sel,
          body: text.slice(open + 1, close),
          media: st.filter((f) => f.kind === "media").map((f) => f.cond),
          at: line(open),
        });
      }
    }
    p = close + 1;
  }
  return out;
}

/* Split a selector list on its top-level commas only: `:is(.card,.feature)` is one selector. */
function list(prelude) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < prelude.length; i++) {
    const ch = prelude[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) { out.push(prelude.slice(from, i)); from = i + 1; }
  }
  out.push(prelude.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

const rules = parse(css);
const isTouch = (r) => r.media.some((m) => /hover\s*:\s*none/.test(m));
const isHover = (r) => /:hover\b/.test(r.sel);

/* Specificity as (a,b,c), the reading tests/pocket-shelf.test.mjs uses. */
function spec(sel) {
  const pseudoEl = (sel.match(/::[a-z-]+/gi) || []).length;
  const s = sel.replace(/::[a-z-]+/gi, "");
  const a = (s.match(/#[A-Za-z][\w-]*/g) || []).length;
  const b = (s.match(/\.[A-Za-z][\w-]*/g) || []).length
    + (s.match(/\[[^\]]*\]/g) || []).length
    + (s.match(/:(?!:)[a-z-]+/gi) || []).length;
  const c = (s.match(/(?:^|[\s>+~])[a-z][a-z0-9-]*/gi) || []).length + pseudoEl;
  return [a, b, c];
}
const cmp = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];

/* Of several touch rules that could paint the same property, only the one that wins the cascade
   decides what the element looks like. The block at 3978 carries a blanket `.shot:hover{
   transform:none}` at (0,2,0); the paged shelf's own answer sits at (0,4,1) and beats it. Reading
   every candidate instead of the winner makes the sheet look like it takes the turn out of a card
   it never touches. */
function wins(list) {
  return list.reduce((best, r) => (cmp(spec(r.sel), spec(best.sel)) >= 0 ? r : best), list[0]);
}

/* Drop every pseudo-class, so `.pinband--paged .shot:hover` and `.shot:active .media::before`
   reduce to the element they paint on and can be compared at all. `:is()`/`:where()` lists fan out
   into one key per alternative, since a touch rule naming `.review` does answer a base rule that
   reaches it through `:is(.review,.reviews-empty)`. */
function flatten(sel) {
  const bare = sel.replace(/:(?:hover|active|focus-visible|focus|visited|nth-child\([^)]*\)|nth-of-type\([^)]*\)|lang\([^)]*\))/g, "");
  const m = bare.match(/:is\(([^)]*)\)|:where\(([^)]*)\)/);
  if (!m) return [bare.replace(/\s+/g, " ").trim()];
  const alts = (m[1] ?? m[2]).split(",").map((a) => a.trim());
  return alts.flatMap((a) => flatten(bare.slice(0, m.index) + a + bare.slice(m.index + m[0].length)));
}
const MOVE = ["transform", "translate", "scale", "rotate"];
const sets = (body, prop) => new RegExp(`(^|[;{\\s])${prop}\\s*:`).test(body);
const valueOf = (body, prop) => (body.match(new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;}]+)`)) || [])[1]?.trim() ?? "";
/* A hover rule that paints nothing — `transform:none`, `scale(1)`, `translate:0` — is itself a
   neutraliser, so it has nothing to answer. */
const NOOP = /^(none|0|1|0px|translate\(?0\)?|translatey\(0(px)?\)|translate3d\(0,0,0\)|scale\(1(,1)?\)|rotatex?y?\(0(deg)?\))$/;
const movedBy = (body) => MOVE.filter((prop) => {
  const v = valueOf(body, prop).replace(/\s+/g, "").toLowerCase();
  return v && !NOOP.test(v);
});

/* Which element a selector paints, as the chain of compounds that must all match. A touch answer
   may name a shorter chain than the base rule it answers — `.card` answers
   `body[data-nav="home"] .card` — as long as it out-ranks it, which the specificity and source
   order comparison below is the one to decide that. An answer may not ask for an ancestor the base
   rule does not, or it paints a different element. */
function compounds(sel) {
  const t = flatten(sel).join(",").replace(/\s*([>+~])\s*/g, "$1").split(/\s+/).filter(Boolean);
  return (t.length > 1 && /^(html|body)\b/.test(t[0]) ? t.slice(1) : t).join(" ");
}
const answers = (answer, baseSel) => {
  const mine = compounds(answer).split(" ");
  const theirs = new Set(compounds(baseSel).split(" "));
  return mine.every((c) => theirs.has(c));
};

test("the stylesheet parses into the rules these tests argue from", () => {
  assert.ok(rules.length > 2000, `only ${rules.length} blocks parsed`);
  // Line 3976 is where the committed touch block opens; if that moves, this test says so loudly
  // instead of every assertion below quietly reading the wrong window.
  const block = rules.filter(isTouch);
  assert.ok(block.length >= 20, "no @media (hover:none) block was parsed at all");
  assert.ok(block.every((r) => r.at > 3900 || r.at < 500),
    "the touch rules are not where the sheet says they are");
  // Anchored by name, not by line: the tail block the sheet ends with used to parse as if it were
  // un-scoped, which read as every hover in it going unanswered. If a frame is dropped again this
  // says so, instead of the gate below reporting offenders that do not exist on a phone.
  for (const sel of [".proof__card:active", ".company--out:active", ".chat-widget__toggle:active",
    "html:not([data-theme=\"light\"]) .btn--primary:hover::after"]) {
    const named = rules.filter((r) => r.sel === sel);
    assert.ok(named.length, `${sel} is no longer in the sheet`);
    assert.ok(named.some(isTouch), `${sel} is not read as @media (hover:none) — a frame was lost`);
  }
});

/* --- the gate: nothing a cursor moves may be left moved by a tap --- */
const SHEETS = [["css/style.css", rules], ["haul.html", parse(haul)]];
test("every transform a hover rule applies is answered inside @media (hover:none)", () => {
  const offenders = [];
  for (const [, sheet] of SHEETS) {
  for (const r of sheet) {
    if (!isHover(r) || isTouch(r) || r.media.some((m) => /hover\s*:\s*hover/.test(m))) continue;
    const moves = movedBy(r.body);
    if (!moves.length) continue;
    for (const key of flatten(r.sel)) {
      for (const prop of moves) {
        const answered = sheet.some((t) => isTouch(t) && answers(t.sel, key) && sets(t.body, prop)
          && (cmp(spec(t.sel), spec(r.sel)) > 0
            || (cmp(spec(t.sel), spec(r.sel)) === 0 && t.at > r.at)));
        if (!answered) {
          offenders.push(`${key} ${prop} — ${r.at}:${r.sel} (${spec(r.sel).join(",")})`);
        }
      }
    }
  }
  }
  assert.deepEqual([...new Set(offenders)], [],
    "these hover transforms out-rank or outrank nothing in the touch block, so a phone keeps them:\n"
    + offenders.join("\n"));
});

/* --- and the press earns the motion back, not only loses it --- */
const PAIRS = [
  // [what the phone must gain, the property, and the value the base hover rule moves it to]
  ["the paged shelf's card leans back into its press", ".pinband--paged .pinband__window .shot", "transform"],
  ["the assistant bubble lifts into its press", ".chat-widget__toggle", "transform"],
  ["the primary button's sheen sweeps on press", ".btn--primary::after", "transform"],
  ["a footer link draws its underline on press", ".site-footer a::after", "transform"],
  ["a testimonial card lights its glass on press", ".review::after", "opacity"],
  // Not the stat tile: `.kpi::after{display:none}` (4597) is a top-level ruling — the owner asked
  // for flat tiles, so there is no glass left on them for a press to light. The proof card is the
  // surface on that band that does move under a cursor, and it had no touch answer at all.
  ["a proof card lifts into its press", ".proof__card", "transform"],
  // haul.html dresses itself, so the Luggage surfaces earn their feedback from their own sheet.
  ["a Luggage card lifts into its press", ".card", "transform", "haul.html"],
  ["a Luggage ghost button lights into its press", ".btn.ghost", "transform", "haul.html"],
  ["a Luggage primary button lifts into its press", ".btn.primary", "transform", "haul.html"],
];
for (const [what, sel, prop, file] of PAIRS) {
  test(what, () => {
    const sheet = (SHEETS.find(([name]) => name === (file || "css/style.css")) || [])[1] || [];
    const key = flatten(sel)[0];
    const press = sheet.filter((t) => isTouch(t) && /:active\b/.test(t.sel)
      && answers(t.sel, key) && sets(t.body, prop));
    assert.ok(press.length, `@media (hover:none) never applies ${prop} to ${sel} on a press`);
    // The value has to be the move, not a cancel: `transform:none` would only undo the latch.
    assert.ok(press.some((t) => !/:\s*none\b/.test(t.body.match(new RegExp(`${prop}\\s*:\\s*[^;}]+`))[0])),
      `${sel}:active sets ${prop}:none — the press cancels the cursor's motion instead of earning it`);
  });
}

/* The assistant's resting transform is the lift that clears the cookie strip (5969), so a
   neutralisation that writes `transform:none` drops the bubble under the consent bar. The touch
   rule has to restate the lift. */
test("neutralising the bubble restates its cookie lift instead of dropping it", () => {
  const key = ".chat-widget__toggle";
  const answer = rules.filter((t) => isTouch(t) && answers(t.sel, key) && sets(t.body, "transform")
    && !/:active\b/.test(t.sel));
  assert.ok(answer.length, "the bubble's hover transform is not answered at all");
  const winner = wins(answer);
  const value = winner.body.match(/(?:^|[;{\s])transform\s*:\s*([^;}]+)/)[1].trim();
  assert.match(value, /var\(--lift\)/,
    `${winner.at}:${winner.sel} writes "${value}" — the bubble falls back into the cookie strip`);
});

/* The same card is painted by the driver's 3D turn; a touch answer that writes a bare 2D transform
   would take the lean and the stand-back off the pressed card mid-pan. */
test("the paged shelf's touch answer keeps the turn it had", () => {
  const key = ".pinband--paged .pinband__window .shot";
  const answer = rules.filter((t) => isTouch(t) && answers(t.sel, key) && sets(t.body, "transform")
    && !/:active\b/.test(t.sel));
  assert.ok(answer.length, "the paged card's hover transform is not answered");
  const winner = wins(answer);
  const value = winner.body.match(/(?:^|[;{\s])transform\s*:\s*([^;}]+)/)[1].trim();
  assert.match(value, /rotateY\(var\(--turn\)\)/, `${winner.at} takes the turn out of the shelf`);
  assert.match(value, /scale\(var\(--turn-fit\)\)/, `${winner.at} takes the stand-back out of the shelf`);
  assert.doesNotMatch(value, /translateY\(-3px\)/, `${winner.at} keeps the latched lift it was meant to kill`);
});

/* The press lifts have to come back off under reduced motion, which is how the sheet already treats
   every other transform it grants. */
test("a press lift is unwound under reduced motion, after the touch block", () => {
  /* The boundary is the last touch rule that hands out a move, not the last touch rule of any kind:
     the island layer closes with a `(hover:none)` block that only restates where a hover-rested
     panel sits (css/style.css:6852), so counting it as a press-lift handout made this gate demand
     an unwind for a lift nobody grants — and the island layer has no `:active` rule at all. */
  const lifts = rules.filter((r) => isTouch(r) && /:active\b/.test(r.sel) && movedBy(r.body).length);
  const touchEnd = Math.max(...lifts.map((r) => r.at));
  const unwound = rules.filter((r) => r.media.some((m) => /prefers-reduced-motion/.test(m))
    && r.at > touchEnd && /:active\b/.test(r.sel) && movedBy(r.body).length);
  assert.ok(lifts.length, "no touch rule hands out a press lift — this gate has nothing to check, so something moved elsewhere");
  assert.ok(unwound.length, "the touch block hands out press lifts and nothing takes them back");
});

/* --- the second gate: a colour a cursor paints, a finger leaves painted ---
   Measured in Blink at 390x844 with tools/phonefx.mjs (2026-11-30, /tmp/phonefx-settle.txt). Each
   surface below was tapped, the finger lifted, and the style read only once the page had gone quiet
   (two identical samples ~360ms apart) — the law that killed the earlier run's ghost -0.885px lifts.
   What survived is not a stale transition: Blink keeps `:hover` matched after a tap until another
   element takes it, so every one of these is a colour the phone is left holding.
   The transform gate above cannot see them (a border is not a move), and restating the rest colour
   in the touch block is not safe here either: `.shot` rests on `--glass-fill-hair` on the plated
   bands and on `--border` elsewhere, and the first blanket restatement of it measured
   rgba(38,16,15,.13) -> rgb(233,214,198) — the neutraliser was itself the visible change. So these
   surfaces are gated by capability at the source (`@media (hover:hover)`) rather than restated, and
   the ledger below is what that has to hold true for. */
const LATCH = [
  ["css/style.css", ".btn--ghost:hover", "border-color"],      // transparent -> #6e5248, 5 pages
  ["css/style.css", ".shot:hover", "border-color"],            // glass hair -> #e9d6c6, home + eng
  ["css/style.css", ".shot:hover .media::before", "opacity"],  // the paused-video plate stays lit
  ["css/style.css", ".shot:hover .shot__zoom", "opacity"],     // the play chip stays punched up
  ["haul.html", ".card:hover", "border-color"],                // Luggage card keeps the amber ring
  ["haul.html", ".card:hover", "box-shadow"],                  // and its 28px pool
  ["haul.html", ".btn.ghost:hover", "border-color"],
  ["haul.html", ".btn.ghost:hover", "box-shadow"],
  ["haul.html", ".btn.primary:hover", "box-shadow"],
];
for (const [file, sel, prop] of LATCH) {
  test(`${sel} ${prop} does not outlive the tap on ${file}`, () => {
    const sheet = (SHEETS.find(([name]) => name === file) || [])[1] || [];
    const painters = sheet.filter((r) => isHover(r) && !isTouch(r)
      && list(r.sel).includes(sel) && sets(r.body, prop));
    assert.ok(painters.length, `${file} no longer paints ${prop} on ${sel} — the ledger is stale`);
    for (const r of painters) {
      const value = valueOf(r.body, prop).replace(/\s+/g, "").toLowerCase();
      if (NOOP.test(value)) continue; // an already-neutral value is not a latch
      if (r.media.some((m) => /hover\s*:\s*hover/.test(m))) continue; // gated by capability
      /* Only a rule that still names `:hover` undoes a hover. `.shot__zoom{opacity:.9}` inside the
         touch block sets the property, and the chip rests at it, but the moment the state is matched
         the hover rule out-ranks it — so counting a plain element rule as the answer is what let
         this gate read green on a latch the phone engine measured. */
      const answered = sheet.some((t) => isTouch(t) && /:hover\b/.test(t.sel)
        && list(t.sel).some((s) => !/:active\b/.test(s)) && answers(t.sel, flatten(r.sel)[0])
        && sets(t.body, prop)
        && (cmp(spec(t.sel), spec(r.sel)) > 0
          || (cmp(spec(t.sel), spec(r.sel)) === 0 && t.at > r.at)));
      assert.ok(answered, `${file}:${r.at} ${sel} { ${prop}:${value} } is matched by a tap and `
        + "nothing on the touch side ever takes it back");
    }
  });
}

/* --- the third gate: a loop a cursor starts, or stops, and a finger leaves that way ---
   `bh-clip-loop` pans a picture for 13s and `bh-scrub` rides the progress rail under it, both
   `infinite`. The phone already plays the same clip from `.is-view`, which js/scroll.js toggles for
   every frame on screen (2097 for `.shot`/`.product-card`, and the touch block's own grant for
   `.exp__card`), so the hover halves add nothing a finger needs — what they do is restart a running
   animation at 0% on the tap and then never release it, since `:hover` stays switched on until the
   next navigation. A paused play-state latches the same way: the rail or the wall stands still for
   the rest of the visit. So the `:hover` selectors go behind `@media (hover:hover)` and the
   `:focus-visible`/`:focus-within`/`.is-held` halves, which a phone reaches another way, stay put. */
const animated = (body) => sets(body, "animation") ? "animation"
  : sets(body, "animation-play-state") ? "animation-play-state" : "";
test("no hover rule hands a phone an animation it cannot stop", () => {
  const offenders = [];
  for (const [name, sheet] of SHEETS) {
    for (const r of sheet) {
      const prop = animated(r.body);
      if (!isHover(r) || !prop) continue;
      if (r.media.some((m) => /hover\s*:\s*hover/.test(m))) continue;
      offenders.push(`${name}:${r.at} ${r.sel} { ${prop}: ${valueOf(r.body, prop)} }`);
    }
  }
  assert.deepEqual(offenders, [],
    "a tap matches these and nothing lifts them:\n" + offenders.join("\n"));
});

/* Taking `.flow:hover` away is only safe because the rail has a hold a finger actually fires. Both
   halves are pinned here: if the class stops coming from `pointerdown`, or the rule carrying it gets
   gated behind a capability a phone does not report, the press-to-stop affordance is silently gone —
   and the CSS still looks tidy. js/flow.js says the same thing in its own words: "hover cannot be
   relied on there". */
const flowJs = readFileSync(path.join(root, "js/flow.js"), "utf8");
test("a finger can still stop the rail, because the hold comes from a pointer event", () => {
  const held = rules.filter((r) => /\.flow\.is-held\s+\.flow__items/.test(r.sel)
    && sets(r.body, "animation-play-state") && !isTouch(r)
    && !r.media.some((m) => /hover\s*:\s*hover/.test(m)));
  assert.ok(held.length, "no ungated .flow.is-held pause is left to stop the rail on a touch");
  assert.match(flowJs, /addEventListener\("pointerdown"[\s\S]{0,120}is-held/,
    "is-held no longer comes from pointerdown, so a tap cannot hold the rail");
});

/* --- the fourth gate: a wall the phone was never let to run ---
   The testimonial columns drift, and js/reviews.js used to refuse to measure them below 641px while
   the sheet had already cut the phone its own window. Both halves are needed: without the clamp the
   drift runs off an unclipped box, and without the driver the clamp is dead code. Pinned together
   here so neither half can be removed on its own. */
const driver = readFileSync(path.join(root, "js/reviews.js"), "utf8");
test("the wall's driver is gated on motion, not on width", () => {
  const body = driver.slice(driver.indexOf("function measure()"));
  const live = (body.match(/const live\s*=\s*([^;]+);/) || [])[1];
  assert.ok(live, "measure() no longer decides `live` — the gate has moved, update this test");
  assert.doesNotMatch(live, /min-width/, `the wall is width-gated again: live = ${live}`);
  assert.match(live, /reduced\(\)/, `live = ${live} — reduced motion has to stay the only veto`);
});
test("a phone gets a window to drift inside, and a press to stop it with", () => {
  const clamped = rules.filter((r) => r.media.some((m) => /max-width:\s*640px/.test(m))
    && /tst--live\s+\.tst__col/.test(r.sel) && sets(r.body, "height"));
  assert.ok(clamped.length, "no phone rule gives .tst--live .tst__col its window height");
  const paused = rules.filter((r) => isTouch(r) || r.media.some((m) => /max-width:\s*640px/.test(m)))
    .filter((r) => /\.tst:active\s+\.tst__track/.test(r.sel) && sets(r.body, "animation-play-state"));
  assert.ok(paused.length, "a cursor can stop the wall (1911) and a finger cannot");
});

/* --- the fifth gate: the dialog a finger opens, a finger has to be able to close ---
   Home's `.shot`, the catalog cards and engineering's shelves barely move under a tap — they open a
   full-screen picture, which is the loudest answer a phone can be given. tools/phonefx.mjs now counts
   it as the answer (`dialog=shot-modal` on every `.shot` in the phone sweep, 2026-11-30): the first
   pass of that rig could not see it, because the lightbox is class-driven — `.modal.open`
   (css/style.css:9), not `<dialog>.open` — so the tap filed as silent and the dialog it left hanging
   covered every surface measured after it.
   The answer has a price. While it is up the driver parks `body{overflow:hidden}`, and a plain div
   has no built-in close, so a control that fails to dismiss leaves the visitor behind an unscrollable
   page for the rest of the visit: the touch twin of a latched hover, and invisible to every gate
   above. */
const DIALOGS = [
  ["index.html", "js/portfolio.js", "data-close-shot"],
  ["index.html", "js/catalog.js", "data-close-modal"],
  ["engineering.html", "js/portfolio.js", "data-close-shot"],
  ["engineering.html", "js/catalog.js", "data-close-modal"],
  ["catalog.html", "js/catalog.js", "data-close-modal"],
];
for (const [page, script, attr] of DIALOGS) {
  test(`${page}: a ${attr} dialog opens and closes under a thumb`, () => {
    const html = readFileSync(path.join(root, page), "utf8");
    assert.ok((html.match(/js\/[\w.-]+\.js/g) || []).includes(script),
      `${page} does not load ${script}, so nothing binds ${attr}`);
    const roots = (html.match(/<div[^>]*class="modal[^"]*"[^>]*role="dialog"/g) || []).length;
    const outs = (html.match(new RegExp(`<div[^>]*class="modal__backdrop"[^>]*${attr}>`, "g")) || []).length;
    assert.ok(roots, `${page} has no .modal[role=dialog], so this ledger entry is stale`);
    assert.ok(outs, `${page}: no full-area tap-out target carrying ${attr} — a thumb has to hit the x`);
    const src = readFileSync(path.join(root, script), "utf8");
    assert.match(src, new RegExp(`querySelectorAll\\(["']\\[${attr}\\]["']\\)`),
      `${script} no longer binds ${attr}, so its close controls are inert`);
    // The park is only safe while the release is there to undo it.
    assert.match(src, /document\.body\.style\.overflow = "hidden";[\s\S]*?document\.body\.style\.overflow = "";/,
      `${script} parks the page for the dialog and never releases the scroll`);
  });
}
/* `display:none` on the root is what keeps one tap from stacking two backdrops, and it is the exact
   fact the rig reads to decide a dialog is open. If the sheet ever hides a dialog with opacity or
   `visibility`, that computed-style test is the thing that goes blind next. */
test("a closed dialog paints nothing, and opens on a class", () => {
  assert.match(css, /\.modal\{[^}]*display:none/,
    "css/style.css: a closed .modal is no longer display:none, so dialogs can stack under a tap");
  assert.match(css, /\.modal\.open\{display:grid\}/,
    "css/style.css: .modal.open is not class-driven any more, so update the rig's dialog rail");
});

/* ── the JS ledger: every width or pointer gate a driver reads, and why the phone is not shut out ──
   A grep for `min-width` inside js/ finds eight hits. Each is either a layout choice the phone gets
   in its own shape, a hover affordance with a click path next to it, or a protection a finger needs.
   They are pinned here because every one of them reads like a gate, and a future edit that turns one
   into a real exclusion should have to argue with this file. */
const jsGate = (file, re, why) => {
  const src = readFileSync(path.join(root, "js", file), "utf8");
  test(`${file}: ${why}`, () => assert.match(src, re));
};
jsGate("nav.js", /btn\.addEventListener\("click", function \(e\) \{\s*\n\s*e\.preventDefault\(\);\s*\n\s*set\(!li\.classList/,
  "the mega drawer opens on hover only under pointer:fine, so the tap path must stay ungated");
jsGate("nav.js", /caret\.addEventListener\("click", function \(e\) \{ e\.preventDefault\(\); set\(!open\); \}\);/,
  "the Luggage caret opens on a tap, and that is the phone's way in");
jsGate("scroll.js", /const flip = \(\) => setOpen\(col, small\.matches \? col\.dataset\.open !== "true" : true\);/,
  "the phone gets footer accordions, which is more interaction than the desk has");
jsGate("chat.js", /const finePointer = window\.matchMedia\("\(pointer:fine\)"\)\.matches;\s*\n\s*function focusInput\(\) \{ if \(finePointer\) input\.focus\(\); \}/,
  "auto-focus is withheld on touch so the soft keyboard never covers the chat");
/* pstory's `room` is the one width test left in the pinned layer, and it is a fit question, not an
   effect veto: when a phone is too short for a whole step the story keeps its plain stacked reading
   order instead of switching the band off. tests/pinband-trim.test.mjs owns that fallback. */
jsGate("pstory.js", /const room = matchMedia\("\(min-width:340px\) and \(min-height:520px\)"\);/,
  "the process story's only width test is a fit measure, and it stays a two-clause one");
/* iOS Safari will not move a plain <article>/<div>/<li> card into :active on a tap unless a
   touch/click handler is reachable, so every `.card:active` / `.feature:active` press style this
   sheet added would silently never fire on an iPhone. One passive document listener is the accepted
   enabler; it is gated on (hover:none) so a mouse visit is untouched, and passive so it cannot
   block scroll or shadow the pinned shelf's own touchstart. tools/phonefx.mjs confirmed this: 20
   surfaces now report active:-→A under touch emulation where none did before. */
jsGate("main.js", /window\.matchMedia\("\(hover: none\)"\)\.matches\)\s*\{[\s\S]*?document\.addEventListener\("touchstart", function \(\) \{\}, \{ passive: true \}\);/,
  "the iOS :active enabler stays a passive touchstart gated on (hover: none), or thumb press styles die on iPhone");
