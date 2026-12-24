import Cocoa
import WebKit

/*
 * Safari-engine proof of the ARRIVE fix, against a live URL.
 *
 * tools/islandwk.swift states that "hover cannot be driven from a plain WKWebView", which is true of
 * evaluateJavaScript: no DOM call sets :hover. But the release this fix rests on IS the header's
 * :hover — the standing clip reads
 * `.site-header:not(:hover):not(.is-mega-open) .nav__island:not(:hover):not(:focus-within)` — so a
 * probe that cannot deliver a pointer cannot answer the owner's question. AppKit can: a
 * mouseMoved NSEvent pushed through NSWindow.sendEvent reaches WKContentView, which hit-tests it and
 * moves the engine's hover node. No cursor is moved, so the owner's screen is untouched.
 *
 * The claim rests on three calibrations, armed in this order, and none of them is assumed:
 *   OUT      pointer below the header, folded band -> rail must hold the 110px reserve
 *   ARRIVE   pointer at the folded pill's own centre (where a visitor aims) -> rail must open
 *   LEAVE    pointer back below the header -> the reserve must come back
 *   ONPILL   pointer inside the pill's RELOCATED box -> rail must open (positive control)
 *
 * ONPILL is what makes the run interpretable. If the pill's own box cannot open the rail, synthetic
 * mouseMoved is not reaching WebKit's hover node and every other reading belongs to this harness and
 * not to Safari — the rig refuses at rc 3 instead of reporting the defect fixed. An instrument that
 * cannot produce a positive cannot certify a negative either. The same rule the Blink rig uses
 * (tools/islandhover674.mjs), where the pill's own hover is calibrated first for exactly this reason.
 *
 * hdrHover is corroborating evidence, not the gate: WebKit is allowed to answer matches(':hover')
 * with false even while :hover is applying in CSS, so it is reported as true/false/null and only
 * demanded when the engine says it can answer.
 *
 * Settle, not sleep: the band's max-height and the rail's max-width are both .6s transitions, and the
 * pill travels 44px under the cursor when the band splits out, so a single read can land mid-flight.
 * Poll until three consecutive reads agree, then re-aim 1px away and settle again.
 *
 *   xcrun swiftc -O tools/islandarrive676.swift -o /tmp/islandarrive676
 *   /tmp/islandarrive676 https://www.brownhub283.com/services.html /tmp/islandarrive676.json 1440 900
 *   add --onscreen if the offscreen window turns out to swallow the hover hit-test
 */

final class KeyWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

let args = CommandLine.arguments
let target = args.count > 1 ? args[1] : "about:blank"
let outPath = args.count > 2 ? args[2] : "/tmp/islandarrive676.json"
let W = args.count > 3 ? (Int(args[3]) ?? 1440) : 1440
let H = args.count > 4 ? (Int(args[4]) ?? 900) : 900
/* the pointer must land inside the view for WebKit to hit-test it, so the window has to be real;
   offscreen keeps it out of the owner's way, and the ONPILL control tells us if that also kills hover */
let cg = args.contains("--cgevent")
let onScreen = args.contains("--onscreen") || cg
/* read WebKit's own CSSOM instead of running the arms */
let diag = args.contains("--diag")
var done = false

let consent = """
try{localStorage.setItem('brownhub-consent',JSON.stringify({necessary:true,analytics:false,
 advertising:false,decided:true,at:new Date().toISOString()}))}catch(e){}
"""
let cfg = WKWebViewConfiguration()
cfg.userContentController.addUserScript(WKUserScript(source: consent, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: W, height: H), configuration: cfg)

let app = NSApplication.shared
/* An unbundled CLI process can never become the active application, so its windows never hold key
   status, WebKit never ticks its rendering loop, and both hover recomputation and CSS transitions freeze.
   Packaged as a real .app the same call gives a live app. */
app.setActivationPolicy(Bundle.main.bundlePath.hasSuffix(".app") ? .regular : .accessory)
let origin = onScreen ? NSPoint(x: 40, y: 40) : NSPoint(x: -8000, y: -8000)
let win = KeyWindow(contentRect: NSRect(x: origin.x, y: origin.y, width: CGFloat(W), height: CGFloat(H)),
                    styleMask: [.titled], backing: .buffered, defer: false)
win.isReleasedWhenClosed = false
win.title = "islandarrive676"
savedCursor = CGEvent(source: nil)?.location ?? .zero
if cg { win.setFrame(NSRect(x: 60, y: (NSScreen.screens.first?.frame.height ?? 900) - CGFloat(H) - 60,
                            width: CGFloat(W), height: CGFloat(H)), display: false) }
win.acceptsMouseMovedEvents = true
win.contentView = wv

/* A posted mouse move is routed by the window server to the frontmost window under the cursor, so a
   normal-level probe window sitting behind anything else never receives it: the cursor reached the pill's
   screen point (measured: 940,133 -> 939,846, matching the mapping) while html:hover stayed false. Float
   the window above the desktop and take it out of the spaces dance, then order it front regardless of
   which app is active. */
if cg {
    win.level = .floating
    win.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    win.orderFrontRegardless()
    NSApp.activate(ignoringOtherApps: true)
}

/* One read per call. Everything is reported as what COMPUTES plus what matches(), so a dropped
   nested @media (hover:hover) shows up as a rail that never clipped rather than as a missing rule. */
let READ = """
(function(){
  function hov(el){try{return el.matches(':hover')}
catch(e){return null}}
  var h=document.querySelector('.site-header'), isl=document.querySelector('.nav__island'),
      menu=document.querySelector('.nav__menu');
  if(!h||!isl||!menu) return JSON.stringify({err:'no .site-header/.nav__island/.nav__menu on '+location.pathname});
  var ms=getComputedStyle(menu), ib=isl.getBoundingClientRect(), hb=h.getBoundingClientRect();
  var links=[].slice.call(document.querySelectorAll('.nav__menu > li > a.nav__link'));
  function hit(a){var b=a.getBoundingClientRect(); if(b.width<2||b.height<2) return false;
    var e=document.elementFromPoint(Math.round(b.left+b.width/2),Math.round(b.top+b.height/2));
    return !!(e&&(e===a||a.contains(e)||(e.closest&&e.closest('a')===a)));}
  var invisible=links.filter(function(a){return hit(a)&&ms.opacity==='0'})
    .map(function(a){return (a.textContent||'').trim().slice(0,10)});
  return JSON.stringify({
    merged:h.classList.contains('is-tail-merged'), hdrHover:hov(h), islHover:hov(isl),
    pillY:Math.round(ib.y), pillH:Math.round(ib.height), pillX:Math.round(ib.x), pillW:Math.round(ib.width),
    hdrH:Math.round(hb.height), maxW:ms.maxWidth, opa:ms.opacity, pe:ms.pointerEvents,
    click:links.filter(hit).map(function(a){return (a.textContent||'').trim().replace(/\\s+/g,' ').slice(0,10)}),
    leaks:invisible, scrollY:Math.round(scrollY),
    navh:getComputedStyle(document.documentElement).getPropertyValue('--nav-h').trim(),
    lights:document.documentElement.classList.contains('lights-off'), lightsAttr:document.documentElement.getAttribute('data-lights')||'-',
    hovermq:matchMedia('(hover:hover)').matches, fine:matchMedia('(pointer:fine)').matches,
    sheetHref:(document.styleSheets[0]&&document.styleSheets[0].href)||'none', hasFocus:document.hasFocus()});
})()
"""

func read(_ then: @escaping (String) -> Void) {
    wv.evaluateJavaScript(READ) { r, e in
        if let e = e { then("{\"js_error\":\"\(e.localizedDescription)\"}"); return }
        then((r as? String) ?? "{\"not_a_string\":\"\(String(describing: r))\"}")
    }
}

/* DOM viewport coords are top-left origin; AppKit window base coords are bottom-left, and with a
   .titled window the content view occupies y 0..H of the frame, so H - y is the whole conversion. */
/* WebKit drives :hover from the window server's own mouse routing, not from events injected with
   sendEvent: a synthetic NSEvent leaves every :hover false in this engine (measured: ONPILL, the
   harness's own positive control, stayed 0px/none with window key=false). --cgevent posts genuine mouse
   moves at the hardware tap, which is what a visitor's hand does; it takes the real cursor for the length
   of the run and warps it back at exit. */
func screenPoint(x: Int, y: Int) -> CGPoint {
    let inWin = wv.convert(NSRect(x: CGFloat(x), y: CGFloat(H - y), width: 1, height: 1), to: nil)
    let global = win.convertToScreen(inWin)
    let mainH = NSScreen.screens.first?.frame.height ?? 0
    return CGPoint(x: global.origin.x, y: mainH - global.origin.y)
}
var savedCursor = CGPoint.zero
atexit { if cg { CGWarpMouseCursorPosition(savedCursor) } }
func move(x: Int, y: Int) {
    if cg {
        let p = screenPoint(x: x, y: y)
        if let ev = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left) {
            ev.post(tap: .cghidEventTap)
        }
        return
    }
    /* the SDK spelling carries eventNumber/clickCount, not granularity/rotation */
    guard let ev = NSEvent.mouseEvent(with: .mouseMoved,
                           location: NSPoint(x: Double(x), y: Double(H - y)),
                           modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                           windowNumber: win.windowNumber, context: nil,
                           eventNumber: 0, clickCount: 0, pressure: 0) else { return }
    win.sendEvent(ev)
}

func dict(_ j: String) -> [String: Any]? {
    guard let d = j.data(using: .utf8),
          let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return nil }
    return o
}
func num(_ o: [String: Any]?, _ k: String) -> Int? { return (o?[k] as? NSNumber)?.intValue }
func str(_ o: [String: Any]?, _ k: String) -> String { return (o?[k] as? String) ?? "?" }
/* Engine-neutral gates. Blink rests the folded rail on the template's 110px reserve while WebKit rests it
   at 0px; both are CLOSED, and demanding one number would refuse the other engine for a reason that has
   nothing to do with the arrival fix. "Open" is the rail actually being usable: pointer-events back and the
   full measure (830px authored) rather than the clip. */
func wide(_ o: [String: Any]?) -> Int { Int(str(o, "maxW").replacingOccurrences(of: "px", with: "")) ?? -1 }
func openRail(_ o: [String: Any]?) -> Bool { return str(o, "pe") == "auto" && wide(o) >= 600 }
func foldedClip(_ o: [String: Any]?) -> Bool { return str(o, "pe") == "none" && wide(o) >= 0 && wide(o) < 600 }

struct Arm { let name: String; let x: Int; let y: Int; let expect: String }
var results: [[String: Any]] = []
var refused = ""
var cgDiag = "not-run"

func key(_ j: String) -> String {
    /* cheap stability key: the fields the two .6s transitions move together */
    let parts = j.components(separatedBy: "\"").filter { p in
        ["merged:", "pillY:", "maxW:", "opa:", "pe:", "hdrHover:", "click:"].contains(where: { p.hasPrefix($0) })
    }.joined(separator: "|")
    if let r = j.range(of: "\"click\":\\[[^]]*\\]", options: .regularExpression) { return parts + "#" + String(j[r]) }
    return parts
}

func settle(_ x: Int, _ y: Int, _ capMs: Int, _ then: @escaping (String) -> Void) {
    var last = "", same = 0, waited = 0, cur = "{}"
    func tick2() {
        var l2 = "", s2 = 0, w2 = 0
        func step2() {
            read { j2 in
                if key(j2) == l2 { s2 += 1 } else { s2 = 0; l2 = key(j2) }
                cur = j2
                if s2 >= 2 || w2 >= 3000 { then(cur); return }
                w2 += 250; DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { step2() }
            }
        }
        step2()
    }
    func tick() {
        read { j in
            cur = j
            if key(j) == last { same += 1 } else { same = 0; last = key(j) }
            if same >= 2 || waited >= capMs {
                /* re-aim 1px: WebKit, like Chrome, keeps the hover node until the next event, and the
                   pill has moved under the cursor by now — one more event forces the recomputation. */
                move(x: x + 1, y: y)
                tick2(); return
            }
            waited += 250
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { tick() }
        }
    }
    move(x: x, y: y)
    tick()
}

final class Delegate: NSObject, WKNavigationDelegate {
    func webView(_ wv: WKWebView, didFail nav: WKNavigation!, withError err: Error) {
        refused = "navigation failed: \(err.localizedDescription)"
        CFRunLoopStop(CFRunLoopGetMain())
    }
    func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
            win.makeKeyAndOrderFront(nil)
            win.makeFirstResponder(wv)
            NSApp.activate(ignoringOtherApps: true)
            for _ in 0..<20 {
                RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05))
                if win.isKeyWindow { break }
            }
            /* fold the band first: scroll past js/nav.js's 160px gate, exactly as the Blink rig does,
               so the pill being aimed at is the folded pill the owner sees mid-page. */
            liftLights { foldThenProceed() }
        }
    }
}

func record(_ arm: Arm, _ j: String) -> [String: Any]? {
    guard let o = dict(j) else {
        results.append(["arm": arm.name, "raw": String(j.prefix(400))])
        FileHandle.standardError.write("  [\(arm.name)] UNPARSED \(String(j.prefix(240)))\n".data(using: .utf8)!)
        return nil
    }
    var r = o
    r["arm"] = arm.name
    r["pointer"] = "\(arm.x),\(arm.y)"
    r["expect"] = arm.expect
    results.append(r)
    FileHandle.standardError.write("  [\(arm.name)] pointer \(arm.x),\(arm.y)  \(j)\n".data(using: .utf8)!)
    return r
}

/*
 * --diag: WebKit's own account of the sheet. Blink reads the folded rail at 110px and WebKit read
 * 0px with `is-tail-merged` present, so the question is not which rule SHOULD win but which ones
 * this engine thinks exist and match. Every rule that sets max-width on something reaching
 * .nav__menu is printed with its @media ancestry and the live result of menu.matches(selectorText),
 * plus the html/header class lists and the media queries the island layer is gated on.
 * A dead (scheme-rewritten) or protected sheet throws on cssRules, so sheet state is printed too:
 * without it "no rules found" would read like "the rules are absent".
 */
let DIAG = """
(function(){
  var h=document.querySelector('.site-header'), isl=document.querySelector('.nav__island'),
      menu=document.querySelector('.nav__menu'), top=document.querySelector('.topnav');
  if(!h||!isl||!menu) return JSON.stringify({err:'no island markup'});
  var out={htmlcls:document.documentElement.className, hdrcls:h.className,
    mqs:{w1200:matchMedia('(min-width: 1200px)').matches, hover:matchMedia('(hover: hover)').matches,
         reduce:matchMedia('(prefers-reduced-motion: reduce)').matches},
    sheets:[], rules:[], walked:0, walkerr:'-', kinds:{}, styleRules:0, emptyGroups:0, tooDeep:0,
    condSamples:[], selSample:[], navMenuSeen:0, order:0, menuRules:[],
    pos:{hdr:getComputedStyle(h).position, isl:getComputedStyle(isl).position},
    menuMaxW:getComputedStyle(menu).maxWidth, menuPE:getComputedStyle(menu).pointerEvents,
    menuMW:Math.round(menu.getBoundingClientRect().width),
    topMaxH:top?getComputedStyle(top).maxHeight:'-', hdrH:Math.round(h.getBoundingClientRect().height),
    pillY:Math.round(isl.getBoundingClientRect().y), scrollY:Math.round(scrollY),
    wf:isl.matches(':focus-within'), hf:h.matches(':hover'), ifv:isl.matches(':hover')};
  /* arbitrary @media nesting: the clip and the reserve both live inside
     @media (min-width:1200px){ @media (hover:hover){  26 } }, which a two-level walk never reaches. */
  function cond(r){ if(r.conditionText) return r.conditionText;
    try{ if(r.media && r.media.mediaText) return r.media.mediaText; }catch(e){} return null; }
  function walk(list, chain, depth){
    if(depth>8) { out.tooDeep++; return; }
    for(var k=0;k<list.length;k++){
      var r=list[k];
      out.kinds[(r.constructor&&r.constructor.name)||typeof r]=(out.kinds[(r.constructor&&r.constructor.name)||typeof r]||0)+1;
      if(r.cssRules && r.cssRules.length){
        var c=cond(r);
        if(c){ out.condSamples.push(c); walk(r.cssRules, chain.concat([c]), depth+1); }
        else walk(r.cssRules, chain, depth+1);
        continue;
      }
      if(r.cssRules && !r.cssRules.length && !r.style){ out.emptyGroups++; continue; }
      if(!r.style || !r.selectorText) continue;
      out.styleRules++; out.order++;
      /* every rule that genuinely applies to the rail and declares a width, regardless of how its selector
         is spelled: the substring filter was what hid the rule holding max-width at folded rest. */
      var mwd = r.style.maxWidth || "";
      if(mwd){ var hits=false; try{ hits = menu.matches(r.selectorText); }catch(e){ hits = false; }
        if(hits){ var ap=true; for(var cc=0;cc<chain.length;cc++) if(!matchMedia(chain[cc]).matches) ap=false;
          out.menuRules.push({order:out.order, sel:r.selectorText.slice(0,150), mw:mwd, applies:ap,
                              chain:chain.map(function(x){return x.slice(0,40)})}); } }
      if(out.selSample.length<6) out.selSample.push(r.selectorText.slice(0,60));
      if(r.selectorText.indexOf('nav__menu')>=0) out.navMenuSeen++;
      var onMenu = r.selectorText.indexOf('nav__menu')>=0;
      var onTop  = !onMenu && top && r.selectorText.indexOf('topnav')>=0;
      if(!onMenu && !onTop) continue;
      var el = onMenu ? menu : top, ok=false, mm=true;
      for(var c=0;c<chain.length;c++) if(!matchMedia(chain[c]).matches) mm=false;
      out.walked++;\n      try{ ok = el.matches(r.selectorText); }catch(e){ ok = 'SEL-THROWS:'+String(e).slice(0,40); }
      out.rules.push({chain:chain, mm:mm, sel:r.selectorText,
        v:onMenu?(r.style.maxWidth||'-'):(r.style.maxHeight||'-'), m:ok});
    }
  }
  /* A frozen max-width next to a pointer-events that DID snap is the shape of a stalled transition,
     not a cascade verdict: an unfocused WKWebView may never tick its animation clock, so the animated
     value stays where it was interpolated while non-transitioned properties update normally. Kill the
     transition inline (style-src-attr 'unsafe-inline' is allowed here, a runtime <style> is not) and read
     again: 110px means WebKit resolves the cascade like Blink and only this harness cannot animate;
     0px means the engine genuinely prefers the weaker rule, which is a Safari product finding. */
  var mt = getComputedStyle(menu);
  out.transition = mt.transitionProperty + " | " + mt.transitionDuration;
  out.maxW_before = mt.maxWidth;
  menu.style.transition = "none";
  out.maxW_noTransition = getComputedStyle(menu).maxWidth;
  out.pe_noTransition = getComputedStyle(menu).pointerEvents;
  menu.style.transition = "";
  /* same question with the mega escape on, where the only remaining declaration is 830px */
  h.classList.add("is-mega-open");
  menu.style.transition = "none";
  out.maxW_mega_noTransition = getComputedStyle(menu).maxWidth;
  out.pe_mega_noTransition = getComputedStyle(menu).pointerEvents;
  menu.style.transition = "";
  h.classList.remove("is-mega-open");
  out.maxW_after = getComputedStyle(menu).maxWidth;
  out.totalSheets=document.styleSheets.length;
  for(var i=0;i<document.styleSheets.length;i++){
    var ss=document.styleSheets[i], info={href:(ss.href||'inline').slice(-46), ok:false, n:0};
    try{ var rl=ss.cssRules; info.ok=true; info.n=rl.length; walk(rl, [], 0); }
    catch(e){ info.err=String(e).slice(0,70); }
    out.sheets.push(info);
  }
  return JSON.stringify(out);
})()
"""

func runDiag() {
    wv.evaluateJavaScript(DIAG) { r, e in
        let s = (r as? String) ?? "{\"js_error\":\"\(e?.localizedDescription ?? "?")\"}"
        print(s)
        try? s.write(toFile: outPath, atomically: true, encoding: .utf8)
        done = true
        /* leave before the arm verdict block: it keys on readings this mode never takes, and it would overwrite the diag file */
        exit(0)
    }
}

/* js/lights.js boots a human browser behind the arrival veil (html.lights-off), which puts
   overflow:hidden on the root — that is what broke the sticky header and left the rail clipped, and
   headless Blink never sees it because isMachine() returns early on navigator.webdriver. A real
   WKWebView is not a machine by that test, so the veil has to be lifted the way a visitor lifts it:
   the light button. If it cannot be lifted the rig refuses rather than measuring a closed room. */
func liftLights(_ then: @escaping () -> Void) {
    wv.evaluateJavaScript("document.documentElement.classList.contains('lights-off')") { v, _ in
        guard (v as? Bool) == true else { then(); return }
        FileHandle.standardError.write("  the arrival veil is down (html.lights-off) — clicking #light-button as a visitor would\n".data(using: .utf8)!)
        wv.evaluateJavaScript("var b=document.getElementById('light-button');if(b){b.click();'clicked'}else{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));'escaped'}") { how, _ in
            var waited = 0
            func tick() {
                wv.evaluateJavaScript("document.documentElement.classList.contains('lights-off')") { v2, _ in
                    if (v2 as? Bool) != true {
                        FileHandle.standardError.write("  veil lifted via \(how ?? "?") after \(waited)ms\n".data(using: .utf8)!)
                        then(); return
                    }
                    if waited >= 12000 {
                        refused = "the arrival veil never lifted (clicked \(how ?? "nothing"), still lights-off after 12s) — measuring behind it would report the closed room, not the island"
                        CFRunLoopStop(CFRunLoopGetMain()); return
                    }
                    waited += 300
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { tick() }
                }
            }
            tick()
        }
    }
}

/* The veil lift can swallow the programmatic scroll, and every arm below is about the FOLDED band,
   so the scroll is polled until it actually holds instead of being assumed after a fixed wait. */
func foldThenProceed() {
    wv.evaluateJavaScript("window.scrollTo(0,600); ok") { _, _ in
        var waited = 0
        func tick() {
            wv.evaluateJavaScript("Math.round(scrollY)") { v, _ in
                let y = (v as? NSNumber)?.intValue ?? -1
                if y >= 200 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) { if diag { runDiag() } else { runArms() } }
                    return
                }
                if waited >= 8000 {
                    if diag { runDiag(); return }
                    refused = "the page would not stay scrolled (scrollY \(y) after 8s of trying) — the band never folds, so no arm can be read"
                    CFRunLoopStop(CFRunLoopGetMain()); return
                }
                waited += 400
                wv.evaluateJavaScript("window.scrollTo(0,600); again") { _, _ in
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { tick() }
                }
            }
        }
        tick()
    }
}

func runArms() {
    /* The folded pill's centre is where a visitor aims. It is measured, never assumed, because the
       whole defect is that the pill is NOT where the pointer lands after the band splits out. */
    settle(W / 2, H - 100, 7000) { first in
        let out = dict(first)
        _ = record(Arm(name: "OUT", x: W / 2, y: H - 100, expect: "folded: rail at the 110px reserve, pointer outside the header"), first)
        if out?["err"] != nil { refused = "probe error: \(out?["err"] ?? "?")"; CFRunLoopStop(CFRunLoopGetMain()); return }
        if out?["js_error"] != nil { refused = "probe js_error: \(out?["js_error"] ?? "?")"; CFRunLoopStop(CFRunLoopGetMain()); return }
        if (out?["lights"] as? Bool) == true { refused = "the veil is still down at the OUT read (html.lights-off) — nothing below is the island"; CFRunLoopStop(CFRunLoopGetMain()); return }
        if (num(out, "scrollY") ?? 0) < 200 {
            refused = "the page did not scroll (scrollY \(num(out, "scrollY") ?? -1)), so the band never folded and no arm below can be read"
            CFRunLoopStop(CFRunLoopGetMain()); return
        }
        if !(out?["merged"] as? Bool ?? false) {
            refused = "the band did not merge at scrollY \(num(out, "scrollY") ?? -1) — js/nav.js never folded it, so this is not the folded rest state"
            CFRunLoopStop(CFRunLoopGetMain()); return
        }
        if !foldedClip(out) {
            refused = "OUT did not find the folded clip (max-width \(str(out, "maxW")), pointer-events \(str(out, "pe"))) — the rail is not closed at rest, so there is nothing for the arrival to open and the arms below cannot be read"
            CFRunLoopStop(CFRunLoopGetMain()); return
        }
        if (out?["hovermq"] as? Bool) != true || (out?["fine"] as? Bool) != true {
            refused = "this WebKit view reports hover:hover=\(out?["hovermq"] ?? "?") pointer:fine=\(out?["fine"] ?? "?") — the island fold is gated on both, so the CSS being measured is not the desktop CSS"
            CFRunLoopStop(CFRunLoopGetMain()); return
        }
        let aimY = (num(out, "pillY") ?? 17) + (num(out, "pillH") ?? 52) / 2
        /* Two ways the pointer rail can fail that look identical from the CSS: the system refuses the posted
           event (the cursor never moves), or my screen mapping lands outside the view. cur0/cur1 say which —
           if they differ and hitAt aims at the pill, the event reached the page and WebKit chose the hover
           node; if they are equal the OS never honoured the post and nothing below is Safari's behaviour. */
        let cur0 = CGEvent(source: nil)?.location ?? CGPoint(x: -1, y: -1)
        move(x: W / 2, y: aimY)
        pump(500)
        let cur1 = CGEvent(source: nil)?.location ?? CGPoint(x: -1, y: -1)
        let mapped = screenPoint(x: W / 2, y: aimY)
        wv.evaluateJavaScript("(function(){var e=document.elementFromPoint(\(W / 2),\(aimY));var p=document.elementFromPoint(\(W / 2),\(H - 100));function nm(x){return x?x.tagName.toLowerCase()+'.'+String(x.className||'').split(' ')[0]:'none'}return JSON.stringify({underAim:nm(e),underOut:nm(p),deHover:document.documentElement.matches(':hover'),iw:innerWidth,ih:innerHeight})})()") { v, _ in
            let act = NSApp.isActive
            let ky = win.isKeyWindow
            let hit = (v as? String) ?? "?"
            cgDiag = "cursor \(Int(cur0.x)),\(Int(cur0.y)) -> \(Int(cur1.x)),\(Int(cur1.y))  mapped \(Int(mapped.x)),\(Int(mapped.y))  active=\(act) key=\(ky)  js=\(hit)"
        }
        settle(W / 2, aimY, 8000) { arrive in
            let ar = record(Arm(name: "ARRIVE", x: W / 2, y: aimY, expect: "rail OPEN with all six tabs hit-testable"), arrive)
            settle(W / 2, H - 100, 7000) { away in
                let le = record(Arm(name: "LEAVE", x: W / 2, y: H - 100, expect: "the rail closes again — proves the events move the hover node both ways"), away)
                /* positive control last: it decides whether a failed ARRIVE is Safari's behaviour or
                   this harness failing to deliver a pointer. */
                let pill = (num(ar, "pillY") ?? 0) + (num(ar, "pillH") ?? 0) / 2
                settle(W / 2, pill, 7000) { onpill in
                    _ = record(Arm(name: "ONPILL", x: W / 2, y: pill, expect: "rail open — the instrument's own positive control"), onpill)
                    if !foldedClip(le) {
                        refused = "after leaving, the rail stayed \(str(le, "maxW")) / pointer-events \(str(le, "pe")) — the rig cannot drive hover OFF, so its ARRIVE reading is not Safari's behaviour"
                    }
                    CFRunLoopStop(CFRunLoopGetMain())
                }
            }
        }
    }
}

let delegate = Delegate()
wv.navigationDelegate = delegate
win.orderFront(nil)
if target.hasPrefix("http") { wv.load(URLRequest(url: URL(string: target)!)) }
else { let f = URL(fileURLWithPath: target); wv.loadFileURL(f, allowingReadAccessTo: f.deletingLastPathComponent()) }

let deadline = Date().addingTimeInterval(240)
while Date() < deadline {
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.1))
    if !refused.isEmpty || done || results.count >= 4 { break }
}

var byArm: [String: [String: Any]] = [:]
for r in results { if let a = r["arm"] as? String { byArm[a] = r } }
let arrive = byArm["ARRIVE"], onpill = byArm["ONPILL"], leave = byArm["LEAVE"]

/* the instrument must be able to open the rail at all, or nothing it reports means anything */
/* Pump helper: the tail runs after the main wait loop broke, and the class probe still needs its
   WebKit completions to land. */
func pump(_ ms: Int) {
    let end = Date().addingTimeInterval(Double(ms) / 1000.0)
    while Date() < end { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
}
var lastRead = "{}"
func readSync() -> [String: Any]? {
    var got = false
    read { j in lastRead = j; got = true }
    let end = Date().addingTimeInterval(6)
    while !got && Date() < end { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
    return dict(lastRead)
}
func jsSync(_ body: String) {
    var got = false
    wv.evaluateJavaScript(body) { _, _ in got = true }
    let end = Date().addingTimeInterval(6)
    while !got && Date() < end { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
}

/* Is the release rule dead in Safari, or can this harness simply not produce :hover? Answer it with the
   one lever that needs no pointer: .is-mega-open, a class js/nav.js sets itself and the shipped sheet
   answers with max-width:830px. Open => WebKit parses and applies the island rules and only the pointer
   is missing. Still closed => the release itself fails in this engine, which is a product finding. */
var megaProbe = "not-run"
if !refused.isEmpty && byArm["OUT"] == nil { megaProbe = "skipped: no page read" }
if refused.isEmpty && !openRail(onpill) {
    refused = """
    even with the pointer inside the pill's own box the rail stayed \(str(onpill, "maxW")) / pointer-events \(str(onpill, "pe")) — \
    the \(cg ? "CGEvent HID" : "NSEvent sendEvent") rail is not reaching WebKit's hover node \
    (window key=\(win.isKeyWindow) visible=\(win.isVisible) focus=\((byArm["OUT"]?["hasFocus"] as? Bool) ?? false)), \
    so this rig cannot judge the pointer arrival on its own.
    """
}
if !refused.isEmpty && byArm["OUT"] != nil {
    jsSync("document.querySelector('.site-header').classList.add('is-mega-open');'ok'")
    pump(1500)
    let m = readSync()
    megaProbe = "maxW=" + str(m, "maxW") + " pe=" + str(m, "pe") + " open=" + String(openRail(m)) + " click=" + String((m?["click"] as? [String] ?? []).count)
    jsSync("document.querySelector('.site-header').classList.remove('is-mega-open');'ok'")
    pump(900)
    if cg { CGWarpMouseCursorPosition(savedCursor) }
}

var payload: [String: Any] = [
    "url": target, "engine": "WebKit", "viewport": "\(W)x\(H)", "onscreen": onScreen,
    "window": ["key": win.isKeyWindow, "visible": win.isVisible, "level": win.level.rawValue],
    "arms": results, "mega_calibration": megaProbe, "cg_diag": cgDiag, "pointer_rail": cg ? "CGEvent .cghidEventTap" : "NSEvent win.sendEvent"
]
if !refused.isEmpty { payload["refused"] = refused }
if let j = try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted]),
   let s = String(data: j, encoding: .utf8) {
    try? s.write(toFile: outPath, atomically: true, encoding: .utf8)
    print(s)
}

/* verdict, and an honest refusal is never a pass */
let arriveOpen = openRail(arrive)
let arriveClicks = (arrive?["click"] as? [String])?.count ?? 0
let leakCount = (arrive?["leaks"] as? [String])?.count ?? 0
let hdrAnswer = arrive.map { $0["hdrHover"] is NSNull ? "unsupported" : "\(($0["hdrHover"] as? Bool) ?? false)" } ?? "n/a"

if !refused.isEmpty {
    print("\n==== RIG REFUSED: \(refused) ====")
    print("     class-driven calibration (.is-mega-open, no pointer needed): \(megaProbe)")
    if megaProbe.contains("open=true") {
        print("     => WebKit DOES apply the island release rules, so the shipped CSS works in Safari; only")
        print("        this harness cannot deliver a real :hover, so pointer arrival stays unproven here.")
    } else if megaProbe.contains("open=false") {
        print("     => the release rule itself does not take in WebKit — a real product finding for Safari.")
    }
    exit(3)
}
print("\n==== WebKit ARRIVE: rail \(arriveOpen ? "OPEN" : "CLIPPED") — \(arriveClicks) tabs hit-testable, \(leakCount) invisible-but-clickable, header :hover \(hdrAnswer) ====")
print("     OUT reserve \(str(byArm["OUT"], "maxW"))  ARRIVE \(str(arrive, "maxW"))/\(str(arrive, "pe"))  LEAVE \(str(leave, "maxW"))  ONPILL \(str(onpill, "maxW"))")
exit(arriveOpen && arriveClicks >= 6 && leakCount == 0 ? 0 : 1)
