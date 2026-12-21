import Foundation
import WebKit

// WebKit (Safari engine) probe for the Dynamic Island nav and the mark's spinning halo.
//
// Why a second harness next to tools/webkitfx.swift: that one answers whether WebKit PARSES the
// shipped (hover:none) blocks. This one answers whether the island actually RENDERS in a second
// engine — the halo is built from conic-gradient, a radial mask and a chain of drop-shadows, all
// of which have engine-specific compositing histories, and the pill is centred with logical
// properties inside a flex row. Blink alone would not catch a WebKit blank.
//
// Usage: webkitmark <url> [out.json] [shot.png] [width] [delay_ms_before_shot]
//
// Two phases, because a 60s/turn spin cannot be proved from one sample: the first read happens at
// didFinish, the second 1.6s later, and the two matrices must differ by about 9.6 degrees
// (1.6/60 * 360). The spin is measured on the ::before ring, and the ::after sweep separately,
// because they are two elements and only one of them can be the one that actually moved.
//
// Trap carried from webkitfx.swift: over file:// WKWebView treats the linked stylesheet as
// cross-origin, cssRules throws SecurityError and the walk reports zero rules. Point this at the
// rig server (`python3 tools/serve-threaded.py 8159 .`), never at a file path.

final class Delegate: NSObject, WKNavigationDelegate {
    let expr1: String
    let expr2: String
    let expr3: String
    let outPath: String
    let shotPath: String
    var first = ""
    var done = false

    init(e1: String, e2: String, e3: String, out: String, shot: String) {
        expr1 = e1; expr2 = e2; expr3 = e3; outPath = out; shotPath = shot
    }

    var shotDone = false

    func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
        wv.evaluateJavaScript(expr1) { res, _ in
            self.first = (res as? String) ?? "{\"phase1\":\"none\"}"
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) {
                wv.evaluateJavaScript(self.expr2) { r2, e2 in
                    let second = e2 != nil ? "{\"error\":\"\(e2!.localizedDescription)\"}" : ((r2 as? String) ?? "{}")
                    let merged = "{\"phase1\":\(self.first),\"phase2\":\(second)}"
                    try? merged.write(toFile: self.outPath, atomically: true, encoding: .utf8)
                    print(merged)
                    // The shot has to come after the boot veil is lifted, or every leg photographs
                    // the same "Tap to turn on the light" overlay and looks like a passing render.
                    wv.evaluateJavaScript(self.expr3) { r3, e3 in
                    fputs("LIFT " + ((r3 as? String) ?? "nil") + " err=" + (e3.map { $0.localizedDescription } ?? "-") + "\n", stderr)
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) {
                            self.done = true
                            wv.evaluateJavaScript("scrollY + '|' + Math.round(document.querySelector('.site-header').getBoundingClientRect().top)") { y, _ in
                                fputs("AT-SHOT scrollY=\(y ?? "?")\n", stderr)
                            }
                            if !self.shotPath.isEmpty { self.snap(wv) }
                            CFRunLoopStop(CFRunLoopGetMain())
                        }
                    }
                }
            }
        }
    }


    func snap(_ wv: WKWebView) {
        let cfg = WKSnapshotConfiguration()
        wv.takeSnapshot(with: cfg) { image, err in
            defer { self.shotDone = true }
            guard let image = image,
                  let tiff = image.tiffRepresentation,
                  let rep = NSBitmapImageRep(data: tiff),
                  let png = rep.representation(using: .png, properties: [:]) else { return }
            try? png.write(to: URL(fileURLWithPath: self.shotPath))
        }
    }
}

let rootPath = FileManager.default.currentDirectoryPath
let args = CommandLine.arguments
let target = args.count > 1 ? args[1] : "about:blank"
let out = args.count > 2 ? args[2] : "/tmp/webkitmark.json"
let shot = args.count > 3 ? args[3] : ""
let width = args.count > 4 ? (Int(args[4]) ?? 1440) : 1440
let height = 900

// Shared JS: the island's own geometry, plus everything the halo is made of.
let read = """
(function(){
  var R = {};
  R.ua = navigator.userAgent;
  R.loc = location.href; R.base = document.baseURI; R.secure = isSecureContext;
  R.linkcount = document.querySelectorAll('link[rel=stylesheet]').length;
  R.sheets = [].map.call(document.styleSheets, function(s){ var n; try { n = s.cssRules.length; } catch (e) { n = 'X' + e.name; } return (s.href||'inline') + '=' + n; });
  R.res = performance.getEntriesByType('resource').slice(0,16).map(function(r){ return (r.name.split('?')[0].split('/').pop()||'?').slice(0,22) + '=' + r.responseStatus + '/' + Math.round(r.transferSize); });
  R.scripts = [].map.call(document.scripts, function(x){ return (x.src || 'inline').split('/').pop().slice(0,22); });
  var hdr = document.querySelector('.site-header'), pill = document.querySelector('.nav__island'),
      logo = document.querySelector('.site-header .nav__logo'), mark = document.querySelector('.logo-img');
  R.is_island = document.documentElement.classList.contains('is-island');
  R.js_nav = document.documentElement.classList.contains('js-nav');
  R.var_nav_h = getComputedStyle(document.documentElement).getPropertyValue('--nav-h').trim();
  R.hdr_h = hdr ? Math.round(hdr.getBoundingClientRect().height) : null;
  R.pill_h = pill ? Math.round(pill.getBoundingClientRect().height) : null;
  R.pill_w = pill ? Math.round(pill.getBoundingClientRect().width) : null;
  R.docw = document.documentElement.scrollWidth; R.winw = innerWidth;
  R.scrollY = Math.round(scrollY);
  R.topnav = !!document.querySelector('.topnav');
  if (logo) {
    var lb = logo.getBoundingClientRect(), mb = mark ? mark.getBoundingClientRect() : null;
    var b = getComputedStyle(logo, '::before'), a = getComputedStyle(logo, '::after');
    var cx = lb.left + lb.width/2, cy = lb.top + lb.height/2;
    // the ring box, reconstructed from the resolved offset values WebKit gives back
    R.before = {pos:b.position, w:b.width, h:b.height, anim:b.animationName, dur:b.animationDuration,
                timing:b.animationTimingFunction, iter:b.animationIterationCount, border_style:b.borderTopStyle,
                border_w:b.borderTopWidth, radius:b.borderTopLeftRadius, pe:b.pointerEvents,
                inset_start:b.insetInlineStart || b.left, filter:(b.filter||'').slice(0,160)};
    R.after  = {anim:a.animationName, bg:(a.backgroundImage||'').slice(0,120), mask:(a.webkitMaskImage||a.maskImage||'').slice(0,120),
                filter:(a.filter||'').slice(0,140)};
    R.mark_h = mb ? Math.round(mb.height) : null;
    R.logo_mark_var = getComputedStyle(logo).getPropertyValue('--logo-mark').trim();
    R.ring_var = b.getPropertyValue('--mark-ring').trim();
    R.ring_offcentre = null;
    if (mb) {
      var ringW = parseFloat(b.width), ringL = lb.left + parseFloat(b.insetInlineStart || b.left || 0);
      var ringCx = ringL + ringW/2, markCx = mb.left + mb.width/2;
      // top:50% resolves against the anchor's own box, then margin-top pulls it back by half the ring
      var ringCy = lb.top + lb.height/2 + parseFloat(b.marginTop||0) + ringW/2, markCy = mb.top + mb.height/2;
      R.ring_offcentre = {dx:Math.round((ringCx-markCx)*10)/10, dy:Math.round((ringCy-markCy)*10)/10};
    }
    R.t0 = Math.round(performance.now());
    R.b_transform = b.transform; R.a_transform = a.transform;
  } else R.before = null;
  // feature parse proof: does WebKit keep the rules that make the halo, or drop them as unknown?
  var seen = {conic:0, mask:0, inset_logical:0, has:0, hover_none:0, hover_hover:0}, total = 0;
  var sheets = document.styleSheets;
  for (var s = 0; s < sheets.length; s++) {
    var rules; try { rules = sheets[s].cssRules; } catch (e) { R.cssom_blocked = String(e); continue; }
    var walk = function(list){ for (var i = 0; i < list.length; i++) {
      var r = list[i]; total++;
      var t = r.cssText || '';
      if (t.indexOf('conic-gradient') > -1) seen.conic++;
      if (/mask(-image)?:/.test(t) || /-webkit-mask/.test(t)) seen.mask++;
      if (t.indexOf('inset-inline') > -1) seen.inset_logical++;
      if (t.indexOf(':has(') > -1) seen.has++;
      if (r.type === 4) {
        var ct = r.conditionText || '';
        if (/\\(\\s*hover:\\s*none\\s*\\)/.test(ct)) seen.hover_none++;
        if (/\\(\\s*hover:\\s*hover\\s*\\)/.test(ct)) seen.hover_hover++;
        if (r.cssRules) walk(r.cssRules);
      }
    }};
    if (rules) walk(rules);
  }
  R.total_rules = total; R.parsed = seen;
  R.reduce_motion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A control that carries the SAME @keyframes on a real element. If this advances while the
  // pseudo's transform stays identity, WebKit is simply not exposing animated pseudo style
  // through getComputedStyle — a limit of the instrument, not of the artifact.
  var st = document.createElement('style');
  st.textContent = '#wkctrl{position:fixed;left:8px;top:8px;width:46px;height:46px;border-radius:50%;'
    + 'border:1px dashed #f00;animation:bh-mark-spin 60s linear infinite}';
  var div = document.createElement('div'); div.id = 'wkctrl';
  document.head.appendChild(st); document.body.appendChild(div);
  R.vis = document.visibilityState + '/' + document.hidden;
  R.ctrl1 = getComputedStyle(div).transform;
  R.ctrl_anim = getComputedStyle(div).animationName;
  if (logo && logo.getAnimations) { R.logo_anims = logo.getAnimations().length; }
  return JSON.stringify(R);
})()
"""

// Second phase: did the two rings actually turn, and do the release states work in this engine?
let recheck = """
(function(){
  var R = {};
  R.vis2 = document.visibilityState + '/' + document.hidden;
  var logo = document.querySelector('.site-header .nav__logo');
  if (logo) {
    var b = getComputedStyle(logo, '::before'), a = getComputedStyle(logo, '::after');
    R.t = Math.round(performance.now());
    R.b_transform2 = b.transform; R.a_transform2 = a.transform;
  }
  // The window is never marked .visible by the WindowServer for a windowless CLI process, so the
  // page clock is frozen (document.hidden stays true, currentTime stays 0) and no animated
  // transform can be observed advancing. Instead of blaming the artifact, drive the clock by hand:
  // a WAAPI currentTime write forces WebKit to resolve the SAME @keyframes at a known angle.
  var div = document.getElementById('wkctrl');
  if (div) {
    R.ctrl_anim2 = getComputedStyle(div).animationName;
    try {
      var an = div.getAnimations();
      R.ctrl_running = an.length ? an[0].playState + '@' + Math.round(an[0].currentTime||0) : 'none';
      if (an.length) { an[0].currentTime = 10000; R.ctrl_at10s = getComputedStyle(div).transform; }
    } catch (e) { R.ctrl_err = String(e); }
  }
  if (logo) {
    try {
      var pa = logo.getAnimations({ pseudo: '::before' });
      R.pseudo_anims = pa.length;
      if (pa.length) { pa[0].currentTime = 10000;
        R.pseudo_at10s = getComputedStyle(logo, '::before').transform;
        pa[0].currentTime = 40000;
        R.pseudo_at40s = getComputedStyle(logo, '::before').transform; }
    } catch (e) { R.pseudo_err = String(e).slice(0,90); }
  }
  var rm = document.querySelector('#nav-menu');
  R.rail_opacity_rest = rm ? getComputedStyle(rm).opacity : null;
  var loc = document.querySelector('.locale'), lp = document.querySelector('.locale__panel');
  R.locale_li = loc ? loc.tagName + '.' + String(loc.className) : null;
  R.tail_rest_w = loc ? Math.round(loc.getBoundingClientRect().width) : null;
  if (loc) { loc.classList.add('is-open'); }
  if (lp) { var pb = lp.getBoundingClientRect();
    R.panel_open = {w:Math.round(pb.width), h:Math.round(pb.height), x:Math.round(pb.left), y:Math.round(pb.top),
                    vis:getComputedStyle(lp).visibility, op:getComputedStyle(lp).opacity, pos:getComputedStyle(lp).position};
    R.panel_centred = Math.abs((pb.left + pb.width/2) - innerWidth/2) < 2; }
  if (loc) { loc.classList.remove('is-open'); }
  var loc2 = document.querySelector('.nav__menu>.locale');
  var pill = document.querySelector('.nav__island');
  R.tail_probe = [];
  if (loc2 && pill) {
    R.tail_probe.push('rest=' + Math.round(loc2.getBoundingClientRect().width));
    try { if (pill.hover) { pill.hover(); R.tail_probe.push('hover()=' + Math.round(loc2.getBoundingClientRect().width)); } else R.tail_probe.push('hover()=absent'); }
    catch (e) { R.tail_probe.push('hover()!= ' + String(e).slice(0,40)); }
    var lk = document.querySelector('.nav__menu .nav__link');
    if (lk) { try { lk.focus(); R.tail_probe.push('focus=' + Math.round(loc2.getBoundingClientRect().width) + '/' + document.activeElement.className.slice(0,20)); } catch (e2) {} }
  }
  var acct = document.querySelector('.nav__link--acct');
  R.account_item = acct ? (acct.closest('.nav__menu') ? 'in rail' : acct.closest('.topnav') ? 'in band' : 'elsewhere') : 'absent';
  return JSON.stringify(R);
})()
"""

// Phase 3: get the header on screen. lights.js paints a full-viewport #light-overlay until the
// visitor taps it, so a snapshot taken before this is a picture of the veil, not of the nav.
// `rot` additionally freezes the halo at a fixed angle, which is how the ring's rotation is proved
// in this engine: the page clock is frozen windowless, so the only honest motion evidence left is
// that WebKit paints the ring differently at two different angles.
let rot = args.count > 5 ? (Double(args[5]) ?? 0) : -1
let theme = ProcessInfo.processInfo.environment["BHWK_THEME"] ?? "dark"
let lift = """
(function(){
  // The pinned-story drivers leave the phone document scrolled, which photographs the hero instead
  // of the nav. Put it back at the top before the shot.
  document.documentElement.style.scrollBehavior = 'auto';
  window.scrollTo(0, 0);
  var ov = document.getElementById('light-overlay'); if (ov) ov.remove();
  document.documentElement.classList.remove('lights-off');
  // A windowless WKWebView reports prefers-color-scheme: light, so the fixture would only ever
  // photograph one of the two shipped themes. BHWK_THEME lets both be seen.
  var th = 'THEME';
  if (th !== 'auto') { document.documentElement.setAttribute('data-theme-mode', th);
                       document.documentElement.setAttribute('data-theme', th); }
  var st = document.createElement('style');
  st.textContent = 'html.is-island .site-header .nav__logo:not(.nx-mark)::before,'
    + 'html.is-island .site-header .nav__logo:not(.nx-mark)::after{animation:none!important;'
    + 'transform:rotate(ROTd)!important}';
  if (ROTNUM >= 0) { document.head.appendChild(st); }
  return 'lifted:' + (ov ? 'yes' : 'no') + ':rot=' + (ROTNUM >= 0 ? ROTNUM : 'off')
       + ':y=' + Math.round(scrollY) + ':hdr=' + (document.querySelector('.site-header') ? Math.round(document.querySelector('.site-header').getBoundingClientRect().top) : 'none');
})()
""".replacingOccurrences(of: "ROTd", with: rot < 0 ? "0deg" : "\(rot)deg")
   .replacingOccurrences(of: "ROTNUM", with: "\(rot)")
   .replacingOccurrences(of: "THEME", with: theme)

let cfg = WKWebViewConfiguration()
let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: cfg)

// The page has to be considered VISIBLE or WebKit never ticks its animation timeline. Without a
// window the probe reads document.hidden=true, getAnimations()[0].currentTime stays 0 and every
// animated transform reports identity — which looks exactly like a CSS failure and is not one.
// A near-invisible borderless window is the cheapest way to get a real frame-scheduled page.
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: width, height: height),
                   styleMask: [.borderless], backing: .buffered, defer: false)
win.alphaValue = (ProcessInfo.processInfo.environment["BHWK_OPAQUE"] != nil) ? 1.0 : 0.02
win.isOpaque = false
win.hasShadow = false
win.collectionBehavior = [.ignoresCycle, .stationary, .fullScreenAuxiliary]
win.contentView = wv
win.setFrameTopLeftPoint(NSPoint(x: 40, y: NSScreen.main?.frame.height ?? 900))
win.orderFrontRegardless()
app.activate(ignoringOtherApps: true)

let delegate = Delegate(e1: read, e2: recheck, e3: lift, out: out, shot: shot)
wv.navigationDelegate = delegate

if target.hasPrefix("http") {
    wv.load(URLRequest(url: URL(string: target)!))
} else {
    let f = URL(fileURLWithPath: target)
    // A fixture lives one directory below the repo root and its <base> points at the root, so the
    // root is the directory that has to be readable — otherwise every <script src="js/..."> is
    // refused by WebKit's file:// grant and the js-nav-gated rules never even exist to measure.
    let allow = f.path.hasPrefix(rootPath + "/.bhfx/") ? URL(fileURLWithPath: rootPath, isDirectory: true)
                                                      : f.deletingLastPathComponent()
    wv.loadFileURL(f, allowingReadAccessTo: allow)
}

// Drain AppKit events, not just the run loop: without nextEvent the WindowServer never marks the
// window .visible (occlusionState stays 0x2000), and WKWebView keeps document.hidden=true — which
// freezes the animation timeline, so every animated transform reads identity and looks like a CSS
// failure. This is the harness trap, not the artifact.
func pump(_ seconds: Double) {
    let until = Date().addingTimeInterval(seconds)
    while Date() < until {
        // Short event waits, and .common rather than .default: WKWebView schedules its IPC on a
        // run-loop source that .common covers. A long nextEvent() block starves the snapshot
        // callback, which then never fires and the PNG silently goes missing.
        while let ev = app.nextEvent(matching: .any, until: Date().addingTimeInterval(0.01),
                                     inMode: .common, dequeue: true) { app.sendEvent(ev) }
        // .common is NOT a legal mode for CFRunLoopRunSpecific (it errors out and the loop spins at
        // 100% cpu without ever running a JS callback). Short .default slices do the job.
        RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.03))
    }
}
let deadline = Date().addingTimeInterval(30)
while !delegate.done && Date() < deadline { pump(0.12) }
if !delegate.done { print("{\"error\":\"timeout\"}"); win.close(); exit(2) }
if !shot.isEmpty {
    // takeSnapshot's callback is unreliable in a process the WindowServer never marked visible, so
    // ask again rather than reporting a blank leg. An attempt that lands writes the file.
    for attempt in 1...3 {
        let sd = Date().addingTimeInterval(5)
        while !delegate.shotDone && Date() < sd { pump(0.1) }
        if delegate.shotDone { break }
        fputs("SNAP retry \(attempt)\n", stderr)
        delegate.snap(wv)
    }
}
if !shot.isEmpty, let attrs = try? FileManager.default.attributesOfItem(atPath: shot), let s = attrs[.size] as? Int {
    print("shot=\(shot) bytes=\(s)")
}
win.close()
