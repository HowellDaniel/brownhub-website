#!/usr/bin/env python3
"""Make a page readable by the WebKit probe in tools/webkitmark.swift.

Why a fixture at all: WKWebView on this machine comes back with `location.href` on http but the
linked stylesheet resolved to https and `isSecureContext` true — the proxy in the network path
rewrites the scheme, so WebKit calls a same-directory stylesheet cross-origin. It then throws
SecurityError on `cssRules` and, worse, the cascade never applies: the probe measures an
unstyled header (517px) and reads every halo property as `none`. That is a measurement failure,
not a rendering failure, and it looks exactly like one.

So the fixture inlines the shipped stylesheet, which cannot be cross-origin, and points a <base>
at the repo root so the real relative <script src> tags and images still resolve over file://.

It also strips the CSP <meta>. The site's own policy is `style-src 'self'` with no
'unsafe-inline', so an inline <style> would be refused — and the CSP stays fully enforced on every
other leg of this work. Dropping it here proves how WebKit paints these rules, not what the page
is allowed to load, and the fixture is never served.

`takeSnapshot` in a process the WindowServer never marked visible can also hand back a frame from
before the page settled, which photographs the hero instead of the nav on a page whose pinned
drivers scroll it. Pass `nomotion` as the third argument to drop those drivers from the fixture; the
header, the island and the halo do not depend on them.

Usage: python3 tools/webkitfixture.py <page.html> [out-dir] [nomotion]   # default out-dir .bhfx
Then:  webkitmark <out-dir>/<page> <out.json> [shot.png] [width] [rot_deg]
"""
import os
import re
import sys

page = sys.argv[1] if len(sys.argv) > 1 else "index.html"
out_dir = sys.argv[2] if len(sys.argv) > 2 else ".bhfx"
nomotion = len(sys.argv) > 3 and sys.argv[3] == "nomotion"
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

src = os.path.join(root, page)
html = open(src, encoding="utf-8").read()
n = len(html)

html = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>\s*', "", html)

links = re.findall(r'<link rel="stylesheet" href="([^"]+)">', html)
styles = []
for href in links:
    path = href.split("?")[0].split("#")[0]
    f = os.path.normpath(os.path.join(root, os.path.dirname(page), path))
    if not os.path.isfile(f):
        sys.exit("REFUSE %s: stylesheet %s not found" % (page, href))
    styles.append((href, open(f, encoding="utf-8").read()))
for href, body in styles:
    tag = '<link rel="stylesheet" href="%s">' % href
    if tag in html:
        html = html.replace(tag, "<style>\n" + body + "\n</style>", 1)

dropped = 0
if nomotion:
    # scroll.js / pstory.js / pinband.js / catalog.js move the document; ambient.js paints pointer
    # layers over it. None of them is involved in the nav.
    def kill(m):
        global dropped
        if any(k in m.group(1) for k in ("scroll.js", "pstory.js", "pinband.js", "catalog.js", "ambient.js")):
            dropped += 1
            return ""
        return m.group(0)
    html = re.sub(r'<script src="([^"]+)"[^>]*></script>', kill, html)

if "<style>" not in html:
    sys.exit("REFUSE %s: no stylesheet was inlined" % page)

# <base> must come after <head> and before anything that resolves a URL.
head = re.search(r"<head[^>]*>", html)
if not head:
    sys.exit("REFUSE %s: no <head>" % page)
html = html[:head.end()] + '\n<base href="file://%s/">' % root + html[head.end():]

os.makedirs(os.path.join(root, out_dir), exist_ok=True)
dst = os.path.join(root, out_dir, os.path.basename(page))
open(dst, "w", encoding="utf-8").write(html)
print("fixture %s (%d bytes, %d stylesheet(s) inlined, CSP stripped, %d motion script(s) dropped, base -> %s)"
      % (os.path.relpath(dst, root), len(html), len(styles), dropped, root))
if n == len(html):
    print("  NOTE: nothing changed — check the selectors above actually match this document")
