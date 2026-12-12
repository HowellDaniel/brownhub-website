#!/usr/bin/env python3
"""Put the Luggage item into the nav row of every page js/nav.js wires.

Why this exists: `js/nav.js:155` appends the Luggage link to `#nav-menu` on any page
that omits it. The row is right-anchored, so a 56px `<li>` arriving at t≈405 slides
the whole bar sideways in front of the visitor — that is CLS, and it is invisible to a
scripting-off reader and to a crawler, which never sees the link at all. Declaring the
item in the markup removes both; nav.js still skips its insert when it finds one.

tests/nav-boot-stability.test.mjs enforces the rule for every document that loads
js/nav.js. This is the tool that satisfies it when a new page is added, or when a page
loses the line: it refuses rather than guesses, and it never rewrites a page that
already carries the item.

The prefix is not read from the file's depth alone — every sibling `index|about|contact`
href in the row must agree with it, so a page whose nav was written with a different
base gets rejected instead of quietly pointed at a 404. Generated pages never need this:
tools/galcollections.py and tools/blog_template.py both lift the donor's header, and both
donors (gallery.html, privacy.html) carry the item.

Usage: python3 tools/haulnav.py          # report only
       python3 tools/haulnav.py --apply  # write
"""
import os
import re
import sys

APPLY = "--apply" in sys.argv


def span(h):
    """The (start, end) of the <ul> holding id="nav-menu", walked so a nested </ul>
    inside the About drop cannot end the row early."""
    i = h.find('id="nav-menu"')
    if i < 0:
        return None
    s = h.rindex("<ul", 0, i)
    depth, j = 0, s
    tag = re.compile(r"<ul\b|</ul>")
    while True:
        m = tag.search(h, j)
        if m.group(0) == "<ul":
            depth += 1
        else:
            depth -= 1
            if depth == 0:
                return (s, m.end())
        j = m.end()


added, had, bad = [], [], []
for dp, dns, fns in os.walk("."):
    dns[:] = [d for d in dns if d != "node_modules" and not d.startswith(".")]
    for fn in sorted(fns):
        if not fn.endswith(".html"):
            continue
        f = os.path.join(dp, fn)
        h = open(f, encoding="utf-8").read()
        if "js/nav.js" not in h:
            continue
        s, e = span(h)
        block = h[s:e]
        if ">Luggage<" in block:
            had.append(f)
            continue
        prefix = "../" * (len(os.path.relpath(f, ".").split(os.sep)) - 1)
        sib = re.findall(r'href="([^"]*?)(?:index|about|contact)\.html"', block)
        if not sib or not all(x == prefix for x in sib):
            bad.append((f, prefix, sorted(set(sib))))
            continue
        top = re.match(r'<ul[^>]*>\s*\n([ \t]*)<li\b', block)
        if not top:
            bad.append((f, prefix, "no row indent"))
            continue
        indent = top.group(1)
        close = block.rindex("</ul>")
        ws = re.search(r"\n([ \t]*)$", block[:close])
        if not ws:
            bad.append((f, prefix, "no own-line </ul>"))
            continue
        new = block[:close][:ws.start()] + (
            "\n%s<li><a href=\"%shal.html\" class=\"nav__link\">Luggage</a></li>%s"
            % (indent, prefix, ws.group(0))) + block[close:]
        if APPLY:
            open(f, "w", encoding="utf-8").write(h[:s] + new + h[e:])
        added.append(f)

print("%s: add=%d had=%d rejected=%d" % ("APPLIED" if APPLY else "DRY",
                                         len(added), len(had), len(bad)))
for x in bad:
    print("  REJECT", x)
print("  had:", [os.path.relpath(x, ".") for x in had])
