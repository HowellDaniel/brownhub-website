#!/usr/bin/env python3
"""Turn the main nav row of every page into the Dynamic Island.

Why a tool and not an editor: the nav is written into 55 documents by hand. The island needs
new markup in each, and doing that by hand guarantees a page is missed — a missed page shows a
header whose items have nowhere to be relocated to, which is the state nobody notices until a
visitor says the language picker disappeared.

What the header holds. The island pill (mark, links, search, display mode) plus the utility band
that sits above it. The owner went through three rulings:

  2026-12-21  "Let the Language and My requests add up in the Island and show when hover"
              → the band was deleted and its two items moved into the pill's rail tail.
  2026-12-22  "Create a different Nav bar for language and My request like how it was but let it
              join the Island when scrolling and when hover let it separate from the island and be
              on it's own" → the band is back, and it is the thing that moves.
  2026-12-22  "Let the island be short, but becomes long the way it is when hover" → the pill's
              clipped shape is the resting state, so the rail no longer needs to reserve room for
              the two items at all.

So this tool writes THREE places for those items to live, and js/nav.js moves one copy of them
between two of the three:

  <ul id="topnav-slot">  in the band — the markup default, and where they stay with scripting off
  <ul id="nav-tail">     in the pill, used on a desk once the band has folded into the island
  <ul id="nav-menu">     the rail, which is the phone sheet — where they sit at ≤1199px

All three are <ul>, so a relocated <li> is always a valid list item. One copy is what keeps one
tab stop and one switcher; js/accounts.js:308 still renders "My requests" into #topnav-slot, so
restoring the slot restores the account item's home with no change to that script.

Four edits per document:

  1. `<nav class="nav container" …>` gets a `<div class="nav__island">` around its children. The
     nav keeps its `container` class: css/style.css owns the centring.
  2. the band is written under <header>, and the pill's tail under the rail.
  3. `is-island` goes on the root element, which is what the whole island layer is keyed to. It
     has to be markup rather than a script: `html.is-island` answers `--nav-h` before the first
     frame, and a var that arrives after it is the exact bug
     tests/nav-boot-stability.test.mjs exists to catch.
  4. the wordmark comes OUT of the header's logo anchor. It was written in here (and appended by
     js/main.js for anchors that had none) until the owner ruled "let it just be the logo"
     (2026-12-22); inside a max-content pill that late append was a sideways slide of the header.

Three input shapes are accepted and all end at the same output, which `check()` states once:
the plain old header (band with a <div> locale, no pill), the same page with the pill wrapped and
the band still standing, and the shipped island (band deleted, locale as the rail's last item).

Usage: python3 tools/islandnav.py          # report only
       python3 tools/islandnav.py --apply  # write
"""
import os
import re
import sys

APPLY = "--apply" in sys.argv

NAV_OPEN = '<nav class="nav container" aria-label="Main navigation">'
ISLAND_OPEN = '<div class="nav__island">'
LOCALE_DIV = '<div class="locale" id="locale" data-i18n="off"></div>'
LOCALE_LI = '<li class="locale" id="locale" data-i18n="off"></li>'
SLOT_LI = '<ul class="topnav__links" id="topnav-slot">'
SLOT_OLD = '<ul class="topnav__links" id="topnav-slot"></ul>'
TAIL = '<ul class="nav__tail" id="nav-tail"></ul>'
MENU_OPEN = '<ul class="nav__menu" id="nav-menu">'
ACTIONS = '<div class="nav__actions">'
HTML_TAG = re.compile(r"<html\b[^>]*>")
HEADER = re.compile(r'(<header class="site-header"[\s\S]*?</header>)')
HEADER_OPEN = re.compile(r"^([ \t]*)<header class=\"site-header\">[ \t]*$", re.M)
# The band in either of its two historical forms: the old one, where the switcher was a <div>
# beside an empty slot, and this one, where it is a <li> inside the slot.
BAND = re.compile(
    r"[ \t]*<div class=\"topnav\">\n"
    r"(?:[ \t]*<div class=\"container topnav__inner\">\n"
    r"(?:[ \t]*" + re.escape(LOCALE_DIV) + r"\n)?"
    r"(?:[ \t]*" + re.escape(SLOT_OLD) + r"\n)?"
    r"(?:[ \t]*" + re.escape(SLOT_LI) + r"\n"
    r"[ \t]*" + re.escape(LOCALE_LI) + r"\n"
    r"[ \t]*</ul>\n)?"
    r"[ \t]*</div>\n)?"
    r"[ \t]*</div>\n")
TAIL_LINE = re.compile(r"[ \t]*" + re.escape(TAIL) + r"\n")
LONE_LOCALE = re.compile(r"[ \t]*" + re.escape(LOCALE_LI) + r"\n")


def nav_span(h):
    """(start, end) of the main <nav>, or a reason string when the anchor is missing or
    ambiguous. The nav holds no nested <nav>, so the first </nav> after it is its own."""
    if h.count(NAV_OPEN) != 1:
        return "count=%d" % h.count(NAV_OPEN)
    s = h.index(NAV_OPEN)
    e = h.find("</nav>", s)
    return "no </nav> after the main nav" if e < 0 else (s, e)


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


def strip(h):
    """Every placement this tool has ever written, taken out — text only, there is nothing here
    that can fail. A re-run rebuilds the header from one shape rather than patching whichever of
    three it finds, which is the whole reason a regenerated page cannot lose the band or grow a
    second switcher."""
    h = BAND.sub("", h)
    h = TAIL_LINE.sub("", h)
    return LONE_LOCALE.sub("", h)


def place(h):
    """Write the band under the header and the tail inside the pill, at each neighbour's own
    indentation. Canonical indents are derived from the anchor lines rather than from whatever
    a previous run left behind, so repeated runs cannot walk the indentation sideways."""
    head = HEADER_OPEN.search(h)
    if not head:
        return None, "no <header class=\"site-header\"> line"
    ind = head.group(1) + "  "
    band = "\n".join([
        ind + '<div class="topnav">',
        ind + '  <div class="container topnav__inner">',
        ind + '    ' + SLOT_LI,
        ind + '      ' + LOCALE_LI,
        ind + '    </ul>',
        ind + '  </div>',
        ind + '</div>'])
    at = head.end()
    h = h[:at] + "\n" + band + h[at:]

    if h.count(ACTIONS) != 1:
        return None, "nav__actions count=%d" % h.count(ACTIONS)
    a = h.index(ACTIONS)
    line = h[:a].rindex("\n") + 1
    gap = re.match(r"[ \t]*", h[line:]).group(0)
    return h[:line] + gap + TAIL + "\n" + h[line:], None


def brand(h):
    """The header's logo anchor carries the MARK and nothing else — by the owner's ruling.

    "remove the Name Brownhub Studio by it's side, let it just be the logo" (2026-12-22).
    The wordmark used to be written in here (and appended by js/main.js:139 for anchors that
    had none), because the pill is `width:max-content`: a span arriving at t≈550 widened the
    island and slid the header sideways. Now the removal has to live in the generator too —
    otherwise the next rebuild lifts the name straight back out of the donor header, the same
    way the Luggage item and the `dir="auto"` guard were pinned here so a rebuild cannot lose
    them.

    Scoped to <header class="site-header">: the footer carries the same anchor, and the
    footer's own brand copy is not this ruling's business.
    """
    head = HEADER.search(h)
    if not head:
        return None, "no <header class=\"site-header\">"
    block = head.group(1)
    stripped = re.sub(r"[ \t]*<span class=\"brand-name\"[^>]*>.*?</span>\n?", "", block)
    if "brand-name" in stripped:
        return None, "a brand-name survived the strip"
    return h[:head.start(1)] + stripped + h[head.end(1):], None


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
    """The end state, stated once and applied to every shape. Anything short of it is a
    document that would render a half-migrated header."""
    if new.count(ISLAND_OPEN) != 1:
        return "island wrapper count != 1"
    if new.count("</nav>") != h.count("</nav>"):
        return "unbalanced </nav>"
    if new.count('<div class="topnav">') != 1:
        return "utility band count != 1"
    if new.count('id="topnav-slot"') != 1:
        return "the band slot count != 1: js/accounts.js renders the account item into it"
    if new.count(TAIL) != 1:
        return "the pill's tail count != 1: the folded items would have nowhere to land"
    if new.count(LOCALE_LI) != 1 or LOCALE_DIV in new:
        return "not exactly one language item, in <li> form"
    slot = new.index('id="topnav-slot"')
    if not slot < new.index(LOCALE_LI) < new.find("</ul>", slot):
        return "the language item must sit inside the band's slot"
    if new.index('id="nav-tail"') > new.index(ACTIONS):
        return "the tail must sit before the controls, not after them"
    if "is-island" not in HTML_TAG.search(new).group(0):
        return "no is-island on the root element"
    head = HEADER.search(new)
    if not head:
        return "the header disappeared"
    if "brand-name" in head.group(1):
        return "the header still wears the brand wordmark — the owner ruled the mark alone"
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

        # a page with no utility band and no switcher (nexus-lab) keeps the header it has: the
        # island layer is gated on html.is-island, so it is untouched by it.
        if '<div class="topnav">' not in h and LOCALE_LI not in h and LOCALE_DIV not in h:
            untouched.append(f)
            continue

        new = strip(h)
        if ISLAND_OPEN not in new:
            new, why = wrap(new)
        new, why = place(new) if new else (None, why)
        new, why = brand(new) if new else (None, why)
        new, why = add_class(new) if new else (None, why)

        if new is None:
            rejected.append((f, why))
            continue
        why = check(new, h)
        if why:
            rejected.append((f, why))
            continue
        if new == h:
            skipped.append(f)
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
