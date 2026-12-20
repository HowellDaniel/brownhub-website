/*
 * The catalog's paid band is a subscription ladder, not a one-off slot for sale.
 *
 * It used to read "Feature your business here" and render three placement slots from js/store.js,
 * each a 30-day purchase. The owner replaced that with three named tiers, Standard to Premium,
 * priced at the figures he already approved (GH₵250 / 350 / 500 a month) and sold over 1, 3, 6 or
 * 12 months at straight multiples — no discount, because he has not set a discounted rate, and a
 * number invented here is a number Paystack would actually charge.
 *
 * The tier ids stay `catalog-mid` / `catalog-top` / `home-banner` on purpose: the bank reference
 * prefix, the Paystack metadata and the webhook rows all carry the id, and the `tag` is what the
 * owner types into the bank narration to tell a bare transfer apart. Renaming those would break
 * how he recognises money that has already arrived.
 *
 * The perks list is the owner's own words, and each line is also a promise the studio has to keep:
 * Standard buys placement only, Priority adds the print/web artwork files, Premium adds a monthly
 * social post and a quarterly flyer refresh. So the wording is pinned here literally rather than
 * pattern-matched — a silent edit to a perk is an edit to what a buyer is owed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(root, f), "utf8");
const store = read("js/store.js");
const html = read("catalog.html");
const css = read("css/style.css").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
const FULL = ["ar", "de", "es", "fr", "hi", "it", "nl", "pt", "ru", "sw", "tw", "zh"];

/* The contract, in the owner's words. Anything the band shows a buyer must appear here. */
const TIERS = {
  Standard: ["Your name, a short blurb, a link and an optional picture",
    "Marked Sponsored, with a nofollow link",
    "Live for the whole term you choose"],
  Priority: ["Your name, a short blurb, a link and an optional picture",
    "Marked Sponsored, with a nofollow link",
    "Live for the whole term you choose",
    "Artwork supplied in print and web formats"],
  Premium: ["Your name, a short blurb, a link and an optional picture",
    "Marked Sponsored, with a nofollow link",
    "Live for the whole term you choose",
    "Artwork supplied in print and web formats",
    "Plus the tile at the top of the catalog",
    "One social media post for your business each month",
    "A flyer refresh each quarter"],
};
const PLACES = { Standard: "Middle of the catalog", Priority: "Top of the catalog", Premium: "Home page banner" };
const HEAD = "Subscription packages";
const LEAD = "Standard to Premium — pick a term and your business holds its place on this site.";
const BILLING = "Billed once for the term you choose, up front. We message you before it ends so you can renew.";
const PRICES = { Standard: 250, Priority: 350, Premium: 500 };

/** The `var TIERS = [ … ];` block, parsed one object at a time. */
function ladder() {
  const block = store.match(/var TIERS = \[([\s\S]*?)\n  \];/);
  if (!block) return null;
  const out = [];
  for (const o of block[1].matchAll(/\{[^{}]*\}/g)) {
    const body = o[0];
    const str = (k) => (body.match(new RegExp(k + ':\\s*"([^"]*)"')) || [])[1];
    const num = (k) => Number((body.match(new RegExp(k + ':\\s*(\\d+)')) || [])[1]);
    const arr = (k) => {
      const a = body.match(new RegExp(k + ':\\s*\\[([\\s\\S]*?)\\]'));
      return a ? [...a[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]) : [];
    };
    out.push({ id: str("id"), tier: str("tier"), price: num("price"), tag: str("tag"),
      place: str("place"), slots: arr("slots"), perks: arr("perks") });
  }
  return out;
}

const got = ladder();

test("the band is one named ladder of three ascending tiers", () => {
  assert.ok(got, "js/store.js has no `var TIERS = [...]` block — the ladder needs a single source");
  assert.ok(!/var SLOTS = \[/.test(store), "SLOTS survived next to TIERS, so two arrays now answer what a listing costs");
  assert.deepEqual(got.map((t) => t.tier), ["Standard", "Priority", "Premium"]);
  for (const t of got) assert.equal(t.price, PRICES[t.tier], `${t.tier} moved off the owner's figure without his word`);
  assert.deepEqual(got.map((t) => t.price), [250, 350, 500], "the ladder has to climb, or a buyer pays less for more");
});

test("a tier id stays the placement key the money is recognised by", () => {
  // The three hosts are not on one page: the banner sits on the home page, so the set of
  // sellable placements has to be read from both docs a tier can actually buy.
  const hosts = [html, read("index.html")].flatMap((doc) =>
    [...doc.matchAll(/data-featured="([^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...new Set(hosts)].sort(), ["catalog-mid", "catalog-top", "home-banner"]);
  for (const t of got) {
    assert.equal(t.id, t.slots[0], `${t.tier}: the reference prefix and its placement must stay the same key`);
    for (const s of t.slots) assert.ok(hosts.includes(s), `${t.tier} sells "${s}", which no page renders`);
    assert.ok(/^[A-Z]{3,4}$/.test(t.tag), `${t.tier} needs a bank-narration tag, got ${t.tag}`);
  }
  const sold = new Set(got.flatMap((t) => t.slots));
  assert.equal(sold.size, 3, "a placement nobody can buy leaves the band advertising less than the site sells");
});

test("terms are whole months at straight multiples, with no invented discount", () => {
  const terms = store.match(/var TERMS = \[([^\]]*)\]/);
  assert.ok(terms, "no TERMS array — the dashboard has no billing ladder");
  assert.deepEqual(terms[1].split(",").map((n) => Number(n.trim())), [1, 3, 6, 12]);
  assert.match(store, /price \* m\b/, "a term total must be the monthly figure times the months, computed in one place");
  assert.ok(!/total:\s*\d/.test(store), "a hardcoded term total is a second price list that can drift from the pay button");
});

test("the perks are exactly what the owner agreed to deliver", () => {
  assert.equal(got.length, 3);
  for (const t of got) {
    assert.deepEqual(t.perks, TIERS[t.tier], `${t.tier} perks differ from the agreed list`);
    assert.equal(t.place, PLACES[t.tier]);
  }
  const std = got.find((t) => t.tier === "Standard").perks.join(" ");
  assert.ok(!/artwork|social|flyer|top of the catalog/i.test(std),
    "Standard buys placement only; promising artwork or a social post on that card sells work the fee does not cover");
  const pri = got.find((t) => t.tier === "Priority").perks.join(" ");
  assert.match(pri, /print and web formats/);
  assert.ok(!/social media post|flyer refresh/i.test(pri), "Priority was not given the social post or the flyer refresh");
});

test("nothing on the band promises a recurring rail the site does not have", () => {
  const copy = got.flatMap((t) => [t.tier, t.place, ...t.perks]).concat([HEAD, LEAD, BILLING]);
  for (const line of copy) {
    assert.ok(!/auto[- ]?renew|automatically re|cancel anytime|no commitment/i.test(line),
      `"${line}" reads like a subscription manager, and there is none — Paystack takes one charge`);
  }
  assert.match(html, new RegExp(BILLING.replace(/[.*+?^${}()|[\]\\—]/g, (c) => "\\" + c)),
    "the band must say plainly that a term is billed up front");
});

test("every line a buyer reads is keyed in the twelve dictionaries", () => {
  const lines = got.flatMap((t) => [t.tier, t.place, ...t.perks]).concat([HEAD, LEAD, BILLING, "per month",
    "Billing term", "1 month", "3 months", "6 months", "12 months"]);
  const dicts = FULL.map((c) => [c, JSON.parse(read(`i18n/${c}.json`))]);
  const missing = [];
  for (const [c, d] of dicts) for (const k of lines) if (!(/[a-z]/i.test(k)) || !(k in d)) { if (/[a-z]/i.test(k) && !(k in d)) missing.push(`${c}: ${k}`); }
  assert.equal(missing.length, 0, `${missing.length} lines are not keys:\n  ${missing.slice(0, 20).join("\n  ")}`);
});

test("the one-off feature framing is gone from the page and the dictionaries", () => {
  assert.ok(!/Feature your business here/.test(html), "the band still introduces itself as a single paid feature");
  assert.match(html, new RegExp(`<h2>${HEAD}</h2>`), `the heading is not "${HEAD}"`);
  assert.match(html, /data-store="tiers"/, "the mount is still named for slots, so store.js and the markup disagree");
  assert.ok(!/data-store="slots"/.test(html), "an orphan data-store=\"slots\" mount renders nothing and reads like a hole");
  const dead = FULL.filter((c) => "Feature your business here" in JSON.parse(read(`i18n/${c}.json`)));
  assert.equal(dead.length, 0, `${dead.join(", ")} still carries a string no page prints`);
});

test("moving the term rewrites the card's WhatsApp request", () => {
  const body = store.slice(store.indexOf("function tierCard"), store.indexOf("function card(item"));
  assert.ok(body.length > 200, "no tierCard body to police");
  const sync = body.match(/function sync\(\) \{[\s\S]*?\n    \}/);
  assert.ok(sync, "tierCard has no sync() — nothing would answer a term tap");
  assert.match(sync[0], /orderHref\(w, pricedItem\(\)\)/,
    "the order sentence names the term, so sync() must rewrite it — otherwise a 12-month tap still sends the studio a one-month request");
  // A body-level `sync();` (four-space indent) is the initial render; the tap handler's
  // own call sits deeper, and it runs long after the anchor exists.
  const firstCall = body.search(/\n    sync\(\);/);
  assert.ok(firstCall > body.indexOf("var w = el("),
    "the initial sync() runs before the WhatsApp link exists, so orderHref is handed an undefined anchor");
});

test("the assistant's brief quotes the ladder the page actually sells", () => {
  // The Edge Function brief is a hand-kept copy of the rate card, and it is not part of the
  // site build, so it is the one money surface a reprice can silently leave behind. The
  // figures are read from js/store.js here rather than retyped, so the brief and the pay
  // button are pinned to the same source.
  const raw = read("supabase/functions/brownhub-assistant/index.ts");
  const brief = (raw.match(/const BRIEF = `([\s\S]*?)`;/) || [])[1];
  assert.ok(brief, "no BRIEF literal in the deployed bundle");
  const flat = brief.replace(/\s+/g, " ");
  const cedis = (n) => "GH₵" + n.toLocaleString("en-US");

  assert.ok(!/Sponsored Slot|Feature your business/i.test(brief),
    "the brief still offers the one-off slot product the band no longer sells");
  for (const t of got) {
    assert.ok(flat.includes(`${t.tier} ${cedis(t.price)} a month`),
      `the brief does not quote ${t.tier} at ${cedis(t.price)} a month, so the chat contradicts the card`);
    assert.ok(flat.includes(t.place.toLowerCase()), `the brief does not place ${t.tier} at "${t.place}"`);
  }
  const packages = [...store.matchAll(/\{ id: "[a-z]+", name: "([^"]+)", price: (\d+) \}/g)]
    .map((m) => ({ name: m[1], price: Number(m[2]) }));
  assert.equal(packages.length, 4, "the design packages are no longer four, so this gate needs re-reading");
  for (const p of packages) assert.ok(flat.includes(`${p.name}: ${cedis(p.price)}`),
    `the brief is missing "${p.name}" at ${cedis(p.price)}`);

  assert.match(flat, /1, 3, 6 or 12 months/, "the brief must name the terms the pills offer");
  assert.match(flat, /billed once, up front/, "the brief must say a term is paid up front");
  assert.ok(!/auto[- ]?renew|automatically re|recurring/i.test(brief),
    "the brief promises a renewal rail the studio does not have");
});

test("the ladder keeps the pocket column the catalog grid rules depend on", () => {
  const host = html.match(/<div class="([^"]*)"[^>]*data-store="tiers"/);
  assert.ok(host, "the tiers host lost its class list");
  assert.ok(host[1].split(/\s+/).includes("cards--3"),
    `the ladder wears "${host[1]}" — .cards--3 is what keeps one column on a pocket without touching about.html`);
  // Read the pocket block the way the cascade does — by brace depth. A declaration pattern
  // that permits "{" swallows the rule that follows it, so a bare column count would read
  // as absent and this gate would go green while the layout moved under it.
  const at = css.indexOf("@media (max-width:480px)");
  assert.ok(at >= 0, "no pocket media block to police");
  let end = css.indexOf("{", at), depth = 0;
  for (; end < css.length; end++) {
    if (css[end] === "{") depth++;
    else if (css[end] === "}" && --depth === 0) break;
  }
  const body = css.slice(css.indexOf("{", at) + 1, end);
  const grids = [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => /grid-template-columns/.test(m[2]))
    .map((m) => m[1].split(",").map((s) => s.trim()).filter(Boolean));
  // `.cards--pocket2.cards--3` is the sanctioned two-up marker; a bare `.cards--3` is not,
  // because about.html and the journal grid wear that class too.
  const bare = grids.filter((list) => list.some((s) => /^\.cards--3$/.test(s)));
  assert.equal(bare.length, 0,
    `"${(bare[0] || []).join(", ")}" sets a pocket column count on a bare .cards--3, which re-arranges the about trio and the journal grid too`);
});
