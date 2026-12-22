import Cocoa
import WebKit

// WebKit (Safari engine) probe for the spinning seal in Home's hero artwork column.
//
// Why this file exists: the badge is `<textPath>` type on two circular arcs, and textPath is the single
// most engine-divergent thing on the page. Blink placed every glyph upright-inward and reported
// getRotationOfChar within +-72deg; that says nothing about Safari, and every iPhone visitor gets
// Safari's answer. This rig asks three questions of the other engine:
//
//   1. does the linked stylesheet arrive (over http:// WKWebView's HTTPS-First mode rewrites the
//      subresource URL and the page renders unstyled while still reporting a successful navigation —
//      carried trap from tools/islandwk.swift, so file:// is the arm that measures here),
//   2. do both arcs resolve, and is each glyph's rotation the same sign Blink reports? An upside-down
//      lower line still paints, and only a rotation number says otherwise,
//   3. does WebKit actually PAINT the ring at a rotation — i.e. does it honour a CSS `rotate()` on an
//      SVG <g> with `transform-origin:100px 100px`, which is exactly the kind of property one engine
//      ignores.
//
// On (3) the page clock cannot be trusted here, and two earlier readings of this file's own numbers
// proved it: `document.visibilityState` reports "hidden" from a CLI-launched window (an occlusion probe
// showed occlusionState never gains .visible and NSApp never becomes active from a shell), and while
// there WebKit leaves playState "running" with currentTime frozen at 0 and the snapshot identical. That
// is the harness, not the engine. So motion is proved the way the retired nav-halo rig proved it
// (tools/webkitmark.swift, removed 2026-12-22 with the ring — read it from git if you need its reasoning):
// freeze the shipped animation and SEEK it to two angles, then diff the pixels. A seek is a script
// (Web Animations API), so unlike an injected <style> it is not something the site's <meta> CSP can
// swallow — an earlier arm appended `animation:none!important` and the computed animationName came back
// unchanged, which would have made its control silently absent.
//
// Every leg carries its own control and the rig refuses to grade itself:
//   - the control pair is two snapshots at the SAME angle, which is the noise floor;
//   - the badge box is measured for ink, because a blank crop reports "identical" and would otherwise
//     read as a clean FAIL of the animation rather than a failed capture.
//
// Usage: crestwk <file-url> <out.json> <png-prefix> [width] [height] [angle-ms]
// Env:   BHWK_THEME=dark|light|auto   (a windowless web view reports light; the seal ships on the dark hero)

final class KeyWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

let args = CommandLine.arguments
let target = args.count > 1 ? args[1] : "about:blank"
let outJson = args.count > 2 ? args[2] : "/tmp/crestwk.json"
let prefix = args.count > 3 ? args[3] : "/tmp/crestwk"
let W = args.count > 4 ? (Int(args[4]) ?? 1440) : 1440
let H = args.count > 5 ? (Int(args[5]) ?? 900) : 900
/* 15000 ms of the shipped 60s spin is 90deg: the upper line lands where the lower line was, so a
   rotation that only pretends to apply is impossible to mistake for it. */
let SEEK = args.count > 6 ? (Int(args[6]) ?? 15000) : 15000
let theme = ProcessInfo.processInfo.environment["BHWK_THEME"] ?? "dark"

/* Lift the boot veil and centre the artwork column. lights.js paints a full-viewport #light-overlay
   until a visitor taps it, so a snapshot taken before this photographs the veil and looks like a
   rendered page — the exact trap the retired halo rig records in git at :47. */
let LIFT = """
(function(){
  var d=document, out={};
  var ov=d.getElementById('light-overlay'); out.veil = ov ? 'removed' : 'absent';
  if (ov) ov.remove();
  d.documentElement.classList.remove('lights-off');
  var th='THEME';
  if (th!=='auto'){ d.documentElement.setAttribute('data-theme-mode',th);
                    d.documentElement.setAttribute('data-theme',th); }
  out.theme = d.documentElement.getAttribute('data-theme') || '-';
  d.documentElement.style.scrollBehavior='auto';
  var v=d.querySelector('.hero__visual'); if (v) v.scrollIntoView({block:'center'});
  out.vis = d.visibilityState;
  out.rect = (function(){ var c=d.querySelector('.hero__crest'); if(!c) return 'none';
    var b=c.getBoundingClientRect(); return Math.round(b.x)+','+Math.round(b.y)+','+Math.round(b.width); })();
  return JSON.stringify(out);
})()
""".replacingOccurrences(of: "THEME", with: theme)

/* Read the seal's geometry through the SVG text API. getRotationOfChar is per-glyph orientation in the
   text element's own space, so a lower line laid on its head shows as |rot| > 90; x0/x1 also catch a
   line WebKit dropped onto the wrong side of the circle. */
let GEO = """
(function(){
  function r(e){ if(!e) return null; var b=e.getBoundingClientRect();
    return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}; }
  var d=document, out={ua:navigator.userAgent.slice(0,90), vis:d.visibilityState, errs:[]};
  var cre=d.querySelector('.hero__crest'), ring=d.querySelector('.crest__ring');
  out.css = !!(cre && getComputedStyle(cre).position==='absolute');
  out.crest=r(cre); out.svg=r(d.querySelector('.crest')); out.mark=r(d.querySelector('.crest__mark'));
  out.markNat=(function(){var m=d.querySelector('.crest__mark');
    return m?(m.complete&&m.naturalWidth)+' '+m.naturalWidth+'x'+m.naturalHeight:'-';})();
  out.ringAnim=ring?getComputedStyle(ring).animationName:'-';
  out.ringOrigin=ring?getComputedStyle(ring).transformOrigin:'-';
  out.lines=[].map.call(d.querySelectorAll('.crest__ring text'), function(t){
    var tp=t.querySelector('textPath'), rot=[], up=0, len=0, err='';
    try{ len=Math.round(t.getComputedTextLength());
      for(var i=0;i<t.getNumberOfChars();i++){ var a=((Math.round(t.getRotationOfChar(i))+540)%360)-180;
        rot.push(a); if(Math.abs(a)>90) up++; }
    }catch(e){ err=e.message; }
    var p=null,q=null;
    try{ p=t.getStartPositionOfChar(0); q=t.getStartPositionOfChar(t.getNumberOfChars()-1); }
    catch(e){ err+=' pos:'+e.message; }
    return {href:tp?tp.getAttribute('href'):null,
      resolved:tp?!!d.querySelector(tp.getAttribute('href')):false,
      len:len, n:rot.length, upside:up, min:rot.length?Math.min.apply(null,rot):null,
      max:rot.length?Math.max.apply(null,rot):null, err:err,
      x0:p?Math.round(p.x):null, x1:q?Math.round(q.x):null,
      txt:(tp?tp.textContent:t.textContent).trim()};
  });
  out.paths=(function(){ return ['bhArcTop','bhArcBot'].map(function(id){ var p=d.getElementById(id);
    if(!p) return id+':missing'; try{ return id+':'+Math.round(p.getTotalLength()); }
    catch(e){ return id+':err '+e.message; } }); })();
  return JSON.stringify(out);
})()
"""

/* Freeze the shipped spin and park it at `ms`, then report what the engine thinks the transform now is.
   Both the style answer and the pixel answer are recorded: if the computed matrix rotates while the
   pixels do not move, that is a capture failure, and the run has to say so instead of blaming Safari. */
func seekExpr(_ ms: Int) -> String {
    return """
(function(){
  var out={want:\(ms), groups:[]};
  ['.crest__ring','.crest__well'].forEach(function(sel){
    var g=document.querySelector(sel); if(!g){ out.groups.push(sel+':missing'); return; }
    try{
      var a=g.getAnimations?g.getAnimations():[];
      a.forEach(function(x){ x.pause(); x.currentTime=\(ms); });
      var m=new WebKitCSSMatrix(getComputedStyle(g).transform);
      out.groups.push(sel+' '+a.length+'@'+Math.round(a.length?a[0].currentTime:-1)+
        ' tf='+Math.round(Math.atan2(m.b,m.a)*180/Math.PI)+'deg');
    }catch(e){ out.groups.push(sel+' err '+e.message); }
  });
  return JSON.stringify(out);
})()
"""
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let cfg = WKWebViewConfiguration()
let screen = (NSScreen.main ?? NSScreen.screens.first)!.visibleFrame
let WF = CGFloat(W), HF = CGFloat(H)
let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: WF, height: HF), configuration: cfg)
let win = KeyWindow(contentRect: NSRect(x: screen.minX + 16, y: screen.maxY - HF - 16, width: WF, height: HF),
                    styleMask: [.borderless], backing: .buffered, defer: false)
win.isReleasedWhenClosed = false
win.title = "crestwk-probe"
win.contentView = wv

final class Probe: NSObject, WKNavigationDelegate {
    var lift = "{}"
    var geo = "{}"
    var at0 = "{}"
    var at1 = "{}"
    var shots: [(String, NSBitmapImageRep)] = []
    var queue: [() -> Void] = []
    var done = false

    func pump(_ s: TimeInterval) {
        let end = Date().addingTimeInterval(s)
        while Date() < end { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
    }

    /* Each expression is already a complete IIFE. Wrapping it in another function body throws the inner
       return value away — the outer function evaluates it as a statement and hands back undefined, which
       reads as a script error instead of a missing value. */
    func js(_ expr: String, _ then: @escaping (String) -> Void) {
        wv.evaluateJavaScript(expr) { res, err in
            then((res as? String) ?? "{\"error\":\"\((err?.localizedDescription ?? "no string returned"))\"}")
        }
    }

    func step(_ f: @escaping (@escaping () -> Void) -> Void) { queue.append { f(self.next) } }
    func next() {
        if queue.isEmpty { finish(nil); return }
        let f = queue.removeFirst()
        f()
    }

    func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
        pump(1.8)
        win.orderFrontRegardless()
        win.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps: true)
        pump(0.8)
        step { n in self.js(LIFT) { r in self.lift = r; self.pump(1.0); n() } }
        step { n in self.js(GEO) { r in self.geo = r; n() } }
        step { n in self.js(seekExpr(0)) { r in self.at0 = r; self.pump(0.45); n() } }
        step { n in self.snap("angle0") { n() } }
        step { n in self.js(seekExpr(SEEK)) { r in self.at1 = r; self.pump(0.45); n() } }
        step { n in self.snap("angle90") { n() } }
        step { n in self.snap("angle90-again") { n() } }   // same angle, no re-seek: the noise floor
        next()
    }

    func snap(_ name: String, _ then: @escaping () -> Void) {
        let conf = WKSnapshotConfiguration()
        conf.rect = CGRect(x: 0, y: 0, width: WF, height: HF)
        wv.takeSnapshot(with: conf) { image, _ in
            if let image = image, let tiff = image.tiffRepresentation,
               let rep = NSBitmapImageRep(data: tiff) {
                self.shots.append((name, rep))
                try? rep.representation(using: .png, properties: [:])?
                    .write(to: URL(fileURLWithPath: "\(prefix)-\(name).png"))
            }
            then()
        }
    }

    /* Changed pixels inside the badge box, plus how much ink is in the box at all. The crest rect is
       viewport CSS px and the bitmap is device px, so the box is scaled by the snapshot's own ratio
       rather than assumed to be 1 or 2.

       Two counts, not one. The whole box is the easy measure, but the hero has rAF-driven layers (the
       sheen rides the artwork column) that `animation-play-state:paused` does not stop, so two shots of
       a HELD badge still differ by a few percent — an earlier run read 24,507 live against 5,282 control
       and the margin was only 4.6x. The annulus is the specific claim: the two lines of type live between
       0.55 and 0.95 of the badge radius (Blink measured the upper line at r=74-83 and the lower at
       r=65-74 of a 200-unit box), so pixels moving THERE is evidence the words turned, and background
       drift elsewhere cannot fake it. */
    func diff(_ a: NSBitmapImageRep, _ b: NSBitmapImageRep, _ box: (x: Int, y: Int, w: Int, h: Int))
        -> (changed: Int, ring: Int, total: Int, ink: Int) {
        let sx = Double(a.pixelsWide) / Double(W)
        let sy = Double(a.pixelsHigh) / Double(H)
        let x0 = max(0, Int(Double(box.x) * sx) - 2), y0 = max(0, Int(Double(box.y) * sy) - 2)
        let x1 = min(min(a.pixelsWide, b.pixelsWide) - 1, Int(Double(box.x + box.w) * sx) + 2)
        let y1 = min(min(a.pixelsHigh, b.pixelsHigh) - 1, Int(Double(box.y + box.h) * sy) + 2)
        let cx = (Double(x0) + Double(x1)) / 2, cy = (Double(y0) + Double(y1)) / 2
        let rad = Double(box.w) * sx / 2
        let rin = 0.55 * rad, rout = 0.95 * rad
        var changed = 0, ring = 0, total = 0, ink = 0
        var y = y0
        while y <= y1 {
            var x = x0
            while x <= x1 {
                if let pa = a.colorAt(x: x, y: y), let pb = b.colorAt(x: x, y: y) {
                    let d = abs(pa.redComponent - pb.redComponent) + abs(pa.greenComponent - pb.greenComponent)
                        + abs(pa.blueComponent - pb.blueComponent)
                    if d * 255.0 > 30.0 {
                        changed += 1
                        let dx = Double(x) - cx, dy = Double(y) - cy
                        let r = (dx * dx + dy * dy).squareRoot()
                        if r >= rin && r <= rout { ring += 1 }
                    }
                    /* The seal is copper and cyan on near-black, so "brightest channel above 9%" is the
                       difference between a painted badge and an empty crop. */
                    if max(pa.redComponent, pa.greenComponent, pa.blueComponent) > 0.09 { ink += 1 }
                    total += 1
                }
                x += 1
            }
            y += 1
        }
        return (changed, ring, total, ink)
    }

    func field(_ json: String, _ key: String) -> String {
        guard let d = json.data(using: .utf8),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return "-" }
        if let s = o[key] as? String { return s }
        /* A JSON `true` bridges to NSNumber, so the Bool test has to come first: asking for NSNumber
           succeeds on it and `stringValue` answers "1", which made an earlier run report that the
           stylesheet never arrived on a page that had demonstrably applied it. */
        if let b = o[key] as? Bool { return b ? "true" : "false" }
        if let n = o[key] as? NSNumber { return n.stringValue }
        return "-"
    }

    func crestBox() -> (x: Int, y: Int, w: Int, h: Int)? {
        guard let d = geo.data(using: .utf8),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let c = o["crest"] as? [String: Any] else { return nil }
        guard let xx = (c["x"] as? NSNumber)?.intValue, let yy = (c["y"] as? NSNumber)?.intValue,
              let ww = (c["w"] as? NSNumber)?.intValue, let hh = (c["h"] as? NSNumber)?.intValue,
              ww > 40 else { return nil }
        return (xx, yy, ww, hh)
    }

    /* The rig grades itself, and "inconclusive" is a legitimate answer. A zero from an unpainted crop or
       from a seek that never applied is an instrument that did not run, not a clean bill. */
    func verdict(live: Int, liveRing: Int, ctrl: Int, ctrlRing: Int, total: Int, ink: Int) -> String {
        if shots.count != 3 { return "NO CAPTURE: \(shots.count) of 3 snapshots came back" }
        if field(geo, "css") != "true" { return "FAIL: the stylesheet never arrived, so nothing here is the shipped page" }
        if ink < 400 {
            return "INCONCLUSIVE: only \(ink) of \(total) px in the badge box carry ink — the capture is blank, " +
                   "so both diffs measure an empty rectangle and neither says anything about Safari"
        }
        let applied = at1.contains("@\(SEEK)")
        if !applied {
            return "INCONCLUSIVE: the seek to \(SEEK)ms did not take (readback \(at1.prefix(90))), so there is no " +
                   "second angle to compare against"
        }
        if liveRing < 200 {
            return "FAIL: WebKit parked the spin at \(SEEK)ms and the type annulus kept \(liveRing) of its own " +
                   "pixels (whole box moved \(live), noise floor \(ctrl)) — the ring's rotation is not reaching " +
                   "the screen, so Safari would show a still badge"
        }
        if ctrlRing > liveRing / 4 {
            return "INCONCLUSIVE: the same-angle pair moved \(ctrlRing) annulus px against \(liveRing) across a " +
                   "real \(SEEK)ms step — that is capture noise, not rotation"
        }
        return "PASS: WebKit paints the seal turning — \(liveRing) px of the type annulus moved between 0ms and " +
               "\(SEEK)ms of the shipped 60s spin (\(live) px across the whole box) against \(ctrlRing) annulus px " +
               "for the same angle twice (\(ctrl) px whole box), out of \(total) px with \(ink) px of ink"
    }

    func finish(_ why: String?) {
        var j = "{\"lift\":\(lift),\"geo\":\(geo),\"seek0\":\(at0),\"seek1\":\(at1),\"theme\":\"\(theme)\""
        if let why = why { j += ",\"error\":\"\(why)\"" }
        var crop = "\"none\"", live = -1, liveRing = -1, ctrl = -1, ctrlRing = -1, total = -1, ink = -1
        if shots.count == 3, let box = crestBox() {
            let a = diff(shots[0].1, shots[1].1, box)
            let c = diff(shots[1].1, shots[2].1, box)
            live = a.changed; liveRing = a.ring; ctrl = c.changed; ctrlRing = c.ring
            total = a.total; ink = a.ink
            crop = "\"\(prefix)-angle90.png\""
            /* CGImage cropping is already top-left pixel space, so the CSS-px box needs only the
               snapshot's own pixel ratio — no axis flip to get wrong. */
            let sc = Double(shots[1].1.pixelsWide) / Double(W)
            let rect = CGRect(x: (Double(box.x) - 24) * sc, y: (Double(box.y) - 24) * sc,
                              width: (Double(box.w) + 48) * sc, height: (Double(box.h) + 48) * sc)
            if let cg = shots[1].1.cgImage?.cropping(to: rect) {
                try? NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])?
                    .write(to: URL(fileURLWithPath: "\(prefix)-angle90.png"))
            } else { crop = "\"missed\"" }
        }
        j += ",\"live_px\":\(live),\"live_ring_px\":\(liveRing),\"ctrl_px\":\(ctrl),\"ctrl_ring_px\":\(ctrlRing)"
        j += ",\"box_px\":\(total),\"ink_px\":\(ink)"
        j += ",\"verdict\":\"\(verdict(live: live, liveRing: liveRing, ctrl: ctrl, ctrlRing: ctrlRing, total: total, ink: ink))\""
        j += ",\"crop\":\(crop),\"shots\":\(shots.count)}"
        try? j.write(toFile: outJson, atomically: true, encoding: .utf8)
        print(j)
        done = true
        CFRunLoopStop(CFRunLoopGetMain())
    }
}

let probe = Probe()
wv.navigationDelegate = probe
wv.load(URLRequest(url: URL(fileURLWithPath: target.hasPrefix("file://")
    ? String(target.dropFirst(7).removingPercentEncoding ?? target) : target)))

let deadline = Date().addingTimeInterval(60)
while !probe.done && Date() < deadline {
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.1))
}
if !probe.done {
    let msg = "{\"error\":\"timed out waiting for the page\"}"
    try? msg.write(toFile: outJson, atomically: true, encoding: .utf8)
    print(msg)
    exit(1)
}
