#!/usr/bin/env python3
"""Turn the main nav row of every page into the Dynamic Island.

Why a tool and not an editor: the nav is written into 55 documents by hand. The island
needs one new wrapper in each, and doing that by hand guarantees a page is missed — a
missed page shows a header that collapses on scroll but never opens, the one state nobody
notices until a visitor reports it.

What the island holds. The whole header: the mark, the links, search and display mode, and
the two items that used to sit in their own band at the top of the page — the language
switcher and the "My requests" item that js/accounts.js renders. The owner ruled that on
2026-12-21: "Let the Language and My requests add up in the Island and show when hover."
So the utility row is deleted, its language item becomes the last <li> of the rail, and
"My requests" arrives there through js/accounts.js:308, whose existing fallback appends to
#nav-menu when there is no #topnav-slot to fill. That fallback is the reason the slot is
removed rather than relocated: one account item, written by one script, in one place.

So the transform is four edits per document:

  1. `<nav class="nav container" …>` gets a `<div class="nav__island">` around its
     children. The nav keeps its `container` class: css/style.css owns the centring.
  2. the utility row comes out, and `<li class="locale">` goes in at the rail tail.
  3. `is-island` goes on the root element, which is what the whole island layer is keyed
     to. It has to be markup rather than a script: `html.is-island` answers `--nav-h`
     before the first frame, and a var that arrives after it is the exact bug
     tests/nav-boot-stability.test.mjs exists to catch.
  4. the brand name goes into the header's logo anchor, where js/main.js:139 has been
     putting it at runtime. Inside a max-content pill that late append is a sideways slide
     of the whole header, so it belongs in the markup.

Shape A is a HEAD-like document (plain main row, utility row present). Shape B is the
island already wrapped with the utility row still above it — the state of the tree when
this ruling changed. Both end at the same shape, which `check()` states once.

`<noscript>`/crawler readers keep every link: the island's own hiding is gated on
`html.js-nav` (js/theme.js, parser-blocking), and `html:not(.is-island) .nav__island`
renders as `display:contents`, so without scripting the wrapper disappears and the old
flex row is exactly what it was.

Usage: python3 tools/islandnav.py          # report only
       python3 tools/islandnav.py --apply  # write
"""
import os
import re
import sys

APPLY = "--apply" in sys.argv

NAV_OPEN = '<nav class="nav container" aria-label="Main navigation">'
ISLAND_OPEN = '<div class="nav__island">'
LOCALE = '<div class="locale" id="locale" data-i18n="off"></div>'
LOCALE_LI = '<li class="locale" id="locale" data-i18n="off"></li>'
SLOT = '<ul class="topnav__links" id="topnav-slot"></ul>'
MENU_OPEN = '<ul class="nav__menu" id="nav-menu">'
HTML_TAG = re.compile(r"<html\b[^>]*>")
HEADER = re.compile(r'(<header class="site-header"[\s\S]*?</header>)')
LOGO_ANCHOR = re.compile(r'(<a\b[^>]*class="nav__logo"[^>]*>)([\s\S]*?)(</a>)')
BRAND = '<span class="brand-name" aria-hidden="true">BrownHub Studio</span>'
UL_OPEN = re.compile(r"<ul[\s>]")
TOPBAR = re.compile(
    r"[ \t]*<div class=\"topnav\">\n"
    r"[ \t]*<div class=\"container topnav__inner\">\n"
    r"[ \t]*" + re.escape(LOCALE) + r"\n"
    r"[ \t]*" + re.escape(SLOT) + r"\n"
    r"[ \t]*</div>\n"
    r"[ \t]*</div>\n")


def nav_span(h):
    """(start, end) of the main <nav>, or a reason string when the anchor is missing or
    ambiguous. The nav holds no nested <nav>, so the first </nav> after it is its own."""
    if h.count(NAV_OPEN) != 1:
        return "count=%d" % h.count(NAV_OPEN)
    s = h.index(NAV_OPEN)
    e = h.find("</nav>", s)
    return "no </nav> after the main nav" if e < 0 else (s, e)


def rail_close(h):
    """Index of the </ul> that closes the nav rail, or a reason string. The About panel
    is a nested <ul>, so this walks depth instead of taking the first close it sees."""
    if h.count(MENU_OPEN) != 1:
        return "nav__menu count=%d" % h.count(MENU_OPEN)
    i = h.index(MENU_OPEN) + len(MENU_OPEN)
    depth = 1
    while True:
        o = UL_OPEN.search(h, i)
        c = h.find("</ul>", i)
        if c < 0:
            return "no closing </ul> for the nav rail"
        if o and o.start() < c:
            depth += 1
            i = o.start() + 3
        else:
            depth -= 1
            if depth == 0:
                return c
            i = c + 5


def wrap(h):
    """Put the island wrapper around the nav's children. Returns (text, None) or
    (None, reason) — a nav this tool cannot walk is reported, never guessed at."""
    span = nav_span(h)
    if isinstance(span, str):
        return None, span
    s, e = span
    indent = re.match(r"[ \t]*", h[h[:s].rindex("\n") + 1:]).group(0) + "  "
    inner = h[s + len(NAV_OPEN):e]
    tail = re.search(r"[ \t]*$", inner)
    return (h[:s + len(NAV_OPEN)] + "\n" + indent + ISLAND_OPEN + inner[:tail.start()]
            .rstrip("\n") + "\n" + indent + "</div>" + tail.group(0) + h[e:]), None


def fold(h):
    """Utility row out, language item as the rail's last item. Idempotent, and it repairs
    its own placement: the item is taken out wherever it sits and written again at the tail,
    so a re-run cannot drift the indentation or leave a second copy."""
    if TOPBAR.search(h):
        if LOCALE_LI in h:
            return None, "rail already holds a language item while the utility row is up"
        h = TOPBAR.sub("", h, count=1)
    if LOCALE_LI not in h:
        return None, "no utility row and no rail language item"
    h = h.replace(LOCALE_LI, "")
    at = rail_close(h)
    if isinstance(at, str):
        return None, at
    # Canonical indentation, derived from the rail's own <ul> line rather than from whatever
    # indent the </ul> line happens to have: a previous run of this tool shifted it, and an
    # indent read from the damaged line would grow by two on every run.
    ul_line = h[:h.index(MENU_OPEN)].rindex("\n") + 1
    ind = re.match(r"[ \t]*", h[ul_line:]).group(0)
    line = h[:at].rindex("\n") + 1
    head = h[:line].rstrip()
    return (head + "\n" + ind + "  " + LOCALE_LI + "\n" + ind + h[at:]), None


def brand(h):
    """The brand name goes in the markup, in the header's own logo anchor and nowhere else.

    js/main.js:139 appends this span at runtime and skips an anchor that already has one. On
    the old full-width band that append was invisible; inside the island the pill is
    `width:max-content` and centred, so a 157px span arriving at t≈550 widens the pill and
    slides the whole header sideways — measured at 0.00685 of boot CLS on a slow desk load,
    with no pointer involved. Markup is the fix, the same way the Luggage item is.

    Scoped to <header class="site-header"> because the footer carries the same anchor, and
    main.js only writes into the header's.
    """
    head = HEADER.search(h)
    if not head:
        return None, "no <header class=\"site-header\">"
    block = head.group(1)
    if "brand-name" in block:
        return h, None
    m = LOGO_ANCHOR.search(block)
    if not m:
        return None, "no logo anchor inside the header"
    new_block = block[:m.end(2)] + BRAND + block[m.end(2):]
    return h[:head.start(1)] + new_block + h[head.end(1):], None


def add_class(h):
    m = HTML_TAG.search(h)
    if not m:
        return None, "no <html> tag"
    tag = m.group(0)
    if "class=" in tag:
        if "is-island" in tag:
            return h, None
        new = re.sub(r'class="([^"]*)"', lambda x: 'class="%s is-island"' % x.group(1), tag, count=1)
    else:
        new = tag[:-1] + ' class="is-island">'
    return h[:m.start()] + new + h[m.end():], None


def check(new, h):
    """The end state, stated once and applied to both shapes. Anything short of it is a
    document that would render a half-migrated header."""
    if new.count(ISLAND_OPEN) != 1:
        return "island wrapper count != 1"
    if new.count("</nav>") != h.count("</nav>"):
        return "unbalanced </nav>"
    if TOPBAR.search(new) or '<div class="topnav">' in new:
        return "utility row still standing"
    if new.count(LOCALE_LI) != 1:
        return "rail language item count != 1"
    if SLOT in new:
        return "topnav-slot left behind: js/accounts.js would render the account item twice"
    if "is-island" not in HTML_TAG.search(new).group(0):
        return "no is-island on the root element"
    head = HEADER.search(new)
    if not head or head.group(1).count("brand-name") != 1:
        return "the header's logo anchor does not carry exactly one brand name"
    return None


done, skipped, untouched, rejected = [], [], [], []
for dp, dns, fns in os.walk("."):
    dns[:] = [d for d in dns if d != "node_modules" and not d.startswith(".")]
    for fn in sorted(fns):
        if not fn.endswith(".html"):
            continue
        f = os.path.join(dp, fn)
        h = open(f, encoding="utf-8").read()
        if NAV_OPEN not in h:
            continue

        # a page with no utility row (nexus-lab) keeps the header it has: the island layer
        # is gated on html.is-island, so it is untouched by it.
        if '<div class="topnav">' not in h and LOCALE_LI not in h:
            untouched.append(f)
            continue

        if ISLAND_OPEN in h:
            # ---- shape B: island wrapped, utility row still above it ----
            new, why = fold(h)
            new, why = brand(new) if new else (None, why)
            new, why = add_class(new) if new else (None, why)
        else:
            # ---- shape A: the plain main row ----
            new, why = wrap(h)
            new, why = fold(new) if new else (None, why)
            new, why = brand(new) if new else (None, why)
            new, why = add_class(new) if new else (None, why)

        if new is None:
            rejected.append((f, why))
            continue
        if new == h:
            skipped.append(f)
            continue
        why = check(new, h)
        if why:
            rejected.append((f, why))
            continue
        if APPLY:
            open(f, "w", encoding="utf-8").write(new)
        done.append(f)

print("%s: changed=%d already=%d left-alone=%d rejected=%d"
      % ("APPLIED" if APPLY else "DRY", len(done), len(skipped), len(untouched), len(rejected)))
print("  left alone:", [os.path.relpath(x, ".") for x in untouched])
for x in rejected:
    print("  REJECT", os.path.relpath(x[0], "."), "-", x[1])
print("  changed:", ", ".join(os.path.relpath(x, ".") for x in done[:6]),
      "…" if len(done) > 6 else "")
