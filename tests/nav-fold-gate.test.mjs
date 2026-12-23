/*
 * Who decides whether the utility band is folded into the island, and who decides the pill's shape.
 *
 * The owner ruled on 2026-12-22: "let it join the Island when scrolling and when hover let it
 * separate from the island and be on it's own", then "Let the island be short, but becomes long the
 * way it is when hover". Two machines answer those, and they must not be confused with each other:
 *
 *   js/nav.js moves the Language and My-requests items between the band and the pill's tail. It is
 *   gated on a class (`is-tail-merged`) whose ABSENCE is the standing band, so a visitor whose script
 *   never ran gets the plain row the markup declares.
 *   css/style.css clips the link rail to zero width. That one is keyed to :hover and :focus-within
 *   with no script involved at all — the rail's reachability cannot depend on nav.js having run. It
 *   is keyed to the HEADER's :hover for the same reason the gate below is: the unfold slides the
 *   glass 44px down out from under the cursor that aimed at it, so keyed to the pill the arrival
 *   left an empty bar with no reachable tab (tools/islandhover674.mjs, ARRIVE).
 *
 * The gate for the first machine is the HEADER, and that is the whole lesson of this file. Separating
 * grows the header from 84px to 129px from the same top edge, so the standing box strictly contains
 * the folded one: a cursor that was inside is still inside after the change it caused. Gated on the
 * pill instead, the unfold slid the glass down 45px out from under a still cursor, which read as a
 * leave, which merged, which brought the pill back underneath again — measured at 17 class flips and
 * 70 pointerenter events in 2.5 seconds of a parked pointer, with the whole page below the header
 * jumping 40px each time (tools/island660.mjs --arms=loop). A source-level test is the cheap wall in
 * front of that: the browser rig proves the behaviour, this file stops it being edited away.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const raw = readFileSync(path.join(root, "js/nav.js"), "utf8");
// Comments blanked, newlines kept, so a phrase in prose never answers a question about code.
const js = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
const css = readFileSync(path.join(root, "css/style.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/**
 * The condition of the innermost @media whose block still contains `index`, by walking backwards
 * with a brace counter. Used here to prove the rail clip is unreachable on a device that has no
 * pointer to release it, which is a statement about where the rule sits in the file.
 */
function enclosingMedias(index) {
  const out = [];
  let depth = 0;
  for (let i = index; i >= 0; i--) {
    const c = css[i];
    if (c === "}") depth++;
    else if (c === "{") {
      if (depth === 0) {
        const open = css.lastIndexOf("@media", i);
        if (open > -1) out.push(css.slice(open + 6, i).trim());
      } else depth--;
    }
  }
  return out;
}

test("the fold answers to the header, never to the pill", () => {
  for (const evt of ["pointerenter", "pointerleave", "focusin", "focusout"]) {
    assert.match(js, new RegExp(`header\\.addEventListener\\("${evt}"`),
      `the hover/focus gate has to sit on the header: ${evt} on the pill reintroduces the stutter, because the unfold moves the pill out from under the cursor that asked for it`);
    assert.ok(!new RegExp(`island\\.addEventListener\\("${evt}"`).test(js),
      `nav.js must not gate the fold on .nav__island (${evt}) — see the loop arm`);
  }
});

test("the pill keeps its own pointer light", () => {
  /* The one thing that does belong to the pill: --gx/--gy are the specular highlight following the
     cursor across the glass, and js/main.js writes them against the header box, which is 45px of
     band above and a different width. */
  assert.match(js, /island\.addEventListener\("pointermove"/, "the pointer light is measured on the pill itself");
  assert.match(js, /setProperty\("--gx"/, "and written as --gx");
  assert.match(js, /setProperty\("--gy"/, "and --gy");
});

test("the fold waits for all four of its reasons", () => {
  /* wide, hoverable, scrolled and the pointer resting elsewhere. Dropping any one of them makes the
     band do something the owner did not ask for: without `scrolled` the strip never joins the island,
     and without `!apart` a cursor parked on the nav can never leave it alone. */
  assert.match(js, /var next = wide\.matches && canHover\.matches && scrolled && !apart;/,
    "sync() is the single decision point for the folded state");
  assert.match(js, /window\.scrollY > 160/,
    "read the position rather than waiting for a scroll event: a reload halfway down boots with the band standing over content the visitor already passed");
});

test("no move happens under a keyboard visitor", () => {
  /* Re-parenting the element a visitor is focused on drops their place in the tab order, so sync
     bails first and the class stays with the items. The order of these two lines is the contract. */
  const bail = js.indexOf("if (from.contains(doc.activeElement)) return;");
  const toggle = js.indexOf("header.classList.toggle(\"is-tail-merged\", next);", bail);
  assert.ok(bail > -1, "sync() must refuse to relocate items while focus sits in either list");
  assert.ok(toggle > bail, "and it must refuse before it writes the class, or the band folds around an item that did not move");
});

test("the band folds by class and the rail folds by hover, and neither needs the other", () => {
  const band = css.match(/html\.is-island\.js-nav \.site-header\.is-tail-merged \.topnav\{[^}]*max-height:0/);
  assert.ok(band, "the collapsed band is keyed to is-tail-merged, so its absence is the markup default");
  const clip = css.match(/html\.is-island\.js-nav \.site-header:not\(:hover\):not\(\.is-mega-open\) \.nav__island:not\(:hover\):not\(:focus-within\) \.nav__menu\{[^}]*max-width:0/);
  assert.ok(clip, "the short pill is CSS-only: with scripting off the rail is still a plain row");
  assert.ok(!clip[0].includes("is-tail-merged"),
    "the rail clip must not wait for the class nav.js writes — a visitor whose script never ran still has a short pill, and the pill would otherwise be short only on half a load");
  assert.ok(!band[0].includes(":hover"),
    "and the band collapse must not wait for hover — a folding row cannot be tied to a cursor a phone never sends");
});

test("the short-pill clip cannot strand the nav", () => {
  const at = css.search(/html\.is-island\.js-nav \.site-header:not\(:hover\):not\(\.is-mega-open\) \.nav__island:not\(:hover\)/);
  assert.ok(at > -1, "the clip rule exists");
  const medias = enclosingMedias(at);
  assert.ok(medias.some((m) => /hover:\s*hover/.test(m)),
    `keyed to a pointer that can undo it: on a wide touchscreen the clip would have nothing to release it and the links would simply be gone (found ${medias.join(" / ")})`);
  assert.ok(medias.some((m) => /min-width:\s*1200px/.test(m)),
    `the expanded pill needs 1,200px of room to be worth opening (found ${medias.join(" / ")})`);
});

test("the standing header contains the folded one", () => {
  /* This is why the gate may be the header: same top edge (sticky, top:0), taller box. The numbers
     are the ones --nav-h is built from, so they are worth pinning as arithmetic. */
  const navh = css.match(/html\.is-island\{--nav-h:(\d+)px\}/);
  const band = css.match(/html\.is-island \.topnav\{--band-h:(\d+)px\}/);
  const stage = css.match(/html\.is-island \.site-header \.nav\{[^}]*height:(\d+)px/);
  assert.ok(navh && band && stage, "the desk header height must be readable as band + stage");
  assert.equal(Number(band[1]) + Number(stage[1]), Number(navh[1]),
    `--nav-h is ${navh[1]}px while the band and stage add up to ${Number(band[1]) + Number(stage[1])}px — the fold would then repaint under a still cursor`);
  const pill = css.match(/html\.is-island \.nav__island\{[^}]*top:(\d+)px[^}]*height:(\d+)px/);
  assert.ok(pill, "the pill states its own row inside the stage");
  assert.ok(Number(pill[1]) + Number(pill[2]) <= Number(stage[1]),
    "and it sits inside the stage box, so the folded header is the stage height and nothing more");
});
