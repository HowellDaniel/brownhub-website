import Cocoa
import WebKit

// WebKit (Safari engine) probe for the Dynamic Island nav.
//
// Blink is not the shipping engine for a third of these visitors, and three pieces of the island are
// exactly the kind of thing an engine quietly refuses:
//
//   * the short-pill clip lives in an @media (hover:hover) NESTED inside @media (min-width:1200px) —
//     a non-recursive CSSOM walk cannot see it, so a dropped nested block would read as "no clip rule"
//     rather than "the rule is there and applies".
//   * the rail stops clipping while an About panel is open through :has(). If the engine drops the
//     selector the panel is cut off by an overflow:hidden ancestor, silently.
//   * the glass is backdrop-filter on a ::before behind isolation:isolate on the header.
//
// Trap carried from tools/webkitfx.swift: over file:// WKWebView treats a linked stylesheet as
// cross-origin, so cssRules throws SecurityError and the whole walk reports zero rules. Point this at
// the http origin the rig serves, not at the file on disk.
//
// That advice is wrong on this macOS, and both halves are measured here (2026-12-22):
//
//   * http://127.0.0.1:<port> does NOT deliver the sheet. WebKit's HTTPS-First mode rewrites the
//     subresource to https://127.0.0.1:<port>, a plain-HTTP server cannot answer it, and the page
//     renders with no CSS at all: --nav-h empty, .site-header position:static, and the cssRules read
//     throwing the SAME SecurityError as the file:// trap. So a dead sheet and a protected sheet are
//     indistinguishable from the exception alone — read document.styleSheets[0].href and look at the
//     SCHEME. Wrapping the probe in a real .app bundle with NSAllowsArbitraryLoads did not stop it.
//   * file:// is therefore the arm that measures: the sheet applies, nav.js runs (js-nav present),
//     and computed styles are truthful. cssRules still throws, so the rule-presence questions are
//     answered by what COMPUTES, which is the stronger proof anyway: .nav__menu max-width:0 at
//     >=1200px means the @media (hover:hover) nested inside @media (min-width:1200px) survived this
//     parser, and .nav__menu overflow flipping hidden->visible on .is-open means :has() is live.
//   * What file:// cannot settle is :focus-within. A probe process here never becomes key
//     (isKeyWindow false, document.hasFocus() false) even with a borderless key-capable window,
//     .regular policy and activate(ignoringOtherApps:), so DOM focus moves without the :focus
//     pseudo-class engaging. The control that says so lives in the payload: R.ctrl_focus focuses a
//     freshly created anchor — if that FAILS while R.ctrl_active is ok, the nav link's false is this
//     rig having no key window, not Safari dropping the release. Do not report that as a product bug.
//
// Usage: islandwk <url|file> <out.json> [width] [height]
final class Delegate: NSObject, WKNavigationDelegate {
    let expr: String
    let outPath: String
    var done = false
    var host: NSWindow?
    init(expr: String, outPath: String) { self.expr = expr; self.outPath = outPath }
    func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
        // two beats, so deferred `js/nav.js` has actually run before anything is read
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
            self.host?.makeKeyAndOrderFront(nil)
            self.host?.makeFirstResponder(wv)
            NSApp.setActivationPolicy(.regular)
            NSApp.activate(ignoringOtherApps: true)
            self.host?.makeKeyAndOrderFront(nil)
            self.host?.level = .floating
            // activation is a round trip to the window server: pump until it lands, then read the state
            for _ in 0..<30 {
                RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05))
                if self.host?.isKeyWindow == true { break }
            }
            /* the rig's own state, written into the page so a failed focus door can be told from a
               real one. If key/first-responder are false, nothing in this process can hold :focus. */
            let nat = "{\"key\":\(self.host?.isKeyWindow == true),\"main\":\(self.host?.isMainWindow == true),"
                    + "\"visible\":\(self.host?.isVisible == true),\"app_active\":\(NSApp.isActive),"
                    + "\"is_first_responder\":\(self.host?.firstResponder === wv)}"
            wv.evaluateJavaScript("window.__bhNat=\(nat);", completionHandler: nil)
            wv.evaluateJavaScript(self.expr) { result, err in
                let payload: String
                if let err = err { payload = "{\"error\":\"\(err.localizedDescription)\"}" }
                else if let s = result as? String { payload = s }
                else { payload = "{\"raw\":\"\(String(describing: result))\"}" }
                try? payload.write(toFile: self.outPath, atomically: true, encoding: .utf8)
                print(payload)
                self.done = true
                CFRunLoopStop(CFRunLoopGetMain())
            }
        }
    }
}

let args = CommandLine.arguments
let target = args.count > 1 ? args[1] : "about:blank"
let out = args.count > 2 ? args[2] : "/tmp/islandwk.json"
let W = args.count > 3 ? (Int(args[3]) ?? 1440) : 1440
let H = args.count > 4 ? (Int(args[4]) ?? 900) : 900

let cfg = WKWebViewConfiguration()
let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: W, height: H), configuration: cfg)

/* A faceless WKWebView is never the key view: document.activeElement moves, but the :focus and
   :focus-within pseudo-classes never engage. This clip is released by :focus-within, so without a
   real key window the rig reports "Safari cannot reach the nav by keyboard" when what it found was
   its own window-less state. Park an offscreen key window and read window.hasFocus() as the proof
   the door was ever able to open. */
final class KeyWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let win = KeyWindow(contentRect: NSRect(x: -8000, y: -8000, width: W, height: H),
                    styleMask: [.borderless], backing: .buffered, defer: false)
win.isReleasedWhenClosed = false
win.title = "islandwk-probe"
win.contentView = wv

let expr = """
(function(){
  var R = {}, d = document, de = d.documentElement;
  R.ua = navigator.userAgent;
  R.viewport = innerWidth + 'x' + innerHeight;
  R.js_nav = de.classList.contains('js-nav');
  R.is_island = de.classList.contains('is-island');
  R.cls = de.className;
  R.mq = { wide1200: matchMedia('(min-width: 1200px)').matches,
           wide1199: matchMedia('(max-width:1199px)').matches,
           hover: matchMedia('(hover:hover)').matches,
           fine: matchMedia('(pointer:fine)').matches };

  /* --- 1. does the engine keep the rules, nested or not? --- */
  function walk(rules, cond, hits, depth) {
    if (depth > 6) return;
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.type === 4) { walk(r.cssRules, (cond ? cond + ' && ' : '') + (r.conditionText || ''), hits, depth + 1); continue; }
      if (r.type === 1 && r.selectorText && /nav__island|topnav|nav__menu|nav__tail|is-tail-merged|site-header/.test(r.selectorText)) {
        hits.push({ sel: r.selectorText, cond: cond || '-', css: (r.cssText || '').slice(0, 220) });
      }
    }
  }
  var hits = [];
  var sheets = d.styleSheets;
  R.sheets = sheets.length;
  /* --- 0. is the sheet even there, and did it load? A blocked cssRules read and a failed load can
         look identical, and only one of them means the engine refused the CSS. --- */
  R.load = { sheet_hrefs: [].map.call(sheets, function (x) { return x.href; }),
             link_nodes: [].map.call(d.querySelectorAll('link[rel="stylesheet"]'), function (l) { return l.getAttribute('href'); }),
             base: d.baseURI,
             css_entries: [].filter.call(performance.getEntriesByType('resource'), function (e) {
               return /style\\.min\\.css|nav\\.js/.test(e.name);
             }).map(function (e) { return e.name.split('/').pop() + ' transfer=' + e.transferSize + ' encoded=' + (e.encodedBodySize||'-') + ' dec=' + (e.decodedBodySize||'-') + ' dur=' + Math.round(e.duration); }) };
  /* control: does this engine apply an inline rule at all? if the control paints, CSS works and the
     real sheet is what failed. if the control does not paint, the probe itself is lying. */
  var ctl = d.createElement('style');
  ctl.textContent = '#bhctl{position:absolute;top:0;left:0;width:73px;height:37px}';
  d.head.appendChild(ctl);
  var cel = d.createElement('div'); cel.id = 'bhctl'; d.body.appendChild(cel);
  var cb = cel.getBoundingClientRect();
  R.control = cb.width + 'x' + cb.height;
  ctl.parentNode.removeChild(ctl); cel.parentNode.removeChild(cel);
  for (var s = 0; s < sheets.length; s++) {
    var rules;
    try { rules = sheets[s].cssRules; } catch (e) { R['sheet' + s + '_blocked'] = String(e); continue; }
    if (rules) walk(rules, '', hits, 0);
  }
  R.rule_count = hits.length;
  function find(re) { for (var i = 0; i < hits.length; i++) if (re.test(hits[i].sel) && re.test(hits[i].css)) return hits[i]; return null; }
  var clip = null, bandfold = null, harrule = null;
  for (var i = 0; i < hits.length; i++) {
    if (!clip && /\\.nav__island:not\\(:hover\\)/.test(hits[i].sel) && /max-width/.test(hits[i].css)) clip = hits[i];
    if (!bandfold && /is-tail-merged/.test(hits[i].sel) && /max-height/.test(hits[i].css)) bandfold = hits[i];
    if (!harrule && /nav__menu:has\\(/.test(hits[i].sel)) harrule = hits[i];
  }
  R.clip_rule = clip ? { sel: clip.sel, cond: clip.cond } : null;
  R.band_fold_rule = bandfold ? { sel: bandfold.sel, cond: bandfold.cond } : null;
  R.has_rule = harrule ? { sel: harrule.sel, cond: harrule.cond } : null;
  R.supports_has = !!(CSS.supports && CSS.supports('selector(:has(.nav__menu))'));

  /* --- 2. what actually computes --- */
  function cs(sel, props) {
    var e = d.querySelector(sel); if (!e) return { missing: sel };
    var c = getComputedStyle(e), o = {};
    for (var p = 0; p < props.length; p++) o[props[p]] = c.getPropertyValue(props[p]);
    var r = e.getBoundingClientRect();
    o._box = Math.round(r.x) + ',' + Math.round(r.y) + ',' + Math.round(r.width) + 'x' + Math.round(r.height);
    o._kids = e.children.length;
    return o;
  }
  R.navh = getComputedStyle(de).getPropertyValue('--nav-h').trim();
  R.band = cs('.topnav', ['max-height', 'height', 'overflow', 'opacity', 'transition-property', 'transition-duration']);
  R.header = cs('.site-header', ['position', 'top', 'z-index', 'isolation', 'background-color']);
  R.island = cs('.nav__island', ['top', 'height', 'width', 'border-radius', 'background-color', 'box-shadow']);
  R.rail = cs('.nav__menu', ['max-width', 'width', 'overflow', 'opacity', 'display', 'position', 'transition-property']);
  R.tail = cs('.nav__tail', ['display', 'max-width', 'opacity']);
  if (R.rail && !R.rail.missing) { var re = d.querySelector('.nav__menu'); R.rail._fit = re.scrollWidth + '/' + re.clientWidth; }

  /* the glass lives on a pseudo-element, which needs the second argument. An engine that does not
     parse backdrop-filter reports it as the empty string, and that is the whole question here. */
  var isl = d.querySelector('.nav__island');
  if (isl) {
    var b = getComputedStyle(isl, '::before'), a = getComputedStyle(isl, '::after');
    R.before = { backdrop_filter: b.getPropertyValue('backdrop-filter') || b.getPropertyValue('-webkit-backdrop-filter'),
                 webkit_backdrop: b.getPropertyValue('-webkit-backdrop-filter'),
                 content: b.getPropertyValue('content'), opacity: b.getPropertyValue('opacity'),
                 filter: b.getPropertyValue('filter'), z_index: b.getPropertyValue('z-index') };
    R.after = { content: a.getPropertyValue('content'),
                background_image: (a.getPropertyValue('background-image') || '').slice(0, 120),
                opacity: a.getPropertyValue('opacity'), mix: a.getPropertyValue('mix-blend-mode') };
    R.gx = getComputedStyle(isl).getPropertyValue('--gx').trim();
    R.gy = getComputedStyle(isl).getPropertyValue('--gy').trim();
  }
  var band = d.querySelector('.topnav'), slot = d.getElementById('topnav-slot'), tail = d.getElementById('nav-tail');
  R.items = { in_slot: slot ? slot.children.length : -1, in_tail: tail ? tail.children.length : -1,
              names: [].map.call(slot ? slot.children : [], function (e) { return (e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 14); }).join(',') };
  R.header_merged = !!(d.querySelector('.site-header') && d.querySelector('.site-header').classList.contains('is-tail-merged'));
  R.scrollY = Math.round(scrollY);

  /* --- 3. the two behavioural doors. Hover cannot be driven from a plain WKWebView, but the clip is
         :not(:hover):not(:focus-within), so focus is the available lever — and :has() is the other
         release. Both are read as a computed CHANGE, because a matches() on a selector the engine
         parsed differently can still report the wrong thing. A focus() that the view refuses (no key
         window) must announce itself, otherwise a harness limitation reads as a product bug. --- */
  R.before_focus = R.rail && R.rail['max-width'];
  R.nat = (typeof window.__bhNat !== 'undefined') ? window.__bhNat : null;
  /* calibration, before any negative is believed: (a) does this expression runtime keep optional
     chaining, and (b) can a focus created in this tick hold :focus at all. If the fresh link fails,
     the nav link's failure is this process having no key window, not Safari dropping :focus-within. */
  var seed = { a: 1, b: { c: 2 } };
  R.ctrl_chain = (seed?.a === 1 && seed?.b?.c === 2) ? 'ok' : 'FAIL';
  var tmp = d.createElement('a'); tmp.href = '#'; tmp.textContent = 'x'; d.body.appendChild(tmp);
  tmp.focus();
  R.ctrl_focus = tmp.matches(':focus') ? 'ok' : 'FAIL';
  R.ctrl_active = d.activeElement === tmp ? 'ok' : 'FAIL';
  tmp.remove();
  var isl2 = d.querySelector('.nav__island');
  function railmax() { var e = d.querySelector('.nav__menu'); return e ? getComputedStyle(e).getPropertyValue('max-width') : 'no-rail'; }
  var link = isl2 ? (isl2.querySelector('.nav__menu a') || isl2.querySelector('a')) : null;
  R.focus_target = link ? (link.tagName.toLowerCase() + '.' + String(link.className || '').split(' ')[0] + ' in-island:' + isl2.contains(link)) : 'none';
  if (link) {
    link.focus();
    R.active = d.activeElement ? (d.activeElement.tagName.toLowerCase() + ' in-island:' + (isl2 ? isl2.contains(d.activeElement) : '?')) : 'none';
    R.win_focus = d.hasFocus ? d.hasFocus() : 'no-api';
    R.after_focus = railmax();
    R.focus_within = isl2 ? isl2.matches(':focus-within') : null;
    /* self-focus separates the two failure modes: :focus matching while :focus-within does not is an
       engine gap; neither matching while hasFocus() is false is this rig having no key window. */
    R.self_focus = link.matches(':focus');
    link.blur();
  }
  /* the :has() release: open the About drop and the rail must stop clipping. If WebKit dropped the
     :has() rule the overflow stays hidden and the panel is cut by the rail's own box. */
  var drop = d.querySelector('.nav__item--drop');
  R.has_probe = drop ? 'found' : 'absent';
  if (drop) {
    var o0 = railmax(), ov0 = getComputedStyle(d.querySelector('.nav__menu')).getPropertyValue('overflow');
    drop.classList.add('is-open');
    R.has_open = { max: railmax(), overflow_before: ov0,
                   overflow_after: getComputedStyle(d.querySelector('.nav__menu')).getPropertyValue('overflow'),
                   rail_has: d.querySelector('.nav__menu').matches(':has(.nav__item--drop.is-open)') };
    drop.classList.remove('is-open');
  }
  return JSON.stringify(R, null, 1);
})()
"""

let delegate = Delegate(expr: expr, outPath: out)
delegate.host = win
wv.navigationDelegate = delegate
win.orderFront(nil)
win.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
// let AppKit land the activation before the page is asked to hold focus
for _ in 0..<12 { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
if target.hasPrefix("http") {
    wv.load(URLRequest(url: URL(string: target)!))
} else {
    let fileURL = URL(fileURLWithPath: target)
    wv.loadFileURL(fileURL, allowingReadAccessTo: fileURL.deletingLastPathComponent())
}
let deadline = Date().addingTimeInterval(45)
while !delegate.done && Date() < deadline {
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.1))
}
win.orderOut(nil)
if !delegate.done { print("{\"error\":\"timeout — no didFinish, or the page never ran the probe\"}"); exit(2) }
