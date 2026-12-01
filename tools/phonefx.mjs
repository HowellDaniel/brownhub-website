/*
  Which effect layers actually run on a phone?

  node tools/phonefx.mjs [--mode=phone|desk] [--pages=index,catalog,...] [--width=390] [--height=844]
                         [--port=auto] [--srv=auto] [--out=/tmp/bhphonefx]

  Why an engine and not a stylesheet read. A layer can be present in the CSS, be driven by a
  listener that never fires under touch, and sit behind a media query the phone does not match —
  and only the last two of those are visible from source. So this asks the live document after a
  real scroll: did the driver activate, was the property written, is the animation running, did
  the loop tick, did the wall advance?

  The emulation is the whole point. `Emulation.setEmulatedMedia` with hover/pointer features is
  what makes `(hover:none)` and `(pointer:coarse)` answer the way a phone answers, and
  `mobile:true` + touch is what makes `pointerType === "touch"` fire the way a finger fires.
  A narrow window alone proves nothing about the pointer.

  Deliberate non-defects, stated so a red column is not read as a bug: a `prefers-reduced-motion`
  visitor is owed stillness, and an effect that only exists to follow a cursor has nothing to
  follow until it is given a finger.
*/
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ARG = {};
for (const a of process.argv.slice(2)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  if (m) ARG[m[1]] = m[2] === undefined ? true : m[2];
}
const MODE = ARG.mode || "phone";
const PHONE = MODE === "phone";
const W = Number(ARG.width || (PHONE ? 390 : 1440));
const H = Number(ARG.height || (PHONE ? 844 : 900));
const PAGES = (ARG.pages || "index,catalog,services,about,engineering,contact,help,haul,blog,gallery")
  .split(",").filter(Boolean);
const OUT = ARG.out || "/tmp/bhphonefx";

const PATHS = {
  index: "index.html", catalog: "catalog.html", services: "services.html", about: "about.html",
  engineering: "engineering.html", contact: "contact.html", help: "help.html", haul: "haul.html",
  blog: "blog/index.html", gallery: "gallery/index.html", websites: "websites.html",
  legal: "legal.html", privacy: "privacy.html", offline: "offline.html",
};

function freePort(wanted) {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(wanted || 0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srvPort = Number(ARG.srv || 0) || await freePort(8231);
const dbgPort = Number(ARG.port || 0) || await freePort(9471);

const server = spawn("python3", [join(ROOT, "tools", "serve-threaded.py"), String(srvPort), ROOT],
  { stdio: ["ignore", "pipe", "pipe"] });
let serverLog = "";
server.stdout.on("data", (d) => { serverLog += d; });
server.stderr.on("data", (d) => { serverLog += d; });

const profile = mkdtempSync(join(tmpdir(), "bhphonefx-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new",
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
  `--window-size=${W},${H}`, "about:blank",
], { stdio: "ignore" });

let ws, nextId = 0, onMessage = null;
const pending = new Map();
async function cleanup(code) {
  try { ws && ws.close(); } catch (e) {}
  chrome.kill(); server.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); }
  catch (e) { console.log("left a temp profile behind: " + profile); }
  process.exit(code);
}
function send(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
async function ev(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    throw new Error("page threw " + JSON.stringify((r.exceptionDetails.exception &&
      r.exceptionDetails.exception.description) || r.exceptionDetails.text));
  }
  return r.result.value;
}

/* Every reading is a short evidence string, so a column reports what was measured rather than
   what a gate was expected to do. window.__fx* counters are installed by the harness below. */
const PROBE = `(function () {
  var de = document.documentElement, cs = getComputedStyle;
  function varOf(el, n) {
    if (!el) return null;
    var v = cs(el).getPropertyValue(n);
    if (v && v.trim()) return v.trim();
    return el.style.getPropertyValue(n) || null;
  }
  function live(v) { return v && v !== "none" && v !== "" && v !== "0" && v !== "0px"; }
  /* Every selector here is one the driver or the stylesheet actually writes, read out of
     js/pinband.js, js/pstory.js, js/ambient.js, js/reviews.js, js/nav.js, js/chat.js and
     css/style.css. A probe that guesses a class reports a defect that does not exist. */
  var out = {};
  /* Candidate px charges for --stage-queue, walked by both stage fixtures. The point of the
     sweep is that the cap is chosen from what the engine grants, not from arithmetic done on
     the numbers a single reading prints. */
  var PCAPS = [0, 64, 96, 128, 160, 192, 240, 288, 336, 384, 432];
  var paged = document.querySelector(".pinband--paged");
  var pinEl = document.querySelector(".pinband");
  var stage = document.querySelector(".pstory");
  var held = document.querySelector("[data-hold]");
  var plate = document.querySelector("[data-plate]");
  var depth = document.querySelector("[data-depth]");
  var canvas = document.querySelector("canvas[data-particles]");
  var roll = document.querySelector(".roll");
  var glass = document.querySelector(".card--art, .glass, .chat-widget__panel, .card");
  var tst = document.querySelector(".tst");
  var typed = document.querySelector(".codeshow code, .codeshow__stage code");
  var stat = document.querySelector("[data-count], .stat__num, .mile__num");
  var bgvid = document.querySelector("video[data-bg]");
  var clip = document.querySelector(".card video, #product-modal video");
  var turned = document.querySelector(".pinband--paged .pinband__window .shots>*, " +
    ".pinband--paged .pinband__window .cards>*, .pinband--paged .pinband__window .exp__items>*, " +
    "html.js-pstory .pstory__visual");

  out.drivers = ["js-scroll", "js-pinband", "js-pstory", "js-nav"].filter(function (c) {
    return de.classList.contains(c); }).join(" ") || "NONE";
  out.env = (matchMedia("(hover: hover)").matches ? "hover" : "no-hover") + "/" +
    (matchMedia("(pointer: coarse)").matches ? "coarse" : "fine") +
    (window.ontouchstart !== undefined || navigator.maxTouchPoints > 0 ? "/touch" : "/notouch");
  out.mq = innerWidth + "x" + innerHeight + " dpr" + devicePixelRatio +
    " min641=" + matchMedia("(min-width:641px)").matches +
    " min901=" + matchMedia("(min-width:901px)").matches +
    " fine1181=" + matchMedia("(min-width:1181px) and (pointer:fine)").matches;

  out.pin = !pinEl ? "no pinned band"
    : !de.classList.contains("js-pinband") ? "band markup, DRIVER OFF"
    : "bands=" + document.querySelectorAll(".pinband").length +
      " paged=" + document.querySelectorAll(".pinband--paged").length +
      " pages=" + (varOf(paged, "--pin-pages") || "-") +
      " page-h=" + (varOf(paged, "--pin-page-h") || "-") +
      " sticky=" + (paged ? cs(document.querySelector(".pinband__pin")).position : "-") +
      " run-h=" + (function () { var r = document.querySelector(".pinband--paged .pinband__run");
        return r ? Math.round(r.getBoundingClientRect().height) + "px" : "-"; })();

  out.turn = !turned ? (paged ? "no card to turn" : "n/a")
    : /matrix3d/.test(cs(turned).transform)
      ? "matrix3d deg=" + (varOf(turned, "--turn-deg") || "-") + " turn=" +
        (varOf(turned, "--turn") || "-")
      : "FLAT(" + ((cs(turned).transform || "none").slice(0, 12)) + ")";

  out.pstory = !stage ? "absent"
    : de.classList.contains("js-pstory")
      ? "STAGE at=" + (varOf(stage, "--at") || "-") + " pstep=" + (varOf(stage, "--pstep") || "-")
      : "STACKED " + (function () {
          /* js/pstory.js only stands the story up when fits() says a whole step lives in the
             room the queue left — and fits() reads the pin WHILE its own class is on the page.
             Borrow the class for one synchronous read, the same way the driver does before it
             takes the answer back, so this measures the driver's real inputs. */
          var pin = document.querySelector(".pstory__pin");
          if (!pin) return "no pin";
          var nav = Math.round(parseFloat(varOf(de, "--nav-h")) || 72);
          var hold = Math.round(parseFloat(varOf(stage, "--queue-lock")) || 0);
          var owe = hold > 0 ? hold : Math.round(parseFloat(varOf(de, "--queue-h")) || 0);
          var vis = document.querySelector(".pstory__slide .pstory__visual");
          function psFit(cap) {
            /* null asks the page's own charge; a number asks what the story would do with a
               charge of exactly that size. It writes --stage-queue, not --queue-lock, for the
               same reason the pinband fixture does: the lock is min()'d against --stage-cap, so
               a what-if above 128px could never be paid and the curve it produced was the clamp.
               limit below names the charge too, so the reading and the arithmetic agree. */
            var charged = cap === null, use = charged ? owe : cap;
            if (!charged) stage.style.setProperty("--stage-queue", cap + "px");
            de.classList.add("js-pstory");
            var h = Math.round(pin.offsetHeight);
            var hidden = vis ? getComputedStyle(vis).display === "none" : false;
            de.classList.remove("js-pstory");
            if (!charged) stage.style.removeProperty("--stage-queue");
            var limit = innerHeight - nav - use;
            var paid = Math.round(parseFloat(varOf(stage, "--stage-queue")) || 0);
            return { h: h, limit: limit, hidden: hidden, paid: paid, ok: !hidden && h <= limit + 1 };
          }
          window.__psFit = psFit;
          function fmt(t, m) {
            return t + " pin=" + m.h + " fits-vs=" + m.limit + " " +
              (m.hidden ? "VISUAL-HIDDEN→stack" : (m.ok ? "FITS" : "NO→stack"));
          }
          var a = psFit(null), z = psFit(0);
          return fmt("as-charged", a) + " | " + fmt("no-queue", z) + " owed=" + owe + " nav=" + nav;
        })();

  /* Same curve for the process story, whose gate is pstory.js's fits() plus the container query
     that hides a step's picture when the box runs out. */
  out.pcap = !stage ? "absent"
    : de.classList.contains("js-pstory") ? "already standing"
    : window.__psFit ? PCAPS.map(function (c) {
        var m = window.__psFit(c);
        return c + (m.hidden ? "hid" : m.paid !== c ? "CLAMP" : m.ok ? "ok" : "no");
      }).join(" ") : "no pin";

  out.hold = !held ? "no [data-hold]" : ["--hold-shift", "--plate-shift", "--sy"].map(function (n) {
    return n + "=" + (varOf(held, n) || "-"); }).join(" ") +
    " marked=" + document.querySelectorAll("[data-hold]").length;

  out.plate = !plate ? "no [data-plate]" : (function () {
    var before = cs(plate, "::before");
    var paints = plate.querySelector("[class*='plate']") || before.backgroundImage !== "none" ||
      before.opacity !== "0" || live(varOf(plate, "--plate"));
    return paints ? "paints (" + (before.backgroundImage !== "none" ? "::before img" : "child/marker") + ")"
      : "BLANK";
  })();

  out.depth = !depth ? "no [data-depth]" : ["--mx", "--my", "--sy"].map(function (n) {
    return n + "=" + (varOf(depth, n) || "-"); }).join(" ");

  out.dots = !canvas ? "no canvas" : canvas.width + "x" + canvas.height + " ticks=" +
    (window.__fxTicks === undefined ? "?" : window.__fxTicks);

  out.roll = !roll ? "no .roll" : (function () {
    var el = roll.querySelector(".roll__track, .roll__row, *") || roll, c = cs(el);
    return "anim=" + (c.animationName || "none") + " " + c.animationDuration + " " + c.animationPlayState;
  })();

  out.glass = !glass ? "n/a" : "filter=" + (cs(glass).backdropFilter || cs(glass).webkitBackdropFilter || "none");

  out.tst = !tst ? "no wall" : "advances=" + (window.__tstMoves === undefined ? "NOT MEASURED" : window.__tstMoves) +
    " x=" + (window.__tstX || 0) + "px live=" + document.querySelectorAll(".tst--live").length +
    " clones=" + document.querySelectorAll(".tst__copy--clone").length +
    " dur=" + (varOf(document.querySelector(".tst__track"), "--tst-dur") || "-");

  out.typed = !typed ? "no code panel" : "grows=" + (window.__typedGrows === undefined ? "NOT MEASURED" : window.__typedGrows) +
    " len=" + (window.__typedLen || 0) +
    " done=" + (window.__typedDone === undefined ? "NOT MEASURED" : window.__typedDone);

  out.stat = !stat ? "no counter" : "reads=" + (stat.textContent || "").trim().slice(0, 10);

  out.video = bgvid ? "bg paused=" + bgvid.paused + " ready=" + bgvid.readyState
    : clip ? "clip paused=" + clip.paused + " preload=" + (clip.preload || "-") : "none on page";

  out.nav = window.__navOpen === undefined ? "NOT TAPPED"
    : (window.__navOpen ? "burger opens (display:" + window.__navBtn + ") " : "STUCK SHUT (display:" + window.__navBtn + ") ") +
      (window.__navDetail || "");
  out.chat = window.__chatOpen === undefined ? "NOT TAPPED"
    : (window.__chatOpen ? "opens " : "STUCK ") + (window.__chatH || "");
  out.tap = window.__tapFx === undefined ? "NOT TAPPED" : window.__tapFx;

  out.queue = "queue-h=" + (varOf(de, "--queue-h") || "-") + " rail-h=" + (varOf(de, "--rail-h") || "-") +
    " lock=" + (varOf(document.querySelector(".pinband"), "--queue-lock") || "-") +
    /* Who bills that number, named from js/app.js's own QUEUE list rather than guessed. reserve()
       charges the highest top edge among the visible members, so the member with the biggest
       figure is the one the stage pays for. The layers named after the dot are fixed
       layers that merely rest on the bottom edge — they are listed to show they are NOT charged. */
      " bills=" + (function () {
        var SEL = ".install, .chat-widget__toggle, .chat-widget__teaser, .cookie-notice, .leadask, .report-pair";
        var out2 = [];
        [].forEach.call(document.querySelectorAll(SEL), function (n) {
          if (n.hidden || n.getAttribute("aria-hidden") === "true") return;
          if (getComputedStyle(n).visibility === "hidden") return;
          var r = n.getBoundingClientRect();
          if (r.height < 1 || r.top >= innerHeight) return;
          out2.push((n.className.split(" ")[0] || n.tagName.toLowerCase()) +
            "=" + Math.round(innerHeight - r.top) + "px");
        });
        return out2.join("+") || "nothing standing";
      })() + " · " +
    (function () {
      /* The charge the stage pays is only worth arguing about if the things billing it are
         named. Every fixed layer whose own bottom edge rests on the screen's bottom edge. */
      var all = document.querySelectorAll("body *"), parts = [];
      for (var i = 0; i < all.length && parts.length < 8; i++) {
        var el = all[i], c = cs(el);
        if (c.position !== "fixed" || c.visibility === "hidden" || c.opacity === "0") continue;
        var r = el.getBoundingClientRect();
        if (r.height < 8 || r.width < 8 || r.bottom < innerHeight - 24 || r.top > innerHeight - 8) continue;
        var nm = typeof el.className === "string" ? (el.className.split(" ")[0] || "") : el.tagName.toLowerCase();
        parts.push((el.id ? "#" + el.id : nm || el.tagName.toLowerCase()) +
          "=" + Math.round(r.height) + "px");
      }
      return parts.join(" + ") || "nothing resting on the bottom edge";
    })();

  out.reveal = (function () {
    var v = document.querySelectorAll("[data-rv]");
    if (!v.length) return "no [data-rv] markup";
    var stuck = 0, onscreen = 0;
    for (var i = 0; i < v.length; i++) {
      var b = v[i].getBoundingClientRect();
      if (b.top < innerHeight && b.bottom > 0) {
        onscreen++;
        if (!v[i].classList.contains("is-in")) stuck++;
      }
    }
    return v.length + " marked, " + (de.classList.contains("js-scroll") ? "driver on, " : "DRIVER OFF, ") +
      stuck + " of " + onscreen + " unrevealed in view";
  })();

  /* WHY THIS ONE IS A FIXTURE, NOT A READING
     Whether a band stands as a stage is not a property of the page as loaded — the driver
     decides it from the room a *paged* band has, and a band that stood aside has the class
     taken back off. So reading the DOM only ever says "plain". This column borrows the
     paged arrangement for one synchronous block (no frame is painted, nothing the driver
     caches can change), measures the two numbers js/pinband.js actually compares, reproduces
     its trim() arithmetic, and hands the DOM back exactly as it found it. The what-if run
     takes the bottom queue's charge off (the --stage-queue the CSS spends at ≤719px) to say
     whether the queue alone is what keeps the stage down. */
  out.pinfit = out.capfit = "";
  (function () {
    var bs = document.querySelectorAll(".pinband");
    if (!bs.length) { out.pinfit = "no pinned band"; out.capfit = "no pinned band"; return; }
    function fixture(band, cap) {
      var pin = band.querySelector(".pinband__pin"), body = band.querySelector(".pinband__body"),
          win = band.querySelector(".pinband__window"), rail = band.querySelector(".pstory__rail"),
          run = band.querySelector(".pinband__run");
      if (!pin || !body || !win || !run) return { err: "unbuilt" };
      /* The cards container the driver lays out: js/pinband.js names it through
         data-pin-cards, and every band on the site uses one of these three classes. */
      var strip = win.querySelector(".shots, .cards, .exp__items") || win.firstElementChild;
      if (!strip) return { err: "no card block" };
      var keep = { band: band.className, stripClass: strip.className,
        stripInline: strip.getAttribute("style") || "", winInline: win.getAttribute("style") || "",
        lockInline: band.style.getPropertyValue("--queue-lock"),
        chargeInline: band.style.getPropertyValue("--stage-queue"),
        railHidden: rail ? rail.hidden : null, runHidden: run.hidden };
      try {
        /* THE CHARGE IS NAMED, NOT THE LOCK. --stage-queue is already min(--stage-cap, …), so a
           what-if written as --queue-lock never gets past the 128px cap and every number above it
           measured the same layout. An all-ok curve to 432px is what that looked like: the probe
           was answering its own clamp, not the bands. Writing the resolved property directly is
           the only way to ask the bands what a bigger queue would really cost them. */
        if (cap !== null) band.style.setProperty("--stage-queue", cap + "px");
        band.classList.add("pinband--paged");
        strip.classList.remove("pinband--plain");
        strip.style.removeProperty("--pin-media-h");
        rail && (rail.hidden = false);
        run.hidden = false;
        var navH = Math.round(parseFloat(varOf(de, "--nav-h")) || 72);
        var stage = Math.round(pin.getBoundingClientRect().height);
        /* Prove the what-if was actually paid. If a min() or a max() upstream swallows the number
           we asked for, the row is describing the sheet's clamp and not the band — which is how a
           curve came back all-ok to 432px. Say CLAMPED rather than let it read as a fit. */
        var paid = Math.round(parseFloat(varOf(band, "--stage-queue")) || 0);
        var b = cs(body), used = parseFloat(b.paddingTop) + parseFloat(b.paddingBottom), n = 0;
        for (var i = 0; i < body.children.length; i++) {
          var c = body.children[i], m = cs(c);
          if (c === win || m.display === "none") continue;
          used += c.getBoundingClientRect().height + parseFloat(m.marginTop) + parseFloat(m.marginBottom);
          n++;
        }
        var room = Math.round(body.clientHeight - used -
          n * (parseFloat(b.rowGap) || parseFloat(b.gap) || 0));
        var page = Math.max(1, parseInt(band.dataset.pinPage, 10) || 3);
        var cards = [].slice.call(strip.children).filter(function (c) { return c.nodeType === 1 && !c.hidden; });
        if (!cards.length) return { err: "no cards" };
        /* Both numbers the driver keeps, kept the way the driver keeps them. js/pinband.js measures
           the row as the tallest CARD box (row()'s high) but bills the shortfall to the tallest
           PICTURE (this.tall, named by give(), which trim() then shrinks) — scoring cards[0] for
           both is what made this fixture answer DEBT=24→plain on the catalog shelf the live driver
           stands as a stage. And both are read as LAYOUT boxes: --pin-media-h is spent as a layout
           height (css/style.css:2941), while every paged card also wears a rotateY that paints it
           2.4-4.7% taller than it lays out, so a rect here bills the lean twice. */
        var high = 0, pic = 0, debtor = null;
        cards.forEach(function (c) {
          if (c.offsetHeight > high) high = c.offsetHeight;
          var p = (c.querySelector(".media") || c).offsetHeight;
          if (p > pic) { pic = p; debtor = c; }
        });
        if (!debtor) return { err: "no cards" };
        var h = high;
        var hh = pic;
        var floor = parseFloat(varOf(band, "--pin-floor")) || 120;
        var over = h - room;
        var next = over > 0 ? Math.max(floor, Math.floor(hh - over)) : hh;
        return {
          err: null, stage: stage, navH: navH, room: room, card: h, pic: hh, paid: paid,
          floor: Math.round(floor), page: page, cards: cards.length,
          debt: over > 0 ? Math.max(0, Math.round(over - Math.max(0, hh - next))) : 0
        };
      } finally {
        band.className = keep.band;
        /* The cap has to go back too. Leaving an inline --queue-lock behind makes the next
           fixture read the previous one's what-if as the live charge, which is exactly how
           this rig first reported the as-charged stage as 727px when the driver had it at 439. */
        if (keep.lockInline) band.style.setProperty("--queue-lock", keep.lockInline);
        else band.style.removeProperty("--queue-lock");
        if (keep.chargeInline) band.style.setProperty("--stage-queue", keep.chargeInline);
        else band.style.removeProperty("--stage-queue");
        strip.className = keep.stripClass;
        strip.setAttribute("style", keep.stripInline);
        win.setAttribute("style", keep.winInline);
        if (rail && keep.railHidden !== null) rail.hidden = keep.railHidden;
        run.hidden = keep.runHidden;
      }
    }
    var rep = [], curve = [];
    var CAPS = PCAPS;
    function line(m) {
      return m.err || ("stage=" + m.stage + " nav=" + m.navH + " room=" + m.room + " card=" + m.card +
        " pic=" + m.pic + " floor=" + m.floor + " page=" + m.page + " cards=" + m.cards +
        " queue=" + m.paid + "px " +
        " " + (m.debt ? "DEBT=" + m.debt + "→plain" : "FITS"));
    }
    for (var i = 0; i < bs.length; i++) {
      var band = bs[i];
      var label = band.id || (band.querySelector(".section__head h2") || {}).textContent || "band" + i;
      var cardsEl = band.querySelector(".pinband__window .shots, .pinband__window .cards, .pinband__window .exp__items");
      var z = fixture(band, 0);
      rep.push(String(label).trim().slice(0, 16) + "[" +
        ((cardsEl && cardsEl.classList.contains("pinband--plain")) ? "PLAIN" : "STAGE") + "] " +
        line(fixture(band, null)) + " || no-queue " +
        (z.err || ("stage=" + z.stage + " room=" + z.room + " card=" + z.card + " pic=" + z.pic +
          " " + (z.debt ? "DEBT=" + z.debt : "FITS"))));
      curve.push(String(label).trim().slice(0, 12) + ": " + CAPS.map(function (c) {
        var m = fixture(band, c);
        /* CLAMP means the sheet never paid the number we asked it to, so that point says nothing
           about the band. Treat it as a broken probe, not as a fit. */
        return c + (m.err ? m.err.slice(0, 5) : m.paid !== c ? "CLAMP" : m.debt ? "no" : "ok");
      }).join(" "));
    }
    out.pinfit = rep.join("  ~  ");
    /* The band's whole margin against the bottom queue, in px of charge, read as a curve rather
       than two points: NNNok means the band still stands as a stage when --stage-queue spends
       that much, NNNno means trim() owes pixels and the driver takes the shelf back to plain.
       The largest value every band answers ok to is the cap the phone can afford. */
    out.capfit = curve.join("  |  ");
  })();

  out.ox = de.scrollWidth > innerWidth + 1 ? "OVERFLOW +" + (de.scrollWidth - innerWidth) + "px" : "no overflow";
  out.fx = document.querySelectorAll("[data-hold],[data-plate],[data-depth],[data-pin],[data-particles]," +
    "[data-bg],[data-rv],.codeshow,.roll,.tst,.card--art").length;
  return JSON.stringify(out);
})()`;

const COUNTERS = `window.__fxTicks = 0;
  (function () { var raf = requestAnimationFrame;
    window.requestAnimationFrame = function (cb) { return raf.call(window, function (t) { window.__fxTicks++; return cb(t); }); };
    window.__tstMoves = 0; window.__tstX = 0; window.__typedGrows = false; window.__typedLen = 0;
    var tst = document.querySelector(".tst__col, .tst");
    if (tst) window.__tst0 = Math.round(tst.getBoundingClientRect().left);
  })(); "ok"`;

const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

async function settle(ms) { await sleep(ms || 400); }

async function readout() { return JSON.parse(await ev(PROBE)); }

async function scrollThrough() {
  /* Scroll in real increments so IntersectionObserver and the pinned drivers see a reader,
     not a jump. Ending at the bottom is what exposes a layer that only wakes on late bands. */
  await ev(`(async function(){
    var step = Math.round(innerHeight * 0.6);
    for (var y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo({top: y, behavior: "instant"});
      await new Promise(function (r) { requestAnimationFrame(function () { setTimeout(r, 90); }); });
    }
    window.scrollTo({top: 0, behavior: "instant"});
    return "scrolled";
  })()`);
  await settle(600);
}

async function measureTimeDriven() {
  /* The two time-shaped effects can only be proven by sampling twice: does the wall move, and
     does the code grow? A single read cannot tell an animation from a still frame. */
  await ev(`(async function(){
    var tst = document.querySelector(".tst__col, .tst");
    if (tst) { var a = Math.round(tst.getBoundingClientRect().left);
      await new Promise(function (r) { setTimeout(r, 4200); });
      var b = Math.round(tst.getBoundingClientRect().left);
      window.__tstMoves = b !== a ? 1 : 0; window.__tstX = Math.abs(b - a); }
    var typed = document.querySelector(".codeshow code, .codeshow__stage code");
    if (typed) { var c = (typed.textContent || "").length;
      await new Promise(function (r) { setTimeout(r, 1400); });
      var d = (typed.textContent || "").length;
      /* grows=false only means something next to "finished". js/codeshow.js moves the caret into
         the frontier line every frame, so a caret sitting on the panel's last line is a card that
         typed all the way out — a still length there is success, not a stall. */
      var car = typed.querySelector(".codeshow__caret");
      window.__typedGrows = d > c; window.__typedLen = d;
      window.__typedDone = !!(car && car.parentElement === typed.lastElementChild); }
    return "timed";
  })()`);
}

async function tapLayers() {
  const note = [];
  /* The phone answers the nav with a drawer, not the mega panel: js/nav.js only builds the
     panel above 1181px behind a fine pointer. So the honest test at 390px is the burger. */
  const navBtn = await ev(`(function(){
    var b = document.querySelector(".nav__toggle");
    if (!b) return "no .nav__toggle";
    b.click(); return getComputedStyle(b).display;
  })()`);
  await settle(700);
  const navOpen = await ev(`(function(){
    var m = document.querySelector(".nav__menu");
    if (!m) return "no menu";
    var c = getComputedStyle(m);
    return (m.classList.contains("open") ? "open" : "shut") + " opacity=" + c.opacity +
      " pe=" + c.pointerEvents + " links=" + m.querySelectorAll("a").length;
  })()`);
  await ev(`window.__navOpen = ${/^open/.test(String(navOpen)) ? "true" : "false"};
    window.__navBtn = ${JSON.stringify(navBtn)};
    window.__navDetail = ${JSON.stringify(String(navOpen).replace(/^open /, ""))}; "ok"`);
  note.push("nav:" + navOpen);

  const chatBtn = await ev(`(function(){
    var b = document.getElementById("chatToggle");
    if (!b) return "no #chatToggle";
    b.click(); return b.className;
  })()`);
  await settle(900);
  const chatOpen = await ev(`(function(){
    var p = document.getElementById("chatPanel");
    if (!p) return "no #chatPanel";
    var c = getComputedStyle(p), r = p.getBoundingClientRect();
    return (p.hidden ? "hidden" : "shown") + " h=" + Math.round(r.height) + " w=" + Math.round(r.width) +
      " bottom=" + Math.round(innerHeight - r.bottom) + " input=" + (p.querySelector("input") ? "yes" : "no");
  })()`);
  await ev(`window.__chatOpen = ${/^shown/.test(String(chatOpen)) ? "true" : "false"};
    window.__chatH = ${JSON.stringify(chatOpen)}; window.__chatBtn = ${JSON.stringify(chatBtn)}; "ok"`);
  note.push("chat:" + chatOpen);
  return note.join(" ");
}

/* A synthetic el.dispatchEvent() never moves the engine's :hover or :active state, so a
   JS-forged "tap" cannot tell a hover-only effect from a touch-responsive one. Every press
   below goes through CDP Input, which is the real event path the phone's compositor takes. */
/* The signature a press is judged on. A card's own transform is only one of the surfaces the
   stylesheet animates: `.shot:hover .shot__zoom`, `.shot:hover img` and the media plate's
   ::before are written on descendants and pseudo-elements, so a probe that reads the card alone
   reports "silent" for a hover layer that is in fact painting. Every one of those is read here,
   plus the engine's own answer for :hover and :active — which is the fact this column is about. */
const SIG = `(function (el) {
  var c = getComputedStyle(el);
  function part(n) { return n ? getComputedStyle(n) : c; }
  /* An identity matrix and a "none" are the same paint. Blink hands back matrix(1,0,0,1,0,0) for
     anything that merely names the property, and a signature that read that as a change called a
     dead hover rule a press. Same for a scale of 1 or a zero translate. */
  function tf(v) {
    if (!v || v === "none") return "none";
    var m = v.match(/matrix3?d?\(([^)]*)\)/);
    if (!m) return v;
    var n = m[1].split(",").map(function (x) { return Math.abs(parseFloat(x)) < 1e-6 ? 0 : parseFloat(x); });
    var d = n.length === 6 ? [0, 3] : n.length === 16 ? [0, 5, 10, 15] : null;
    if (!d) return v;
    var id = n.every(function (x, i) { return d.indexOf(i) >= 0 ? x === 1 : x === 0; });
    return id ? "none" : v;
  }
  function at(v) { return (!v || v === "none" || /^1(\.0+)?$/.test(v)) ? "rest" : v; }
  var kid = el.querySelector(".shot__zoom"), img = el.querySelector("img"),
      media = el.querySelector(":scope > .media"), inner = el.firstElementChild;
  return [el.matches(":hover") ? "H" : "-", el.matches(":active") ? "A" : "-",
    c.transform, c.boxShadow.slice(0, 46), c.filter, c.borderColor,
    inner ? tf(part(inner).transform) : "-",
    kid ? part(kid).opacity + "/" + tf(part(kid).transform) : "-",
    img ? at(part(img).scale) + "/" + tf(part(img).transform).slice(0, 34) : "-",
    media ? getComputedStyle(media, "::before").opacity : "-",
    /* The phone press layer shrinks buttons with the independent "scale" property, and Blink
       keeps that OUT of the computed "transform" longhand — a signature that read only transform
       called a .btn:active{scale:.97} rule dead. Sample it directly. */
    c.scale + "/" + c.translate,
    /* Name whatever clock the picture is on. A still-changing transform after the lift is only a
       latch if the tap is what started it: js/scroll.js lights is-view on a card as it scrolls into
       view, and that grant — not :hover, which the sheet now gates behind (hover:hover) — is what
       keeps bh-clip-loop running on a phone. Recorded here so an intended loop grades as one. */
    (img ? part(img).animationName : "none") + "/" + (el.classList.contains("is-view") ? "view" : "-")].join("|");
})`;

async function probeTarget(sel) {
  const mark = await ev(`(function(){
    var el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return "absent";
    el.scrollIntoView({ block: "center", behavior: "instant" });
    el.setAttribute("data-fxprobe", "1");
    return "marked";
  })()`);
  if (mark !== "marked") return { sel, skip: String(mark) };
  await settle(260);
  /* The rect is read after the scroll settles: coordinates handed to CDP belong to the frame
     the press will land in, not the one the element was found in. */
  /* Two ways this probe filed a false defect before. A point inside the viewport still belongs
     to whatever is stacked over the card — on a phone arrival that is the welcome dialog, which
     is a full-viewport dialog at z-index 9992 — and CDP presses land on the topmost layer, so a
     card underneath reads "silent" while the overlay is the thing answering. Name the blocker. */
  const box = await ev(`(function(){
    var el = document.querySelector("[data-fxprobe]");
    var b = el.getBoundingClientRect();
    if (b.width < 40 || b.height < 24 || b.top < 0 || b.bottom > innerHeight) return "no box";
    var x = Math.round(b.left + b.width / 2), y = Math.round(b.top + b.height / 2);
    var top = document.elementFromPoint(x, y);
    /* elementFromPoint answers null for a point the visual viewport cannot show, which under
       device emulation is not the same rectangle innerHeight describes. Report it as unreachable
       rather than reading null's tagName. */
    if (top !== el && !(top && el.contains(top))) {
      var name = top ? top.tagName.toLowerCase() + (top.id ? "#" + top.id : "") +
        (typeof top.className === "string" && top.className.trim()
          ? "." + top.className.trim().split(/\\s+/).slice(0, 2).join(".") : "")
        : "nothing";
      return JSON.stringify({ covered: name + "@" + x + "," + y });
    }
    return JSON.stringify({ x: x, y: y, rest: ${SIG}(el) });
  })()`);
  if (box === "no box") { await clearTarget(); return { sel, skip: "no box after scroll" }; }
  const g = JSON.parse(box);
  if (g.covered) { await clearTarget(); return { sel, skip: "covered by " + g.covered }; }
  /* The resting signature is taken from a quiet page, not from the frame the scroll left us in.
     scrollIntoView starts the reveal driver (.45s opacity/transform), so a rest read 260ms later
     is a mid-reveal frame, and every later read then "differs" from a baseline that never existed
     at rest — which is where the first pass's ghost -0.885px lifts came from. */
  const rest = await readSettled(2000);
  return { sel, x: g.x, y: g.y, rest: rest.v === "gone" ? g.rest : rest.v, restCalm: rest.settled };
}

async function readTarget() {
  return ev(`(function(){
    var el = document.querySelector("[data-fxprobe]");
    return el ? ${SIG}(el) : "gone";
  })()`);
}

/* A release is only proven once the page has actually stopped moving. `.card,.feature,.step,
   .product-card` transition over .2s and the home layer over .35s, and the reveal driver runs
   .45s, so a single read 220ms after touchEnd lands inside the animation: the first pass of this
   rig filed `up[transform:none→matrix(1,0,0,1,0,-2.2067)]` on a card that was still returning,
   not latched — the stale-transition reading that also produced #457's "4.07". Take the value
   only after three consecutive identical reads (≈360ms of stillness); if it never settles, say
   so rather than grading an in-flight frame as a latch. */
async function readSettled(maxMs) {
  let prev = await readTarget(), same = 0;
  const until = Date.now() + (maxMs || 2600);
  while (Date.now() < until) {
    await sleep(180);
    const now = await readTarget();
    if (now === prev && ++same >= 2) return { v: now, settled: true };
    if (now !== prev) { same = 0; prev = now; }
  }
  return { v: prev, settled: false };
}

async function clearTarget() {
  await ev(`(function(){ var e = document.querySelector("[data-fxprobe]");
    if (e) e.removeAttribute("data-fxprobe"); return "ok"; })()`);
}

/* Named from what the markup actually writes, checked against the HTML rather than guessed:
   haul.html's four step cards are bare `.card` (haul.html:374-377) and its actions are
   `.btn primary` / `.btn ghost` (haul.html:359-360) — space-separated, not the BEM `.btn--ghost`
   the site uses elsewhere (css/style.css carries 7 `.btn--ghost` rules and no `.btn.ghost`). With
   only the double-dash spelling listed, every one of those surfaces was silently skipped on the
   two pages that use it, so the haul and contact audit reported a clean touch layer it had never
   pressed. */
const CANDIDATES = [".card--art", ".card", ".shot", ".gal-item", ".product-card", ".exp__card",
  ".feature", ".step", ".btn--ghost", ".btn.ghost", ".btn.primary", ".codeshow [role=tab]"];

async function clearAsks() {
  /* js/lights.js opens every fresh arrival black and the room only appears once the switch is
     thrown: a 5s climb, a 320ms beat, a 1.75s lift. This rig emulates a real iPhone (Safari UA,
     webdriver hidden) precisely so the crawler exemption at lights.js:117 does NOT fire — which
     means a press made before the switch lands hits button#light-button sitting dead centre, and
     every centred card reports "covered". Throw it, then wait for the overlay to leave the DOM.
     The welcome card waits behind the veil (promo.js listens for the lights-on event), so the
     other asks can only be cleared after this. */
  const veil = await ev(`(function(){
    var b = document.getElementById("light-button");
    if (!b) return document.documentElement.getAttribute("data-lights") === "on" ? "already-lit" : "no-switch";
    b.click();
    return "tapped";
  })()`);
  let lit = veil;
  if (veil === "tapped") {
    lit = "still-dark";
    for (let i = 0; i < 60; i++) {
      const gone = await ev(`document.documentElement.getAttribute("data-lights") === "on" &&
        !document.getElementById("light-overlay")`).catch(() => false);
      if (gone) { lit = "tapped+lit"; break; }
      await sleep(250);
    }
    await settle(900);
  }
  /* tapLayers opens two layers and never closes them, and a home arrival brings two more: the
     nav drawer, the chat sheet (which at 390x844 spans y 125–475 — exactly where a centred card
     gets pressed), the welcome dialog and the cookie notice. A press stage run on top of them
     measures the overlay's own :active and calls the card dead, so dismiss them by their real
     controls first, which is what a thumb does before reaching for a card. */
  const fired = await ev(`(function(){
    var out = [];
    var menu = document.querySelector(".nav__menu");
    if (menu && menu.classList.contains("open")) {
      var b = document.querySelector(".nav__toggle");
      if (b) b.click();
      out.push("nav");
    }
    var chat = document.getElementById("chatPanel");
    if (chat && !chat.hidden) {
      var t = document.getElementById("chatToggle");
      if (t) t.click();
      out.push("chat");
    }
    var promo = document.getElementById("home-promo");
    if (promo && !promo.hidden) {
      var x = promo.querySelector("[data-promo-close]");
      if (x) x.click();
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      out.push("promo" + (promo.hidden ? "" : "=STUCK"));
    }
    /* cookies.js:99 keeps .is-in and adds .is-gone, and .is-gone is what takes the notice off
       the screen (opacity 0, translateY 110%, pointer-events:none). Testing .is-in alone reports
       a dismissal that worked as "STUCK". */
    var cook = document.querySelector(".cookie-notice.is-in:not(.is-gone)");
    if (cook) {
      var c = cook.querySelector(".cookie-notice__close") || cook.querySelector("button");
      if (c) c.click();
      out.push("cookie" + (cook.classList.contains("is-gone") ? "" : "=STUCK"));
    }
    return out.length ? out.join("+") : "nothing to clear";
  })()`);
  await settle(750);
  const still = await ev(`(function(){
    var o = [];
    var m = document.querySelector(".nav__menu");
    if (m && m.classList.contains("open")) o.push("nav-open");
    var c = document.getElementById("chatPanel");
    if (c && !c.hidden) o.push("chat-shown");
    var p = document.getElementById("home-promo");
    if (p && !p.hidden) o.push("promo-open");
    if (document.querySelector(".cookie-notice.is-in:not(.is-gone)")) o.push("cookie-in");
    if (document.getElementById("light-overlay")) o.push("room-dark");
    return o.length ? "still up: " + o.join(" ") : "screen clear";
  })()`);
  return "veil:" + lit + " · " + fired + " · " + still;
}

async function pressTargets() {
  const hits = [];
  const skips = [];
  for (const sel of CANDIDATES) {
    /* Every reading below comes from whatever document the tab is showing. An earlier pass let a
       real tap open a share link and walked on measuring api.whatsapp.com as if it were the site. */
    const here = String(await ev(`location.href`));
    if (!here.startsWith(`http://127.0.0.1:${srvPort}/`)) {
      skips.push(`${sel} ABORTED — the tab left for ${here.slice(0, 60)}`);
      break;
    }
    const t = await probeTarget(sel);
    if (t.skip) { skips.push(`${sel} ${t.skip}`); continue; }
    let down = "n/a", lifted = "n/a", hover = "n/a", press = "n/a", after = "n/a";
    let calmA = true, calmB = true, opened = "";
    const openBefore = await openModals();
    try {
      await send("Input.dispatchTouchEvent", { type: "touchStart", x: t.x, y: t.y,
        touchPoints: [{ x: t.x, y: t.y, id: 1 }] });
      /* Arm A measures a finger held down. Blink does not mark a node :active on the touchstart
         itself: the press state arrives with the compatibility mouse event, which the gesture
         recognizer emits once it has ruled out a scroll. Reading on the same tick as the dispatch
         therefore reports "silent" for a card whose :active rule is perfectly well written, which
         is exactly the false defect the first pass of this rig filed. One beat, then read. */
      await settle(140);
      down = (await readSettled(1200)).v;
      await send("Input.dispatchTouchEvent", { type: "touchEnd", x: t.x, y: t.y, touchPoints: [] });
      const a = await readSettled();
      lifted = a.v; calmA = a.settled;
      /* A tap that opens a dialog answered the finger — that is the loudest feedback a phone can
         give. The first pass of this rig could not see it: js/portfolio.js drives the lightbox with
         a class (.modal.open, css/style.css:9), not element.open, so the old [open] selector missed
         it, arm B then pressed the card THROUGH the open backdrop, and index's .shot was filed
         "silent" for a surface whose tap opens a full-screen picture. */
      const dialog = await openModals();
      opened = dialog && dialog !== openBefore ? dialog : "";
      await closeIfModal();
      /* Arm B asks Blink for the gesture itself, held open across the sample window. A real tap
         goes through the recognizer, which marks :active on gestureTapDown — so this is the press
         state a thumb actually sees, and the only arm that can tell a written :active rule from a
         card that has none at all. */
      if (PHONE) {
        const held = send("Input.synthesizeTapGesture", { x: t.x, y: t.y, duration: 620, clickCount: 1 });
        held.catch(() => {});
        await sleep(260);
        press = await readTarget();
        await held;
        /* The gesture's own release is the state a visitor lives in afterwards, so the latch check
           is graded on this read, not only on arm A's. */
        await closeIfModal();
        const b = await readSettled();
        after = b.v; calmB = b.settled;
      }
      if (!PHONE) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: t.x, y: t.y });
        await settle(420);
        hover = await readTarget();
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
      }
    } catch (e) {
      /* A press that could not be dispatched stays in the denominator: an unverifiable surface
         must never read as a pass. */
      hits.push(sel + " touch=FAILED (" + e.message + ")"); await clearTarget(); continue;
    }
    /* Field 11 names a running clock, not a paint, so it never counts as a surface answering a
       press. It is still printed by moved(), which is how an unsettled reading says what it is on. */
    const cut = (v) => String(v).split("|").slice(0, 11).join("|");
    const differs = (v) => typeof v === "string" && v !== "gone" && v !== "n/a" && cut(v) !== cut(t.rest);
    /* Three ways a phone says "I got your tap": the press state moves, the press state was caught
       mid-transition, or the tap opened a dialog. Only the first two were visible to the first pass
       of this gate, so the home gallery's cards — whose whole job is to open the lightbox — filed
       as dead surfaces. */
    const answers = differs(down) || differs(press) || !!opened;
    /* "answers" alone does not say what answered. Naming the moved fields is what tells a
       card that only darkens its border from one that lifts, scales its picture and lights its
       zoom chip — and a press that changes nothing but the H flag is a sticky hover, not feedback. */
    const PARTS = ["hover", "active", "transform", "shadow", "filter", "border", "inner", "zoom", "picture", "plate", "press", "clock"];
    const moved = (v) => {
      if (!differs(v)) return "";
      const a = String(t.rest).split("|"), b = String(v).split("|"), got = [];
      for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) got.push((PARTS[i] || i) + ":" + a[i] + "→" + b[i]);
      return got.join(" ");
    };
    const modal = await openModals();
    const lost = lifted === "gone" || after === "gone";
    /* A release that never went quiet cannot be graded in either direction: if the element still
       has a clock running after 2.6s, borrowing its in-flight frame would read a latch that is
       not there or clear one that is. Say "unk" and show the run again. */
    /* The two flags are what the engine matched, not what it painted: Blink keeps :hover lit after
       a tap even once the sheet has taken every visible change back. Grading a latch on those alone
       would call a fixed surface broken, so only fields 2+ can hold — and a run that leaves nothing
       but the flag behind reads "flag-only", which is the pass this sweep is looking for. */
    const vis = (v) => String(v).split("|").slice(2, 11).join("|");
    const differsVisual = (v) => typeof v === "string" && v !== "gone" && v !== "n/a" && vis(v) !== vis(t.rest);
    /* Which clock the card is running, and who lit it. `is-view` comes from js/scroll.js the moment
       the card scrolls into sight — the probe's own scrollIntoView is what triggers it — so a picture
       that will not settle while carrying that class is playing the phone's intended clip, not
       holding a hover rule the sheet no longer gives a touch device. Grade it "intent", not "unk". */
    const clockOf = (v) => String(v).split("|")[11] || "";
    const inViewLoop = (v) => /\/view$/.test(clockOf(v)) && /^bh-(clip|scrub)/.test(clockOf(v));
    const grade = (v, calm) => !calm ? (inViewLoop(v) ? "intent" : "?")
      : differsVisual(v) ? "yes" : differs(v) ? "flag" : "no";
    const holdA = grade(lifted, calmA), holdB = PHONE ? grade(after, calmB) : holdA;
    const holds = holdA === "yes" || holdB === "yes" ? "yes"
      : holdA === "?" || holdB === "?" ? "unk"
      : holdA === "intent" || holdB === "intent" ? "in-view-loop"
      : holdA === "flag" || holdB === "flag" ? "flag-only" : "no";
    const tail = (v, calm, tag) => !calm
      ? ` ${tag}=unsettled${clockOf(v) ? "[clock " + clockOf(v) + "]" : ""}`
      : moved(v) ? ` ${tag}[` + moved(v) + "]" : "";
    hits.push(`${sel} touch=${answers ? "answers" : "silent"} holds=${holds}` +
      (t.restCalm ? "" : " base=moving") + (lost ? " probe=lost" : "") +
      (moved(down) ? " down[" + moved(down) + "]" : "") +
      (moved(press) ? " press[" + moved(press) + "]" : "") +
      tail(lifted, calmA, "upA") + tail(after, calmB, "upB") +
      (opened ? " dialog=" + opened : "") +
      (modal ? " modal-still-open=" + modal : "") + (PHONE ? "" : ` mouse=${differs(hover) ? "answers" : "silent"}` +
        (moved(hover) ? "[" + moved(hover) + "]" : "")));
    await closeIfModal();
    await clearTarget();
  }
  return { hits, skips };
}

/* Which dialogs are actually painted right now. Two rails hide a lightbox and the first pass of
   this rig only knew one: <dialog> carries element.open, but the site's own .modal is a plain div
   whose visibility comes from a class (css/style.css:8-9 `.modal{display:none}` /
   `.modal.open{display:grid}`, driven by js/portfolio.js:56 `modal.classList.add("open")`). A
   selector of `.modal[open], dialog[open]` therefore never saw #shot-modal, so every target pressed
   AFTER a gallery card was measured through an open full-screen backdrop — which is the whole of
   index's `.shot touch=silent`, and the reason three later surfaces filed as "covered by
   img#shot-modal-img". Read what paints, not what attribute the element type happens to carry. */
async function openModals() {
  return String(await ev(`(function(){
    var got = [];
    [].forEach.call(document.querySelectorAll(".modal, dialog, [role=dialog]"), function (m) {
      var c = getComputedStyle(m);
      if (c.display === "none" || c.visibility === "hidden" || c.opacity === "0") return;
      if (m.hidden) return;
      got.push(m.id || (typeof m.className === "string" && m.className.trim()
        ? m.className.trim().split(/\\s+/)[0] : m.tagName.toLowerCase()));
    });
    return got.join(",");
  })()`));
}

async function closeIfModal() {
  const closed = await openModals();
  await ev(`(function(){
    var probe = document.querySelector("[data-fxprobe]");
    [].forEach.call(document.querySelectorAll(".modal, dialog, [role=dialog]"), function (m) {
      var c = getComputedStyle(m);
      if (c.display === "none" || c.visibility === "hidden" || m.hidden) return;
      /* [data-close-shot] is what index.html:1210's backdrop carries; without it in the list the
         only control found was the WhatsApp share link, which navigates the tab away from the rig. */
      var x = m.querySelector("[data-close-shot], [data-close], .modal__close, .modal__x, button:not([href])");
      if (x) x.click();
      else { m.classList.remove("open"); if (typeof m.close === "function") m.close(); }
    });
    /* js/portfolio.js:70 parks body{overflow:hidden} while a lightbox is up. Left in place the next
       target's rect is measured on a locked page. */
    var still = [].some.call(document.querySelectorAll(".modal, dialog, [role=dialog]"), function (m) {
      return getComputedStyle(m).display !== "none" && !m.hidden;
    });
    if (!still && document.body.style.overflow === "hidden") document.body.style.overflow = "";
    /* portfolio.js hands focus back to the card that opened the dialog. That focus is this helper's
       doing, not the visitor's finger, so it must not read as a latch left behind by a tap. */
    if (probe && document.activeElement === probe) probe.blur();
    return "ok";
  })()`);
  await settle(250);
  return closed;
}

async function tapAnEffect() {
  /* The site scrolls itself in places (the pinned bands, the reveal driver), and a smooth scroll
     in flight means the rect was read at one y while the press lands at another. CDP drops an
     out-of-viewport press quietly rather than throwing, which is how the first pass of this rig
     "proved" five surfaces dead while never touching them. */
  const asked = await clearAsks();
  await ev(`window.__fxScroll = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = "auto"; "ok"`);
  /* Hold the tab still while the presses run. A capture-phase preventDefault on document fires
     before the browser takes the default action (following the href) and does not stop
     propagation, so the site's own handlers on the card — open the modal, start the clip — still
     run and the press styles still apply. Without it, one share button ends the whole stage. */
  await ev(`window.__fxNoNav = function (e) { e.preventDefault(); };
    document.addEventListener("click", window.__fxNoNav, true); "ok"`);
  const { hits, skips } = await pressTargets();
  await ev(`document.removeEventListener("click", window.__fxNoNav, true);
    document.documentElement.style.scrollBehavior = window.__fxScroll || ""; "ok"`);
  const press = await pressLines(hits, skips);
  return asked + "\n      " + press;
}

async function pressLines(hits, skips) {
  /* Keep the old one-line summary for the table: how many pressed surfaces answered a finger. */
  if (!hits.length) {
    const why = skips.length ? "none reachable · " + skips.join("  |  ") : "no pressable surface on page";
    await ev(`window.__tapFx = "0/0 pressed"; "ok"`);
    return why;
  }
  const answers = hits.filter((s) => s.includes("touch=answers")).length;
  await ev(`window.__tapFx = "${answers}/${hits.length} surfaces answer a finger"; "ok"`);
  return `answers ${answers}/${hits.length}` + (skips.length ? ` (${skips.length} unreachable)` : "") +
    " · " + hits.join("  |  ") + (skips.length ? "  |  unreachable: " + skips.join("  |  ") : "");
}

async function main() {
  let list = [];
  for (let i = 0; i < 160; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${dbgPort}/json/list`);
      if (r.ok) { list = await r.json(); if (list.some((t) => t.type === "page")) break; }
    } catch (e) { /* Chrome still booting */ }
    await sleep(250);
  }
  const page = list.find((t) => t.type === "page");
  if (!page) throw new Error("no page target; server said: " + serverLog.slice(0, 200));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  ws.onmessage = (ev2) => {
    const m = JSON.parse(ev2.data);
    if (m.id && pending.has(m.id)) {
      const w = pending.get(m.id); pending.delete(m.id);
      m.error ? w.reject(new Error(m.method + ": " + m.error.message)) : w.resolve(m.result);
    }
  };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("ws failed")); });

  await send("Page.enable");
  await send("Runtime.enable");
  if (PHONE) {
    await send("Emulation.setDeviceMetricsOverride",
      { width: W, height: H, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setEmulatedMedia", {
      media: "",
      features: [{ name: "hover", value: "none" }, { name: "pointer", value: "coarse" },
        { name: "update", value: "slow" }],
    });
    await send("Network.setUserAgentOverride", { userAgent: UA });
  } else {
    await send("Emulation.setDeviceMetricsOverride",
      { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setEmulatedMedia", {
      media: "", features: [{ name: "hover", value: "hover" }, { name: "pointer", value: "fine" }],
    });
  }

  console.log(`mode=${MODE} ${W}x${H} · engine=Blink ${PHONE ? "touch, hover:none, pointer:coarse, iPhone UA" : "mouse, hover:hover, pointer:fine"}`);
  /* A tap on target="_blank" would open a second page and every reading after it would come from
     whichever target this session is attached to. Refuse the window at the browser level. */
  await send("Page.setWindowOpenHandler", { action: "deny" }).catch(() => {});
  const rows = [];
  for (const key of PAGES) {
    const rel = PATHS[key] || `${key}.html`;
    await send("Page.navigate", { url: "about:blank" });
    await settle(150);
    await send("Page.navigate", { url: `http://127.0.0.1:${srvPort}/${rel}` });
    let ok = false;
    for (let i = 0; i < 90 && !ok; i++) {
      await sleep(150);
      /* "interactive" is not enough. Every effect driver is a deferred script (pinband.js,
         pstory.js, promo.js, nav.js all carry defer), so a poll that stops there measures a
         half-built page: the run reads "js-scroll js-nav", "no pinned band", "fx 9" and reports
         defects the site never had. Wait for the load event, which fires after deferred scripts. */
      ok = await ev(`document.readyState === "complete" && !!document.body`).catch(() => false);
    }
    if (!ok) { rows.push({ page: key, error: "never loaded" }); console.log(`-- ${key}: never loaded`); continue; }
    await ev(COUNTERS);
    await settle(1400);
    await scrollThrough();
    const tapped = await tapLayers();
    const press = await tapAnEffect();
    await measureTimeDriven();
    const m = await readout();
    m.page = key; m.rel = rel; m.tapNotes = tapped; m.pressDetail = press;
    rows.push(m);
    console.log(`\n=== ${key} (${rel}) ${m.env}`);
    for (const k of ["drivers", "mq", "fx", "pin", "pinfit", "capfit", "pstory", "pcap", "turn", "hold", "plate", "depth",
      "dots", "roll", "glass", "tst", "typed", "stat", "video", "reveal", "nav", "chat", "tap", "queue", "ox"]) {
      console.log(`  ${k.padEnd(7)} ${m[k]}`);
    }
    console.log(`  taps    ${tapped}`);
    for (const line of String(press).split("  |  ").filter(Boolean)) console.log(`    · ${line}`);
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `phonefx-${MODE}.json`), JSON.stringify(rows, null, 1));
  console.log(`\ndetail: ${join(OUT, `phonefx-${MODE}.json`)}`);
  await cleanup(0);
}

main().catch(async (e) => {
  console.log("rig failed: " + e.message);
  if (serverLog) console.log("server: " + serverLog.slice(0, 300));
  await cleanup(2);
});
