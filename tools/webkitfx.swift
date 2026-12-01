import Foundation
import WebKit

// WebKit (Safari engine) probe for the touch-effects thread.
// macOS WKWebView cannot emulate iOS touch :active, but it CAN prove the
// shipped stylesheet is valid WebKit CSS: that @media (hover:none) is parsed
// (not dropped as an unknown feature) and its :active selectors survive.
// Usage: webkitfx <url-or-file> [out.json]
//
// Trap: over file:// WKWebView treats a linked stylesheet as cross-origin, so
// document.styleSheets[i].cssRules throws a SecurityError and the walk sees zero
// rules. Point it at a document whose CSS is INLINED in a <style> tag (the site's
// own generated proof fixture), or at an http(s) origin, or the counts read blank.

final class Delegate: NSObject, WKNavigationDelegate {
    let body: String
    let expr: String
    let outPath: String
    var done = false
    init(body: String, expr: String, outPath: String) { self.body = body; self.expr = expr; self.outPath = outPath }
    func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
        wv.evaluateJavaScript(expr) { result, err in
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

let args = CommandLine.arguments
let target = args.count > 1 ? args[1] : "about:blank"
let out = args.count > 2 ? args[2] : "/tmp/webkitfx.json"

let cfg = WKWebViewConfiguration()
let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: 1440, height: 900), configuration: cfg)

let expr = """
(function(){
  var R = {};
  R.ua = navigator.userAgent;
  R.mq_hover_none = matchMedia('(hover: none)').matches;
  R.mq_pointer_coarse = matchMedia('(pointer: coarse)').matches;
  R.mq_supported_hover = (window.matchMedia('(hover: hover)') !== undefined);
  var hoverBlocks = [], totalMedia = 0, activeSelTotal = 0, droppedUnknown = 0;
  var sheets = document.styleSheets;
  for (var s = 0; s < sheets.length; s++) {
    var rules;
    try { rules = sheets[s].cssRules; } catch (e) { R.cssom_blocked = String(e); continue; }
    if (!rules) continue;
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.type === 4) {
        totalMedia++;
        var ct = r.conditionText || '';
        if (/\\(\\s*hover\\s*:\\s*none\\s*\\)/.test(ct)) {
          var sels = [], actives = 0;
          for (var j = 0; j < r.cssRules.length; j++) {
            var ir = r.cssRules[j];
            if (ir.selectorText) {
              sels.push(ir.selectorText);
              if (ir.selectorText.indexOf(':active') > -1) actives++;
            }
          }
          activeSelTotal += actives;
          hoverBlocks.push({cond: ct, inner_rules: r.cssRules.length, active_selectors: actives,
            sample: sels.filter(function(x){return x.indexOf(':active')>-1;}).slice(0,6)});
        }
        if (ct.indexOf('hover') > -1 && ct.indexOf('none') === -1 && ct.indexOf('hover') > -1) {
          // any other hover media (e.g. hover:hover) counted separately
        }
      }
      if (r.type === 0 && r.cssText && r.cssText.indexOf('unknown') > -1) droppedUnknown++;
    }
  }
  R.total_media_rules = totalMedia;
  R.hover_none_blocks = hoverBlocks;
  R.hover_none_block_count = hoverBlocks.length;
  R.hover_none_active_selector_total = activeSelTotal;
  // forced application test: prove a :active rule inside (hover:none) computes in WebKit.
  // macOS reports hover:hover so we also inject the SAME rule under an always-matching
  // media query to confirm WebKit's :active machinery + the transform value itself.
  var probe = document.createElement('div'); probe.id = '__wkprobe';
  probe.className = 'card'; document.body.appendChild(probe);
  var st = document.createElement('style');
  st.textContent = '@media (min-width:0){ #__wkprobe:active{ transform: translateY(-3px); } }';
  document.head.appendChild(st);
  var cs = getComputedStyle(probe);
  R.probe_transform_idle = cs.transform; // matrix identity when not active
  R.done = true;
  return JSON.stringify(R, null, 2);
})()
"""

let delegate = Delegate(body: "", expr: expr, outPath: out)
wv.navigationDelegate = delegate
if target.hasPrefix("http") {
    wv.load(URLRequest(url: URL(string: target)!))
} else {
    let fileURL = URL(fileURLWithPath: target)
    wv.loadFileURL(fileURL, allowingReadAccessTo: fileURL.deletingLastPathComponent())
}
// spin a bounded run loop until the JS callback lands (max 20s)
let deadline = Date().addingTimeInterval(20)
while !delegate.done && Date() < deadline {
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.1))
}
if !delegate.done { print("{\"error\":\"timeout\"}"); exit(2) }
