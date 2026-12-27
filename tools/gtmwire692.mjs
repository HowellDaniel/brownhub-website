/*
  Wire Google Tag Manager onto every page that can actually ask for it.

  Scope is not "every document": it is the documents that load js/cookies.js. A page that
  never offers the visitor a choice can never claim the visitor made one, so it must not
  carry a tracker either — the same rule tests/meta-pixel.test.mjs applies to the pixel.

  Two edits per document, both additions-only, both idempotent:

    1. The CSP admits the loader and where the measurements go.
       script-src  + www.googletagmanager.com      (the container itself)
       connect-src + www.googletagmanager.com      (container fetches and updates)
                   + *.google-analytics.com        (GA4 /g/collect, incl. region1.)
                   + analytics.google.com          (GA4 reporting endpoint)
       img-src     + *.google-analytics.com        (GA4's image transport — without it a
                                                    hit fails silently on the fallback path)
    2. <script src="js/gtm.js?v=1" defer> joins the group on the same line as pixel.js,
       before cookies.js, so the loader's first pass runs against a consent centre that
       does not exist yet and it falls back to the DOMContentLoaded question — exactly the
       order js/pixel.js was written for.

  Nothing is removed and no directive is rewritten, so an earlier widening cannot be lost.
  Run it again after editing a policy by hand; it reports rather than guessing.

    node tools/gtmwire692.mjs          # apply
    node tools/gtmwire692.mjs --check  # report only
*/
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const CHECK = process.argv.includes("--check");
const POLICY_RE = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/;
const ADD = {
  "script-src": ["https://www.googletagmanager.com"],
  "connect-src": ["https://www.googletagmanager.com", "https://*.google-analytics.com", "https://analytics.google.com"],
  "img-src": ["https://*.google-analytics.com"],
};
const TAG_OF = (pre) => `<script src="${pre}js/gtm.js?v=1" defer></script>`;
/* Gallery and journal pages sit a directory down and load "../js/…", so the prefix is read
   from each document's own pixel tag rather than assumed — writing "js/gtm.js" into
   gallery/t-shirts-caps.html would 404 and the page would simply never load the container. */
const PIXEL_RE = /<script src="(\.\.\/)?js\/pixel\.js\?v=\d+" defer><\/script>/;

/* Add hosts to one directive without touching its existing order. */
function widen(policy, name, hosts) {
  const parts = policy.split(";").map((d) => d.trim());
  const i = parts.findIndex((d) => d === name || d.startsWith(name + " "));
  if (i < 0) return { policy, added: [], missing: true };
  const tokens = parts[i].split(/\s+/);
  const before = tokens.length;
  for (const h of hosts) if (!tokens.includes(h)) tokens.push(h);
  parts[i] = tokens.join(" ");
  return { policy: parts.join("; "), added: tokens.length - before };
}

const docs = execSync('git ls-files "*.html"', { encoding: "utf8" }).trim().split("\n")
  .filter((f) => readFileSync(f, "utf8").includes("js/cookies.js"));

let touched = 0, skip = 0;
const notes = [];

for (const f of docs) {
  let s = readFileSync(f, "utf8");
  const m = s.match(POLICY_RE);
  if (!m) { notes.push(`${f}: no CSP meta`); continue; }
  const px = s.match(PIXEL_RE);
  if (!px) { notes.push(`${f}: no js/pixel.js defer tag to sit beside`); continue; }
  const TAG = TAG_OF(px[1] || "");

  let policy = m[2], added = 0;
  for (const [name, hosts] of Object.entries(ADD)) {
    const r = widen(policy, name, hosts);
    if (r.missing) { notes.push(`${f}: policy has no ${name} directive`); continue; }
    added += r.added;
    policy = r.policy;
  }

  const tagDone = s.includes(TAG);
  if (added === 0 && tagDone) { skip++; continue; }

  let out = s.replace(POLICY_RE, (_x, a, _b, c) => a + policy + c);
  if (!tagDone) out = out.replace(PIXEL_RE, (p) => p + TAG);
  touched++;
  if (!CHECK) writeFileSync(f, out);
  console.log(`${CHECK ? "would change" : "changed"}  ${f.padEnd(34)} +${added} host(s)${tagDone ? "" : "  + tag"}`);
}

console.log(`\n${docs.length} documents carry the consent centre: ${touched} to change, ${skip} already wired.`);
for (const n of notes) console.log("  NOTE  " + n);
if (notes.length) { console.log("\nRefused to guess about the notes above."); process.exit(1); }
