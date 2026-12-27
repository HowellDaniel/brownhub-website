/*
  The repository is the deployment: GitHub Pages builds the tree as it is committed,
  so every directory left in the build is readable at a public URL. _config.yml is the
  only thing standing between that URL and the server-side source, and it had no guard —
  the two existing assertions on it live inside tests/video-seo.test.mjs and
  tests/logo-download.test.mjs, where they protect one specific asset each. If an entry
  is dropped, nothing fails; the site just quietly publishes its own map.

  The shape that bit once: a bare exclude name is matched against path names, and
  "ads" swallowed the root ads.txt that AdSense reads to verify the domain. It never
  touched js/leads.js or js/vendor/supabase-2.117.1.js, both live and both holding the
  same letters mid-name — so the exposure is a root-level file sharing a prefix with a
  bare entry. That is the case the last test holds shut.
*/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");

const INTERNALS = ["supabase", "sql", "mobile", "tools", "tests"];
const BLOCK = /^exclude:\n((?:\s+-\s+".*"\n)+)/m;

function entries() {
  const m = read("_config.yml").match(BLOCK);
  assert.ok(m, "_config.yml no longer carries an exclude block in the form the build reads");
  return [...m[1].matchAll(/-\s+"([^"]+)"/g)].map((x) => x[1]);
}

test("the build publishes none of the directories that describe how it works", () => {
  const list = entries();
  for (const dir of INTERNALS) {
    const hit = list.filter((e) => e.replace(/\/$/, "") === dir);
    assert.equal(hit.length, 1, `${dir}/ is excluded ${hit.length} times; the published tree needs exactly one rule`);
  }
});

/*
  tests/ is the entry that was missing: 48 files of assertions naming the consent rules,
  the rate gates and the RPC assumptions, each reachable at /tests/<name>. It is written
  with the trailing slash for the same reason ads/ is — precision about which path the
  build gives up.
*/
test("the suite itself stays out of the published build, at the exact path", () => {
  assert.ok(entries().includes("tests/"),
    'exclude must name "tests/" — a bare "tests" is looser than the rule needs to be');
});

/*
  An exclude list is only free if nothing published asks for what it removes. The comments
  that name test files ("held by tests/touch-effects.test.mjs") are prose, not requests;
  this looks only for the shapes a browser would actually fetch.
*/
test("nothing a browser loads reaches into an excluded directory", () => {
  const files = execFileSync("git", ["ls-files", "*.html", "*.js", "*.css", "*.json", "*.xml"], {
    cwd: root, encoding: "utf8", maxBuffer: 1e8,
  }).trim().split("\n").filter((f) => !f.startsWith("tests/") && !f.startsWith("tools/"));
  const URL_SHAPE = /(?:src|href)\s*=\s*"[^"]*\b(?:tests|tools|sql|supabase|mobile)\/|url\(\s*['"]?(?:\.\/|\/)?(?:tests|tools|sql|supabase|mobile)\//;
  const hits = files.filter((f) => URL_SHAPE.test(read(f)));
  assert.deepEqual(hits, [], `these published files fetch an excluded path: ${hits.join(", ")}`);
});

test("no bare exclude entry shares a prefix with a file at the site root", () => {
  const bare = entries().filter((e) => !e.endsWith("/"));
  /* Directories are what the bare entries exist to remove — `mobile` naming the mobile/
     directory is the rule working. The exposure is a root-level FILE whose name starts
     with the entry, which is exactly how "ads" took ads.txt. */
  const files = readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => e.name);
  assert.ok(files.length > 20, `only ${files.length} root files read; the listing is the point`);
  for (const name of files) {
    for (const e of bare) {
      assert.equal(name.startsWith(e), false,
        `exclude "${e}" would swallow the root ${name} — the ads.txt failure; write "${e}/"`);
    }
  }
});
