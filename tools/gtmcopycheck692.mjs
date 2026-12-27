/*
  Proves every sentence this site now publishes about consent is a dictionary key
  in all twelve full dictionaries, and that the sentences GTM made untrue are gone
  from both the source files and the key lists. A key nobody renders is invisible
  to every other test, so this reads the shipped HTML and cookies.js rather than
  trusting what the writer intended.
*/
import { readFileSync } from "node:fs";

const FULL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];
const PARA = /<p>([\s\S]*?)<\/p>/g;

function body(file) {
  return [...readFileSync(file, "utf8").matchAll(PARA)].map((m) => m[1].trim());
}

function para(file, needle) {
  const hits = body(file).filter((t) => t.includes(needle));
  if (hits.length !== 1) throw new Error(`${file}: "${needle}" matched ${hits.length} paragraphs, want 1`);
  if (hits[0].includes("<")) throw new Error(`${file}: paragraph carries inline markup, so it is not one key`);
  return hits[0];
}

const src = readFileSync("js/cookies.js", "utf8");
const at = src.indexOf('id: "analytics"');
if (at < 0) throw new Error("js/cookies.js: no analytics category");
const lit = src.slice(at).match(/\n\s+desc: "((?:[^"\\\n]|\\.)*)"/);
if (!lit) throw new Error("js/cookies.js: analytics desc is not a single-line literal, so it is not one key");

const want = [
  ["js/cookies.js Analytics desc", lit[1]],
  ["privacy.html Storage on your device", para("privacy.html", "This site saves a few small things")],
  ["privacy.html Counting visits", para("privacy.html", "the studio counts its own page reads")],
  ["security.html keeps on your device", para("security.html", "Allowing Analytics adds Google")],
];

/* what GTM made untrue, in the wording it had before this change */
const RETIRED = [
  "not another company's",
  "That is the whole list",
  "the counter does not run on a refusal",
];

const dicts = new Map(FULL.map((c) => [c, JSON.parse(readFileSync(`i18n/${c}.json`, "utf8"))]));
let bad = 0;

for (const [name, key] of want) {
  const missing = FULL.filter((c) => !(key in dicts.get(c)));
  console.log(`${missing.length ? "NOT KEYED" : "keyed    "}  ${name}  ${key.length} chars  ` +
    `${missing.length ? missing.join(" ") : "12/12"}`);
  if (missing.length) bad++;
}

for (const phrase of RETIRED) {
  const asKey = FULL.filter((c) => Object.keys(dicts.get(c)).some((k) => k.includes(phrase)));
  const inSrc = ["js/cookies.js", "privacy.html", "security.html"]
    .filter((f) => readFileSync(f, "utf8").includes(phrase));
  console.log(`${asKey.length || inSrc.length ? "STALE   " : "retired "}  "${phrase}"  ` +
    `keys:${asKey.length ? asKey.join(" ") : "none"}  files:${inSrc.length ? inSrc.join(" ") : "none"}`);
  if (asKey.length || inSrc.length) bad++;
}

console.log(bad ? `\n${bad} problems` : "\nevery published sentence is keyed in all twelve, and no retired claim survives");
process.exit(bad ? 1 : 0);
