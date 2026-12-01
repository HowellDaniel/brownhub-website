import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const css = readFileSync(path.join(root, 'css/style.css'), 'utf8');

const homeCss = css.slice(css.indexOf('/* Home classic computing glass */'));
const artwork = [
  'computing-grid.jpg',
  'computing-workspace.jpg',
  'design-studio.jpg',
  'design-composition.jpg',
  'graphics-interface.jpg',
];
const assetPair = (name) => [`images/home/${name}`, `images/home/hi/${name}`];
const plateArtwork = [
  'images/home/design-studio.jpg',
  'images/home/design-composition.jpg',
  'images/home/graphics-interface.jpg',
  'images/home/computing-workspace.jpg',
  'images/home/computing-grid.jpg',
];
const itPlates = new Set([
  'images/web/coding.jpg',
  'images/web/dashboard.jpg',
  'images/web/scene-10.jpg',
  'images/web/scene-8.jpg',
  'images/web/scene-3.jpg',
  'images/web/scene-5.jpg',
  'images/web/scene-9.jpg',
  'images/web/shop.jpg',
  'images/web/reel-poster.jpg',
]);

function tagAttribute(tag, attribute) {
  const match = tag.match(new RegExp(`\\s${attribute}="([^"]*)"`, 'i'));
  return match ? match[1] : null;
}

function srcOf(tag) {
  const value = tagAttribute(tag, 'src');
  return value ? value.replace(/[?#].*$/, '') : null;
}

test('the five artworks exist at both sizes and Home asks only for the one its veils show', () => {
  /* Every Home band wears a `dim` plate: measured, its 1600w copy moves at most
     0.49 of 255 behind that wash, so Home ships the base copy and nothing more.
     The hi copies stay on disk because catalog, services and about wear lifted
     bands that do show them — tests/page-backdrops.test.mjs holds that half. */
  for (const name of artwork) {
    for (const asset of assetPair(name)) {
      assert.equal(existsSync(path.join(root, asset)), true, `${asset} should exist`);
    }
    assert.match(html, new RegExp(`images/home/${name.replaceAll('.', '\\.')}`),
      `images/home/${name} should be referenced by Home`);
  }
  assert.doesNotMatch(html, /images\/home\/hi\//, 'Home should not ship a plate copy its own veils erase');
});

test('Home background plates use only the requested artwork or genuine IT pictures', () => {
  /* A plate or a card may wear a codec <source> in front of its <img>; these guards
     judge the <img>, whose own `src` is the fallback an engine without AVIF paints.
     tests/avif-tiers.test.mjs holds the rules over the <source>. */
  const plates = [...html.matchAll(/<div class="hold-plate"[^>]*>(?:\s*<picture>\s*)?(?:<source\b[^>]*>\s*)?(<img\b[^>]*>)/gi)].map(([, tag]) => srcOf(tag));
  assert.ok(plates.length >= 14, `expected the full set of held plates, found ${plates.length}`);
  for (const source of plates) {
    assert.ok(
      plateArtwork.includes(source) || itPlates.has(source),
      `background plate ${source} is neither requested artwork nor a genuine IT picture`,
    );
  }
  for (const source of plateArtwork) {
    assert.ok(plates.includes(source), `requested background artwork ${source} should back a Home band`);
  }
});

test('catalog cards keep their original product photography', () => {
  const flow = html.slice(html.indexOf('id="catalog-flow"'), html.indexOf('id="why"'));
  const cards = [...flow.matchAll(/<div class="media"[^>]*>(?:\s*<picture>\s*)?(?:<source\b[^>]*>\s*)?(<img\b[^>]*>)/gi)].map(([, tag]) => tag);
  const cardCount = [...flow.matchAll(/<a class="product-card/gi)].length;
  const cardSources = cards.map((tag) => srcOf(tag) ?? tagAttribute(tag, 'data-src')).filter(Boolean);
  assert.equal(cardSources.length, cardCount, 'every catalog card should keep its picture');
  assert.ok(cardCount >= 28, `expected the catalog rail to keep its cards, found ${cardCount}`);
  for (const source of cardSources) {
    assert.match(source, /^images\/catalog\//, `catalog card ${source} should be an original catalog photo`);
  }
});

test('the welcome card keeps its original signage picture untouched', () => {
  const promo = html.match(/<img class="promo__img"[^>]*>/i);
  assert.ok(promo, 'the welcome card image should exist');
  assert.equal(srcOf(promo[0]), 'images/brand/brownhub-signage.jpg');
});

test('the hero carries its three labels without a device picture', () => {
  assert.doesNotMatch(html, /hero__device/);
  assert.doesNotMatch(homeCss, /hero__device/);
  assert.equal([...html.matchAll(/class="hero__card hero__card--\d"/g)].length, 3);
});

test('the scoped classic-glass system stops at generic cards', () => {
  assert.match(homeCss, /body\[data-nav="home"\]\s*\{[^}]*--home-space-/s);
  assert.match(homeCss, /body\[data-nav="home"\]\s*\{[^}]*--home-cyan:/s);
  assert.match(homeCss, /body\[data-nav="home"\]\s*\{[^}]*--home-copper:/s);
  assert.match(homeCss, /body\[data-nav="home"\]\s*:is\(\.card,\.feature\)\s*\{[^}]*backdrop-filter:/s);
  assert.match(homeCss, /body\[data-nav="home"\]\s*:is\(\.card,\.feature\)\s*\{[^}]*box-shadow:[^}]*inset/s);
  assert.match(homeCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[^{]*\{[^}]*body\[data-nav="home"\]/s);
  assert.doesNotMatch(homeCss, /body\[data-nav="home"\][^{]*(?:#catalog-flow|\.product-card|\.promo__img|\.exp__card|\.exp__items|\.pstory__visual)/);
  const ledger = Number((html.match(/<link rel="stylesheet" href="css\/style\.min\.css\?v=(\d+)">/) || [])[1] || 0);
  assert.ok(ledger >= 182, "The glass layer must still sit at or past the cache version it shipped in");
});

/* Live over 4G at 390x844, Home's largest paint is VIDEO.hero__film showing
   images/web/reel-poster.jpg: FCP 1,780 ms, the poster's own bytes landing at 3,251 ms,
   LCP 3,368 ms. The picture is 71 KB — the whole wait is the queue in front of it,
   because Blink asks for a poster only once the <video> is laid out and at the video
   priority, below the page's own art. Measured in the rig, a preload scanned with the
   stylesheet starts that same request at 48 ms instead of 92 ms and still lands as ONE
   resource entry (initiatorType moves from `video` to `link`), so the hero pays for
   the picture once and pays for it first. */
test('the hero paints its poster without waiting for the video to be laid out', () => {
  const film = html.match(/<video class="hero__film"[^>]*>/i);
  assert.ok(film, 'the home hero should still carry its film');
  const poster = tagAttribute(film[0], 'poster');
  assert.ok(poster, 'the hero film should still name a poster');

  const head = html.slice(0, html.indexOf('<body'));
  const links = [...head.matchAll(/<link rel="preload"[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => tagAttribute(tag, 'as') === 'image');
  const match = links.find((tag) => (tagAttribute(tag, 'href') || '').replace(/[?#].*$/, '') === poster);
  assert.ok(match, `the hero's first picture (${poster}) is only asked for after layout`);
  assert.equal(tagAttribute(match, 'fetchpriority'), 'high',
    `${poster} is the largest thing a phone paints on Home — nothing should queue ahead of it`);
});

test('Home motion and interaction hooks remain intact', () => {
  assert.match(html, /<body data-nav="home">/);
  assert.match(html, /data-hold data-plate="dim"/);
  assert.match(html, /class="section band--ink pstory" id="process"/);
  assert.match(html, /class="pstory__pin"/);
  assert.match(html, /id="portfolio" data-pin="\.shots"/);
  assert.match(html, /id="customer-experience" data-pin="\.exp"/);
  // Same floor form as the stylesheet ledger above: the tag must stay, and it must
  // never fall back to a version whose cached copy predates the queue settle.
  const asked = (file) => Number((html.match(new RegExp(`js\\/${file}\\.js\\?v=(\\d+)`)) || [])[1] || 0);
  assert.ok(asked("pstory") >= 9, "the story driver must be at or past the queue-settle build");
  assert.ok(asked("pinband") >= 21, "the band driver must be at or past the queue-settle build");
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.hold-plate\{translate:none\}/);
});

/* A JPEG carries its own size in the start-of-frame marker, which is the only number
   here that cannot be edited to match a claim. */
function jpegSize(file) {
  const buf = readFileSync(path.join(root, file));
  for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const mark = buf[i + 1];
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  assert.fail(`${file} has no start-of-frame marker`);
}

test('the fourth process step paints a real piece of the shop, stamped to its own pixels', () => {
  const visuals = [...html.matchAll(/<div class="pstory__visual"([^>]*)>([\s\S]*?)<\/div>/g)];
  assert.equal(visuals.length, 4, `the story should hold four painted steps, found ${visuals.length}`);
  const [, attrs, inner] = visuals[3];
  const tag = inner.match(/<img\b[^>]*>/i);
  assert.ok(tag, 'step 04 should carry a picture');
  const source = srcOf(tag[0]);
  /* The three other steps show work the shop has actually made. This one wore a
     generated plate from images/collection/ — a red square and a grey bar that read
     as an empty shelf — so the step that promises "print-ready" showed nothing
     printed. A catalogue photograph is the only honest picture of delivered work. */
  assert.match(source, /^images\/catalog\//,
    `step 04 shows ${source}, which is an abstract plate and not a photograph of work the shop delivered`);
  assert.equal(existsSync(path.join(root, source)), true, `${source} should exist`);
  const { w, h } = jpegSize(source);
  const stamp = (name) => Number((attrs.match(new RegExp(`--${name}:(\\d+)`)) || [])[1]);
  assert.equal(stamp('art-w'), w, `--art-w should carry the file's own ${w}px width`);
  assert.equal(stamp('art-h'), h, `--art-h should carry the file's own ${h}px height`);
  assert.equal(Number(tagAttribute(tag[0], 'width')), w, 'the img width attribute should match the file');
  assert.equal(Number(tagAttribute(tag[0], 'height')), h, 'the img height attribute should match the file');
});

/* The plain stack is a state real visits land in: js/pstory.js:39 arms the pinned layer only
   behind matchMedia("(min-width:340px) and (min-height:520px)"), and `prefers-reduced-motion`
   or scripting off keeps it parked, so a 339px phone, a short window and a reduced-motion
   visitor all read this rule. Phones wider than the gate read it too — js/pstory.js:274 stands
   the stage down whenever fits() (:102) finds the screen has not enough left to hold it,
   measured in Blink 2026-12-01 at 340x844 and 390x844, where the page carried js-pinband but
   never js-pstory.
   It pinned `aspect-ratio:861/600` on all four steps while
   `object-fit:cover` filled the box, so a portrait flyer was cropped to a landscape window.
   Measured in Blink 2026-12-01 at 339px (mats 291x202.8) the four steps kept only 70%, 56%,
   87% and 61% of their own height; the same fractions at 390px reduced motion (342x238.3).
   The markup already stamps each mat's real pixels as --art-w/--art-h — proven against the
   JPEG's own start-of-frame marker just above — and the pinned rule reads them, so the
   fallback was the only layer discarding the number. */
test('the plain process story shows each picture at its own shape', () => {
  const sheet = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const block = sheet.match(/(?:^|})\s*\.pstory__visual\s*\{([^}]*)\}/);
  assert.ok(block, 'the unqualified .pstory__visual rule disappeared — the plain stack has no mat sizing');
  const ratio = (block[1].match(/aspect-ratio:\s*([^;}]+)/) || [])[1] || '';
  /* The defaults stay 861/600 so a mat the markup never stamps keeps today's exact box. */
  assert.match(ratio, /^var\(--art-w,\s*861\)\s*\/\s*var\(--art-h,\s*600\)$/,
    `the plain mat should be sized by its own stamp, but reads aspect-ratio:${ratio}`);
});

/* Honouring the ratio has a second cost the plain stack pays at desk width: its slide is one
   `grid-template-columns:1fr` column (the two-column arrangement only exists under
   html.js-pstory), so a mat in a 1440px visit measures the full 1264px column — 1264x1580 for
   the 608x760 flyer, and printed at 2.08x its own pixels. Measured in Blink 2026-12-01. The cap
   is the artwork's own width, which bounds the height AND stops the upscale, and it never binds
   on a phone (the column there measures 291-342px against stamps of 608-800px). */
test('the plain mat stops at its own pixels and lets the pinned stage keep its column', () => {
  const sheet = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const block = sheet.match(/(?:^|})\s*\.pstory__visual\s*\{([^}]*)\}/);
  const width = ((block && block[1].match(/(?:^|[;{\s])width:\s*([^;}]+)/)) || [])[1] || '';
  assert.match(width, /^min\(100%,\s*calc\(var\(--art-w,\s*861\)\s*\*\s*1px\)\)$/,
    `the plain mat should be capped at its own width, but reads width:${width || 'unset'}`);

  /* The cap has to be a `width`, not a `max-width`. With `justify-self:center` a grid item is
     sized by its content, and the content is a `width:100%` picture — so an undecoded lazy
     tile has no intrinsic size and the mat collapses to its own border. Measured in Blink
     2026-12-01 at 339x844: every mat booted at 2x2px and jumped to 291 wide on decode. An
     explicit width makes the box the column's arithmetic, so it stands before the file lands. */
  assert.doesNotMatch(block[1], /max-width:\s*min\(100%/,
    'a max-width cap leaves a centered mat sized by an undecoded picture');

  /* The cap belongs to the plain stack only. The pinned stage sizes the mat off --mat-d and its
     own stage column, so a leftover cap there would shrink a stage the driver already measured. */
  const pinned = sheet.match(/html\.js-pstory \.pstory__visual\s*\{([^}]*)\}/);
  assert.ok(pinned, 'the pinned .pstory__visual rule disappeared');
  assert.match(pinned[1], /width:\s*auto/,
    'the pinned stage must be freed from the plain cap');
  assert.match(pinned[1], /justify-self:\s*auto/,
    'the pinned stage must stretch its column, not centre inside it');
});
