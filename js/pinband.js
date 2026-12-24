/*
  The pinned collection bands.

  Three bands — Customer experience, Portfolio and the website catalog — borrow the
  stage the process story already uses: the heading holds on one screenful while its
  cards turn past it, and the same diamond rail along the bottom names the page you are
  on. The cards themselves are untouched: the grid, the filters, the search box and
  click-to-order all keep working, because the only thing that moves is the window they
  are seen through.

  Everything is opt-in. The markup ships as a plain grid; this script builds the
  stage, and only over a band that has more than one page to show. A short window, a
  visitor who asked for less motion, a filtered set too small to fill a second page, and
  a visitor with scripting off all keep the plain grid. A phone gets the stage too, but
  spends less scroll per page than a wide screen does — see --pin-page-h in layout().

  Every band on this site says data-pin-dir="x" and turns sideways, which is how
  twilio.com's own pinned band moves: the heading holds still and the next page arrives
  from off the right edge of the screen. The axis stays an attribute rather than a law
  because a band whose page is a row of words, not one picture, would do better to lift
  its rows past the heading — and that route is still the default.

  A band that says data-pin-page="1" gives every picture its own turn of the stage —
  one card held on screen at a time, centred in the column, with its neighbours waiting
  in the bleed at either side. The page size is a number rather than a switch because a
  band can be asked for two to a page just as easily as for one.

  A band that says data-pin-auto keeps turning when nobody is scrolling it: the shelf
  travels right to left on its own clock, one picture at a time, and the visitor's own
  scroll takes the wheel back the moment they move. The stage, the turn and the rail are
  the same as they were — only the hand that moves the shelf changes.
*/
(() => {
  "use strict";
  const doc = document, root = doc.documentElement;
  const PAGE = 3;
  /* The narrowest frame trim() is allowed to leave a picture. css/style.css names it per
     width as --pin-floor: a phone cuts a picture narrower than a desktop will, because the
     alternative to the crop is the band standing aside and no story at all. */
  const FLOOR = 120;
  /* A self-turning band keeps its own clock. A picture gets a step to travel in and a
     hold to be read in; the last page holds longer, because the row is cut back to the
     first card instead of sliding the whole way back. The stage is asked for twice a
     second, which is far more often than a band turns and far less than it is drawn. */
  const BEAT = 200, STEP = 1600, LAST = 3200, IDLE = 1400;
  const GLIDE = "translate .8s var(--ease-out)";
  const GLIDE_MS = 800;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  /* A phone gets the stage too. The old gate asked for 900px of width because the band
     was built to show three cards at once, and three cards across a pocket is a stripe.
     Every band on this site turns one picture to a page now, and one picture centred in
     a column is exactly what a phone already does — the difference is that the stage
     makes the next one arrive from the side instead of falling below the last. What
     still keeps the plain grid is a window too short to stand a screenful in, a visitor
     who asked for less motion, and scripting turned off. */
  const room = matchMedia("(min-width:340px) and (min-height:520px)");
  /* The pointer hold is a mouse idea: a finger that taps a picture to order it is not
     asking the shelf to wait, and on a touch screen pointerenter fires on the tap and
     leaves no pointerleave behind, so a band that pauses for it stays paused until the
     visitor leaves the page. Only a device that can actually hover gets held. */
  const canHover = matchMedia("(hover: hover)");
  const navH = () => parseFloat(root.style.getPropertyValue("--nav-h")) || 72;
  /* How much of the screen the bottom queue charges the stage. Only a phone asks the stage
     to pay: --rail-h is named inside that media query, and it is the rail's payment and the
     body's padding that the number buys back. Where the notices lift over a lane of their
     own instead, they charge nothing, and a notice arriving changes nothing this band has
     to know about. */
  const charge = () => {
    const r = getComputedStyle(root);
    if (!(parseFloat(r.getPropertyValue("--rail-h")) || 0)) return 0;
    return parseFloat(r.getPropertyValue("--queue-h")) || 0;
  };
  /* Is this a screen that makes the stage pay for the bottom queue at all. A desk lifts the
     notices over a lane of their own and the stage is never asked for room, so its first
     answer is already the settled one and waiting for a second would cost a page that has
     not been laid out yet. A phone is the screen that pays — and pays while the notices are
     still arriving. */
  const paysQueue = () => !!(parseFloat(getComputedStyle(root).getPropertyValue("--rail-h")) || 0);
  /* The queue number this band owns: written the first time the band comes within a viewport
     of the reader and kept for the visit, and css/style.css spends it on the stage instead of
     the live one from then on. It is therefore the only number a stage can be sized against
     once and never again, which is what the owner asked for — and a band nobody has
     approached has no number yet, which -1 says. Same reading js/pstory.js has made since #580. */
  const locked = (band) => {
    const held = parseFloat(band.style.getPropertyValue("--queue-lock"));
    return held >= 0 ? held : -1;
  };
  /* …and what a settled queue is. The document finishing was the proxy this driver
     trusted, and on the live origin it lies: `load` fires while the only thing standing at
     the bottom of a phone is the chat bubble (71px of queue), the cookie bar lands 200ms
     later (268px) and the install pill after that (304px). An answer made at load is made
     for a screen that no longer exists two passes later, and the correction — the stage
     coming back down — passes a 390x656 body through an empty frame and bills 0.7773 of the
     layout-shift score for a band sitting 7,856px above a reader who never saw it. So the
     phone waits for the edge itself: a bottom queue that has not moved for SETTLE is the
     settled page, whenever that turns out to be. */
  const SETTLE = 700;
  let queueMoved = 0;
  addEventListener("queue-change", () => { queueMoved = performance.now(); }, { passive: true });
  const queueSettled = (moved, now, complete) => complete && (!moved || now - moved >= SETTLE);
  /* …and when a stage that is already standing may not be re-measured in front of the
     reader. A queue that grows takes room out of a band the visitor is inside, and the
     honest answer to that is to trim the picture and shorten the page — which is exactly
     the correction the owner asked to stop seeing. So a pass may only re-fit a standing
     stage once the band is out of sight, and it gets that permission back by itself, the
     same way an arrangement flip does: nothing else moved, only the notices did. */
  const stageFrozen = (decided, standing, inSight, roomSame, moved) =>
    decided && standing && inSight && roomSame && moved;
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const el = (t, c) => { const n = doc.createElement(t); n.className = c; return n; };
  /* The stone wears the first card's own name, and every card name is already a
     dictionary key because it is printed on the card. The rail costs no new words. */
  const name = (card) => {
    const t = card && (card.querySelector("h3") || card.querySelector(".chip"));
    return t ? t.textContent.trim() : "";
  };

  function Band(band) {
    this.band = band;
    this.block = band.querySelector(band.dataset.pin);
    if (!this.block) return;
    this.strip = band.dataset.pinCards ? this.block.querySelector(band.dataset.pinCards) : this.block;
    if (!this.strip) return;
    this.head = band.querySelector(".section__head");
    this.controls = (band.dataset.pinControls || "").split(",")
      .map((s) => s.trim()).filter(Boolean).map((s) => band.querySelector(s)).filter(Boolean);
    this.paged = false;
    this.decided = false;
    this.pending = undefined;
    /* The card whose picture costs the row its height, recorded by whichever axis measured it. */
    this.tall = null;
    this.reasker = 0;
    /* The room and the queue the last applied pass actually wrote geometry for. */
    this.shape = undefined;
    this.qc = undefined;
    this.index = -1;
    this.axis = band.dataset.pinDir === "x" ? "x" : "y";
    this.page = Math.max(1, parseInt(band.dataset.pinPage, 10) || PAGE);
    this.rtl = false;
    this.auto = band.hasAttribute("data-pin-auto");
    this.walk = 0;
    this.touched = 0;
    this.beat = 0;
    this.paused = false;
    this.lastY = scrollY;
    this.build();
    this.watch();
  }

  /* The stage is assembled out of nodes that already exist, in the order the band
     already reads: heading, controls, whatever the band sold a place above the shelf,
     one page of cards, rail. Whatever the band still has below the fold — the order
     button, the empty notice — stays where it was, and the pin takes the place of the
     block that moved. */
  Band.prototype.build = function () {
    const anchor = this.band.querySelector(":scope > .container") || this.block;
    this.pin = el("div", "pinband__pin");
    this.body = el("div", "pinband__body container");
    this.win = el("div", "pinband__window");
    this.rail = el("nav", "pstory__rail");
    this.run = el("div", "pinband__run");
    this.band.insertBefore(this.pin, anchor);
    this.band.insertBefore(this.run, this.pin.nextSibling);
    this.pin.appendChild(this.body);
    this.pin.appendChild(this.rail);
    if (this.head) this.body.appendChild(this.head);
    this.controls.forEach((c) => this.body.appendChild(c));
    /* A bought placement is sold a spot in this band's reading order, and the stage
       swallows the container it was sitting in. It comes up with everything else the
       stage holds, or the top of the shelf ends up printed after the tail of it. */
    [].slice.call(this.band.querySelectorAll(".container > .featured:not(.featured--mid)"))
      .forEach((slot) => this.body.appendChild(slot));
    this.body.appendChild(this.win);
    this.win.appendChild(this.block);
    this.band.classList.add("pinband");
    if (this.axis === "x") this.band.classList.add("pinband--x");
    if (this.page === 1) this.band.classList.add("pinband--one");
    this.rail.addEventListener("keydown", (e) => this.arrow(e));
  };

  /* The grid's own box is the only reliable signal that the card set changed: both
     the filters and the search hide cards, and a hidden card takes its row with it.

     Both observers are answered on the next frame rather than where they fire: one
     keystroke hides and shows a dozen cards, and a synchronous pass ran the whole
     layout once for the mutation and again for the size it left behind. A stage that
     is asked for twice in a frame is only ever rebuilt once. */
  Band.prototype.watch = function () {
    const relayout = () => this.ask();
    if (typeof ResizeObserver === "function") new ResizeObserver(relayout).observe(this.strip);
    new MutationObserver(relayout).observe(this.strip, { attributes: true, subtree: true, attributeFilter: ["hidden"] });
    /* The number this band is built against becomes the band's own the first time it comes
       within a viewport of the reader, and is never taken back except by a room that
       actually changed size (#580). Until then the band follows the page's queue like any
       other part of it, so asking early costs nothing; after, css/style.css spends the
       band's number instead of the live one and a notice landing cannot re-fit a picture
       somebody is standing in. Asking *ahead* of sight is the whole point: the frame a band
       becomes visible in is the last frame CSS will still spend the live queue on, and the
       event that moves it is not synced to the eye. A band that keeps a stale number lets
       the notices overlap it, which is the trade the stage already makes at the floor; a
       band that keeps a live one moves the picture. */
    let ahead = null;
    const arm = () => {
      if (ahead || typeof IntersectionObserver !== "function") return;
      ahead = new IntersectionObserver((rows) => {
        if (!rows.some((r) => r.isIntersecting)) return;
        ahead.disconnect();
        ahead = null;
        this.band.style.setProperty("--queue-lock", Math.round(charge()) + "px");
        /* The number is only worth taking if the band is sized to it: this fires a viewport
           ahead of sight, which is where a first answer that waited for one belongs (#582). */
        this.ask();
      }, { rootMargin: "0px 0px 100% 0px" });
      ahead.observe(this.band);
    };
    const unkeep = () => {
      if (ahead) return;
      this.band.style.removeProperty("--queue-lock");
      arm();
    };
    arm();
    let seen = this.pin.offsetHeight, owed = charge(), box = innerWidth + "x" + innerHeight, wide = innerWidth;
    const refill = (grown) => {
      /* Only a window that actually changed size is allowed to ask for its picture back: a
         pass that both took the height and gave it back would never settle. A queue that
         merely changed shape is not — handing the picture its natural height grows the card
         and slides whatever is printed along the bottom of it down the screen, which at
         390x844 on the home page measured 119px of movement and 0.088 of the shift score
         for a chat teaser arriving at the bottom edge. A stale cut reads as a picture
         cropped a little wider, and that is the lesser of the two. */
      seen = this.pin.offsetHeight;
      owed = charge();
      if (grown || this.belowReader()) this.strip.style.removeProperty("--pin-media-h");
      relayout();
    };
    addEventListener("resize", () => {
      const now = innerWidth + "x" + innerHeight;
      const grown = now !== box;
      /* A band gives up its number only for a different *room*. A phone's toolbar tucking
         away moves the height, and the svh the stage is built from already ignores it, while
         a rotation or a window dragged sideways is the question the reader is asking. */
      const rewider = innerWidth !== wide;
      wide = innerWidth;
      box = now;
      if (rewider) unkeep();
      refill(grown);
    }, { passive: true });
    /* The bottom of the screen belongs to a queue the page did not build — the install
       pill, the chat bubble, a notice that arrives a second after the stage is laid
       out — and on a phone the stage now stands on a screenful shorter than the whole
       window. When that edge moves, the picture is asked for back and the row is
       measured against the room the stage has now.

       Where the stage is never asked to pay the queue, neither number moves and a notice
       arriving changes nothing about this band. Asking anyway was not free: measured at
       1440x900 on the catalog, one pass fired by the consent bar lifted the window four
       pixels and moved the card's own text block sixty-seven, for 0.045 of the shift
       score and no visible reason. So the queue is only answered when the room the stage
       got out of it actually changed. */
    addEventListener("queue-change", () => {
      if (this.pin.offsetHeight === seen && charge() === owed) return;
      refill();
    });
    addEventListener("i18n-applied", relayout);
    if (this.auto) this.hold();
  };

  /* A pointer that lands on the picture or on the stones is a request to look at that
     page, so the clock waits until it leaves. It is held off the stage as a whole
     because the stage is a screenful tall and the window inside it is a row: a mouse
     parked by the heading would otherwise park the shelf with it, and the band would
     look dead rather than patient. A caret is taken anywhere in the stage — it is in a
     card's own button or in the search box, and neither should have the floor move
     under it. */
  Band.prototype.hold = function () {
    const stop = () => { this.paused = true; };
    const go = () => { this.paused = false; };
    if (canHover.matches) {
      [this.win, this.rail].forEach((n) => {
        n.addEventListener("pointerenter", stop);
        n.addEventListener("pointerleave", go);
        /* A pointer that is taken away mid-gesture — the browser moving to the
           compositor, a second finger arriving — never says goodbye on its way out. */
        n.addEventListener("pointercancel", go);
      });
    }
    this.pin.addEventListener("focusin", stop);
    this.pin.addEventListener("focusout", go);
  };

  Band.prototype.ask = function () {
    if (this.scheduled || !root.classList.contains("js-pinband")) return;
    this.scheduled = true;
    requestAnimationFrame(() => { this.scheduled = false; this.layout(); });
  };

  /* The band's own page size, unless that would leave one card alone on a whole screen
     — then the pages share the set out evenly and never go over the size asked for. A
     band turned to one card a page has no hole to fill, so the split is already even. */
  Band.prototype.pagesOf = function (total, n) {
    const each = Math.floor(total / n), extra = total % n, out = [];
    let at = 0;
    for (let i = 0; i < n; i++) {
      const size = each + (i < extra ? 1 : 0);
      out.push(this.cards.slice(at, at + size));
      at += size;
    }
    return out;
  };

  /* A short page leaves the last column of its row empty, so the page after it has to
     be told to start a new row instead of filling that hole. Cleared on every pass and
     whenever the stage is off, because an inline break would follow the card into the
     plain grid, where the columns are not three. */
  Band.prototype.breaks = function (list) {
    [].slice.call(this.strip.children).forEach((c) => { c.style.gridColumnStart = ""; });
    if (!list) return;
    for (let i = 1; i < list.length; i++) list[i][0].style.gridColumnStart = "1";
  };

  /* The stage is a flex column, so the window gets exactly whatever the heading, the
     controls, their margins, the gaps and the padding leave behind. Measured rather
     than guessed: a filter row with a bottom margin is the kind of thing a constant
     misses, and a window taller than the stage clips the heading off the top. */
  Band.prototype.spare = function () {
    const b = getComputedStyle(this.body);
    let used = parseFloat(b.paddingTop) + parseFloat(b.paddingBottom);
    let n = 0;
    for (const c of this.body.children) {
      const m = getComputedStyle(c);
      /* A slot nobody has bought, and a notice that only shows when the shelf is
         empty, take up no room; charging the stage for their margins would shrink the
         window to pay for a row of cards that is not there. */
      if (c === this.win || m.display === "none") continue;
      const r = c.getBoundingClientRect();
      used += r.height + parseFloat(m.marginTop) + parseFloat(m.marginBottom);
      n++;
    }
    return this.body.clientHeight - used - n * (parseFloat(b.rowGap) || parseFloat(b.gap) || 0);
  };

  /* What a picture gives when the row is `over` short of the room: the height it comes down
     to, and what the row still owes after giving it. Rounded down, so the picture always gives
     at least what the row asked for. Rounding to nearest handed back half a pixel often enough
     to matter: at 1440x900 on two pixels the shelf's row was 548 against 516.5 of room, the
     flyer gave up 522 -> 491 where 490.5 was asked, and the half pixel left over was reported
     as a debt of one. The next pass measured a row 517 tall against the same room, could not
     give a fraction of a pixel, and called the stage impossible — so the whole pinned shelf
     fell back to the plain grid and the visitor saw a 241-pixel stamp instead of the
     490-pixel mat the same code had just measured out. A shortfall is a whole pixel or it is
     nothing. tests/pinband-trim.test.mjs runs this text rather than paraphrasing it. */
  const pay = (over, h, floor) => {
    if (over <= 0) return [h, 0];
    const next = Math.max(floor, Math.floor(h - over));
    return [next, Math.max(0, Math.round(over - Math.max(0, h - next)))];
  };

  /* The picture a card owns, which is the only part of it trim() can shorten. A card's own box
     cannot answer "who made this row" because the shelf aligns by stretch: every card is pulled
     to the height of the tallest neighbour and reports it. Measured on catalog.html at 390x844
     (2026-11-30), the four flyer cards stood 384 tall on their own and reported the 514 of the
     print-sample cards beside them, so picking the row-setter by box named a 273px picture as the
     debtor for a 138px shortfall the 380px mat next to it could have paid in full — and the stage
     was torn down for a debt that did not exist. Reading the same element trim() shrinks means the
     picker and the ledger can never disagree about which number was spent.

     The layout box of that element, not the painted one, because the number this returns is spent
     as a layout height (`--pin-media-h`, which css/style.css:2941 hands to `.media{height:}` and
     :4141 turns round into a mat width) while every card on a paged shelf also wears a rotateY that
     paints it 2.4-4.7% taller than it lays out. Billing a painted height against a layout shortfall
     took back less room than the row was charged for: the card ended 4-5px taller than the window
     clipping it before the lean's own growth was counted at all. tests/pinband-trim.test.mjs runs
     both readers. */
  const give = (c) => (c.querySelector(".media") || c).offsetHeight;

  /* How far a card has to be stood back so its own turn does not carry it past the clip. A turn of
     `deg` at a perspective of `persp` brings the near edge (w/2)·sin θ closer to the eye, and that
     stands the painted box 1/(1 − (w/2)·sin θ ÷ persp) taller than the box the row is laid out in.
     Standing back by the same fraction cancels it exactly, which is the reasoning css/style.css:3263
     gives for the desk's `--turn-fit:0.89` — a number picked by hand for a 620px card at twenty
     degrees, where this formula reports 0.893. Rounded down, so a stand-back can never be the thing
     that leaves a corner outside the window. */
  const standBack = (w, deg, persp) => {
    if (!deg || !persp) return 1;
    return Math.floor((1 - (w / 2) * Math.abs(Math.sin(deg * Math.PI / 180)) / persp) * 1000) / 1000;
  };

  /* The shortfall comes off the picture, which is the only part of a card free to
     shrink without losing a word. Measured off the card that made the row its height and
     handed to CSS as one number, so a band whose picture fills its card (the experience rail)
     trims its card instead of its frame. Only ever set while the row overflows: the
     shortened row then fits, the pass asks for nothing more, and the observer that the
     change itself wakes finds nothing left to change. Growing back is a deliberate
     non-event — a stale cut reads as a slightly wider crop, while a value that traded
     places with its own effect on the row would never settle. */
  Band.prototype.trim = function (over) {
    const card = this.tall || this.cards[0];
    const h = card ? give(card) : 0;
    const floor = parseFloat(getComputedStyle(this.band).getPropertyValue("--pin-floor")) || FLOOR;
    /* Asking the first card instead of the row's own tall card is what killed the catalog's
       shelf on a phone: 35 items mixing portrait and landscape mats, so the picture costing
       the row its 514px stood at 380 while cards[0] held 273 — 138px of shortfall against a
       picture that could give 138 was booked as a 15px debt, and the stage was torn down. */
    const gave = pay(over, h, floor);
    if (gave[0] !== h) this.strip.style.setProperty("--pin-media-h", gave[0] + "px");
    /* Whatever the picture could not give up is the row's own debt, and a debt the picture
       cannot pay is a page that cannot be shown whole. */
    return gave[1];
  };

  /* How far the window has to reach past the container to touch both edges of the
     screen. Read off the container, which the window's own margins never move, and
     published as one number the CSS spends on both sides — 50vw is the guess this
     avoids, because the scrollbar belongs to the viewport and not to the column. */
  Band.prototype.bleed = function () {
    const c = this.band.querySelector(":scope > .container");
    if (!c) return;
    const r = c.getBoundingClientRect();
    const g = parseFloat(getComputedStyle(c).paddingLeft) || 0;
    const reach = Math.min(r.left + g, innerWidth - (r.right - g));
    this.win.style.setProperty("--pin-bleed", Math.max(0, Math.round(reach)) + "px");
  };

  /* Sideways: the track is one unbroken row, so a card takes an exact share of the
     window's own content column and a page begins wherever its first card does. The
     share is measured in pixels rather than left as a percentage because the track is
     as wide as its content — a third of that would be three screens of card. Every
     page is sized to the widest one, so the last short page simply ends early instead
     of stretching its two cards across the whole stage.

     A band showing one card to a page sizes it to the band's own --pin-one-w rather
     than to the whole column, and parks it in the middle: the card is then held where
     the eye already is, and the next picture waits in the bleed at the edge instead of
     arriving out of a hard cut. */
  Band.prototype.row = function () {
    const w = getComputedStyle(this.win);
    const gap = parseFloat(getComputedStyle(this.strip).columnGap) || 0;
    const avail = this.win.clientWidth - (parseFloat(w.paddingLeft) || 0) - (parseFloat(w.paddingRight) || 0);
    const one = this.page === 1;
    const cap = one ? parseFloat(getComputedStyle(this.band).getPropertyValue("--pin-one-w")) || 0 : 0;
    const wide = one ? 1 : this.groups.reduce((m, g) => Math.max(m, g.length), 1);
    const basis = one ? Math.min(avail, cap || avail) : (avail - (wide - 1) * gap) / wide;
    this.cards.forEach((c) => { c.style.flexBasis = basis + "px"; });
    /* The track is told how long it is, in pixels, rather than left to size itself to
       its content. A WebKit row resolves that max-content off the picture — a 16/9 frame
       with a measured height hands back a card 186 wide when the row asked for 342 — and
       an engine that shrinks what it cannot fit does the same damage from the other end.
       One number from this function settles both: the row is as long as the cards it
       holds, and no engine has anything left to decide. */
    const count = this.cards.length;
    this.strip.style.width = Math.ceil(count * basis + Math.max(0, count - 1) * gap) + "px";
    this.rtl = getComputedStyle(this.strip).direction === "rtl";
    /* Every box this pass needs is asked for once, after every write it makes: a shelf of
       thirty cards read thirty times, and a read that follows a write is the page being
       rebuilt to answer it. */
    const s = this.strip.getBoundingClientRect();
    /* A page is parked centred on the card it actually shows, not on the widest one the
       shelf holds: a portrait picture's card is clamped to --pin-tall-w, and an offset
       taken from the uniform basis leaves it standing half of the freed column off the
       near side. The width is read from the two numbers the CSS promises rather than from
       the card's own box, because this pass is the one that writes the height the mat is
       cut to — measure the card here and you measure it before its own picture has been
       given its size, which is the page parked 73px off centre. The selector is the one
       the clamp is written with, so the two cannot disagree about which cards clamp. */
    /* An engine that drops the :has() rule never clamps the card, so it must not be given
       a centring computed as though it had. */
    const tall = one && CSS.supports("selector(:has(*))")
      ? parseFloat(getComputedStyle(this.band).getPropertyValue("--pin-tall-w")) || 0 : 0;
    this.at = this.groups.map((g) => {
      const c = g[0];
      const hold = one ? (tall && c.querySelector(":scope > .media[data-art='tall']") ? Math.min(basis, tall) : basis) : 0;
      return Math.round(this.lead(c, s) - (one ? (avail - hold) / 2 : 0));
    });
    /* The card that sets the row's height is the card whose picture the shortfall is asked of
       (trim()), so the two must agree on which card that is. Named here, at the end, because
       this is the pass that knows the basis every card is now laid out on. The height the stage
       is measured against stays the real box — a stretched card genuinely occupies it — while
       the debtor is chosen by the picture alone. */
    let high = 0;
    let owed = 0;
    this.tall = this.cards[0];
    /* Each card is then stood back by its own turn. The tokens are read from a card the rule leans,
       because that is the element both the desk's twenty degrees and the phone's eight are declared
       on (css/style.css:3272, :3486) — a band-level read would see the root's defaults and never the
       override. Reads and writes are kept apart the way every other pass in this file keeps them:
       thirty cards written one after another, each followed by a measurement, is thirty times the
       page being rebuilt to answer the question. */
    /* The scale being compared against has to be the stylesheet's own, so this driver's last answer
       is taken off the card before the tokens are read: pinband is the only inline writer of
       --turn-fit, and a second pass that read its own 0.976 back as `chose` finds 0.976 < 0.976
       false, strips the property, and hands the clip its corner again — measured at 390px on
       index.html, where #portfolio came out of a re-layout at fit=1 and lost 4px top and bottom
       while #customer-experience, which had had one pass fewer, stood clean. */
    const probe = this.cards[0];
    if (probe) probe.style.removeProperty("--turn-fit");
    const first = probe ? getComputedStyle(probe) : null;
    const deg = first ? Math.abs(parseFloat(first.getPropertyValue("--turn-deg"))) || 0 : 0;
    const persp = first ? parseFloat(first.getPropertyValue("--turn-persp")) || 0 : 0;
    const chose = first ? parseFloat(first.getPropertyValue("--turn-fit")) || 1 : 1;
    const leans = [];
    this.cards.forEach((c) => {
      if (c.offsetHeight > high) high = c.offsetHeight;
      const h = give(c);
      if (h > owed) { owed = h; this.tall = c; }
      leans.push(standBack(c.offsetWidth, deg, persp));
    });
    this.cards.forEach((c, i) => {
      /* Only ever tighter than the stylesheet's own number: a desk shelf leans twenty degrees and is
         already stood back to 0.89, tighter than its own 0.893 needs, and must leave this pass exactly
         as it entered it. */
      if (leans[i] < chose) c.style.setProperty("--turn-fit", leans[i]);
      else c.style.removeProperty("--turn-fit");
    });
    return high;
  };

  /* How far the card that leads a page sits inside the track, counted from the edge the
     row reads from. A raw offsetLeft is wrong on half the page: a right-to-left row numbers
     its cards backwards from the far edge, and the pan it produces pulls the shelf clean
     off the stage — so the number is mirrored from the track's own width when the row runs
     backwards. The rects are the fallback, and they carry a cost the layout box does not:
     every card in this shelf wears a 3D turn, and a rotateY moves a card's painted box
     without moving the place the shelf pans from. Measured at 1440x900 on a two-pixel Mac,
     that difference is 14px on a 900-wide card and 73px on a 620 one — the page parked
     off-centre by exactly half of it, because the centring spends that number twice.
     The track is `position:relative` for this axis, so the layout box is available; the
     rect pair is only for an engine or a band where it is not. */
  Band.prototype.lead = function (card, s) {
    if (card.offsetParent === this.strip) {
      return this.rtl
        ? this.strip.offsetWidth - card.offsetWidth - card.offsetLeft
        : card.offsetLeft;
    }
    const r = card.getBoundingClientRect();
    return this.rtl ? s.right - r.right : r.left - s.left;
  };

  /* Upright: the pages are rows of the same grid, stacked, and the window shows one
     row at a time. */
  Band.prototype.stack = function () {
    this.at = [];
    let h = 0;
    this.tall = this.cards[0];
    for (let i = 0; i < this.groups.length; i++) {
      const row = this.groups[i];
      const top = row[0].offsetTop;
      let bottom = 0;
      let holder = row[0];
      let owed = 0;
      /* The row is measured to the lowest card that reaches it, but the card held back for trim()
         is the one carrying the most picture — same rule the sideways axis follows, for the same
         reason: a wrapped row stretches every card in it to one box, so the box cannot say which
         card to bill. */
      row.forEach((c) => {
        const end = c.offsetTop + c.offsetHeight;
        if (end > bottom) bottom = end;
        const g = give(c);
        if (g > owed) { owed = g; holder = c; }
      });
      this.at.push(top);
      if (bottom - top > h) { h = bottom - top; this.tall = holder; }
    }
    return h;
  };

  /* Giving the cards back their plain style means giving the track back its own place
     too: a shelf left panned two screens to the left would follow the grid onto a phone,
     where it has no window to travel inside. */
  Band.prototype.uncard = function () {
    [].slice.call(this.strip.children).forEach((c) => {
      c.style.flexBasis = "";
      c.style.removeProperty("--turn-fit");
    });
    this.strip.style.width = "";
    this.strip.style.translate = "";
    this.strip.style.transition = "";
  };

  /* A band the window cannot hold whole is no use to anybody: the cards go back to the
     plain grid, every clamp this driver wrote comes off, and a visitor standing inside a
     run that no longer exists is put back at the band's top rather than left in the air. */
  Band.prototype.standAside = function (wasRun, inside, anchor) {
    this.setPaged(false);
    /* Named on the grid itself, and only here: a band that has not decided yet looks exactly
       like a band that has decided to stand aside, and the stylesheet must not re-arrange
       cards out from under the measurement that is still deciding. */
    this.strip.classList.add("pinband--plain");
    this.breaks();
    this.uncard();
    this.win.style.height = "";
    this.strip.style.removeProperty("--pin-media-h");
    this.tall = null;
    if (wasRun && inside) scrollTo({top: anchor, behavior: "auto"});
  };

  /* The one place an arrangement swap cannot be felt. A stage and a plain grid are nowhere
     near the same height, so the swap rewrites the document under everyone: measured at
     390x844 on the home page, the Customer experience band was allowed to stand aside after
     the reader had scrolled past it and the section they had reached jumped a whole screen —
     a shift of 1.0, worse than the 0.62 the first pass was meant to cure. Only a band that
     still lies below the viewport can change its shape, because everything it moves is off
     the screen. A band the reader is standing in, or has left behind, keeps its shape. */
  Band.prototype.belowReader = function () {
    return this.band.getBoundingClientRect().top >= innerHeight;
  };

  /* …and a band the reader is on their way to is not a band they cannot see. This site
     scrolls smoothly, so a link into a band is a walk: the browser animates the target down
     the screen and re-reads its position every frame. Until it arrives the reader is at the
     top, so `belowReader` calls a band they have aimed at invisible and the swap goes ahead
     anyway — measured at 390x844 on a throttled pipe for catalog.html#featured, the boot pass
     stood the shelf up (document 23,160px), the load pass then found the cookie and chat bars
     that had appeared in the meantime, judged the stage impossible and took it back down
     (11,509px). The walk re-read that difference: 0.69 of the visible screen went under a
     reader who had aimed at a section and was still travelling to it.

     An already-placed arrangement is what this bars, not a first answer: a band that has not
     decided yet has nothing to overturn, and holding its first placement back costs a desk
     the stage it was asked for — measured at 1440x900, catalog.html#featured and
     index.html#portfolio both ended the walk on the plain grid. The debt books itself as
     usual, and pays when the band next lies out of sight. */
  Band.prototype.awaitingArrival = function () {
    if (!this.decided) return false;
    let id = "";
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return false; }
    if (!id) return false;
    const target = doc.getElementById(id);
    if (!target || !this.band.contains(target)) return false;
    return target.getBoundingClientRect().top > innerHeight;
  };

  /* A phone's first answer is held until the bottom queue has settled (see SETTLE above),
     because the room a stage has is a moving number while the notices are arriving —
     measured at 390x844: 71px of queue at load, 304px once the cookie bar and the install
     pill had both landed. A guess given early is a guess a visitor either watches being
     corrected or, if they never scroll that far, pays for in the score anyway. A desk, which
     charges its stage nothing, is not asked to wait. */
  Band.prototype.awaitingQueue = function () {
    if (this.decided || !paysQueue()) return false;
    if (!queueSettled(queueMoved, performance.now(), document.readyState === "complete")) {
      this.reask();
      return true;
    }
    return false;
  };

  /* The settle window is a guess about how long the notices take to arrive, and on the live
     origin at 390x844 it lost that guess: the queue sat quiet at 68px for the whole window,
     the band answered, and the cookie bar and the install pill landed together afterwards and
     charged 304px (#582). This hold is not a guess. A stage is sized against the number the
     sheet will spend for that band from then on, so a band that has no number yet is not asked
     for an answer — and the number arrives a viewport before the band does, which is exactly
     where the owner's law puts it: sized once, before it is ever visible, never re-sized.
     Nothing re-asks here: it is the scroll that reaches the band which fires the observer, and
     where an engine has no observer no number can ever arrive, so the band answers as before. */
  Band.prototype.awaitingLock = function () {
    if (this.decided || !paysQueue()) return false;
    if (typeof IntersectionObserver !== "function") return false;
    return locked(this.band) < 0;
  };

  /* A hold that nothing ends is a hang: the band would stay undecided until the reader did
     something, and the debt would only be paid on a scroll path they may never take. Every
     notice that arrives re-arms the window through `queue-change`, so the window itself is
     what sets the alarm — an unanswered event must still end with one settled answer. */
  Band.prototype.reask = function () {
    if (this.reasker || document.readyState !== "complete") return;
    const left = SETTLE - (performance.now() - queueMoved);
    this.reasker = setTimeout(() => { this.reasker = 0; this.ask(); }, left > 0 ? left : SETTLE);
  };

  Band.prototype.layout = function () {
    this.release();
    const wasRun = this.run.offsetHeight, wasIndex = this.index;
    const wasMedia = this.strip.style.getPropertyValue("--pin-media-h");
    const anchor = this.top(), inside = scrollY >= anchor - 2 && scrollY <= anchor + wasRun + 2;
    this.cards = [].slice.call(this.strip.children).filter((c) => c.nodeType === 1 && !c.hidden);
    /* A filter or a hidden item can take the row-setter off the shelf between passes, so the
       card held from the last one is worth nothing to this measurement. */
    this.tall = null;
    const n = Math.ceil(this.cards.length / this.page);
    /* The one number that says whether this band is still being asked the same question:
       the room a stage has is a product of the window, the card set, the page size and,
       on a phone, the notices at the bottom of the screen — and nothing else may overturn
       a measured decision until one of those moves. The notices are kept apart from the
       rest, because they are the one term that can move while a reader is standing in the
       answer, and a stage they moved has to wait rather than be corrected on screen. */
    const shape = innerWidth + "x" + innerHeight + "/" + this.cards.length + "/" + this.page;
    const own = locked(this.band);
    const owed = own >= 0 ? own : charge();
    const ctx = shape + "/" + owed;
    if (ctx !== this.ctx) { this.ctx = ctx; this.aside = false; }
    if (this.aside) return;
    /* Only a band the reader cannot see may change its shape, and a band is out of sight two
       ways: it lies below the viewport and nobody is heading for it, or the page opened at
       the top and every band is still ahead of the reader, where the first answer costs
       nothing. Two things take that permission back: a walk that has not landed yet
       (`awaitingArrival`), and, on a phone whose queue is still arriving, a first answer that
       has not been settled yet (`awaitingQueue`) or has no queue number of its own to size
       against yet (`awaitingLock`). Either one's debt is paid by `follow`, the next time the
       band lies out of sight for real — and a held first answer is paid by `reask`, which asks
       again once the queue has been quiet long enough to be the page's last word, and by the
       observer that hands the band its number. */
    const below = !this.awaitingArrival() && !this.awaitingQueue() && !this.awaitingLock() &&
      (this.belowReader() || (!this.decided && scrollY === 0));
    if (this.paged !== (n >= 2) && !below) {
      this.pending = n >= 2;
      return;
    }
    /* A notice arriving or leaving is the one change the reader is not owed an answer to
       while they are standing in the stage. Measured at 390x844 inside the Customer
       experience band, the quote card landing moved the queue 228px -> 509px: the room fell
       653px -> 439px, this pass trimmed the picture and shortened the page under a visitor
       who was reading it, and Chrome billed 0.6645 of the layout-shift score for the
       correction. The band keeps the numbers it was built on until it lies out of sight,
       and pays the debt from the scroll path like every other held answer. */
    if (stageFrozen(this.decided, this.paged, !below, shape === this.shape, owed !== this.qc)) {
      this.pending = false;
      return;
    }
    this.setPaged(n > 1);
    if (n < 2) {
      this.decided = true;
      this.pending = undefined;
      this.standAside(wasRun, inside, anchor);
      return;
    }
    this.pages = n;
    this.groups = this.pagesOf(this.cards.length, n);
    let h;
    if (this.axis === "x") {
      this.breaks();
      this.bleed();
      h = this.row();
    } else {
      /* A row starts wherever its own first card says it does, so a two-line title in
         one card cannot push the next page half a row out of the window. */
      this.breaks(this.groups);
      h = this.stack();
    }
    /* The window is one row tall: any taller and the next page leaks in under the
       current one, which is not a turn, it is a stack. When the stage is shorter than
       the row, the picture gives up the difference — a card cut through its own price
       line is a worse trade than a slightly wider crop. Setting the cut only while the
       row overflows keeps the pass converging: the shortened row fits, and a value that
       does not change the layout schedules no second pass. */
    const room = this.spare();
    const cut = this.trim(h - room);
    /* And if the picture gives up everything it is allowed to and the row still does not
       stand, the stage is not cramped, it is impossible: a 1024x600 window and a phone
       holding five hundred pixels of notices both leave less screen than one card needs.
       What the band does about it is not to show the card cut through its own words — it
       is to stop pretending and lay the set out as the plain grid the rest of the site
       uses, where every card is whole and the notices just keep the bottom. The answer is
       re-asked whenever the window, the set or the queue moves. */
    if (cut > 0) {
      /* The debt only shows up on a pass that measured the shortfall — and a pass that
         measured it with the reader anywhere but below the band has no right to answer it
         by tearing the stage down. The picture is put back exactly as the last applied pass
         left it, so this pass changed nothing anybody can see. */
      if (this.decided && !below) {
        if (wasMedia) this.strip.style.setProperty("--pin-media-h", wasMedia);
        else this.strip.style.removeProperty("--pin-media-h");
        this.pending = false;
        return;
      }
      this.aside = true;
      this.decided = true;
      this.pending = undefined;
      this.standAside(wasRun, inside, anchor);
      return;
    }
    this.decided = true;
    this.pending = undefined;
    const page = Math.max(200, Math.min(h, room));
    this.win.style.height = page + "px";
    /* On a phone the stage is a whole screenful tall while a single card may be only
       half of it, and a page of scroll that is mostly air is a page the visitor has to
       drag their thumb through for nothing. The page's own measured height is handed to
       CSS so the narrow layout can spend that — plus a little air to read in — per page
       instead of a screen. Wide screens ignore the number and keep the screenful. */
    this.run.style.setProperty("--pin-page-h", Math.round(page + Math.min(120, page * 0.3)) + "px");
    /* Every extra page buys one more screenful of scroll, at the rate the process
       story already turns. The count is handed to CSS rather than multiplied out
       here, because --nav-h shrinks while the header condenses and the stage grows
       with it — a run measured at the top would be short by the end of the scroll. */
    this.run.style.setProperty("--pin-pages", String(n - 1));
    /* From here the stage is standing on these measurements, so they are the ones the next
       pass has to be able to say it did not move. Recorded only where geometry was really
       written: a deferred pass measured nothing and may not claim it did. */
    this.shape = shape;
    this.qc = owed;
    /* Everything above wrote the page's own geometry, so the hold is dropped and the
       next read pays for the stage as it now stands. */
    this.release();
    this.stamp();
    this.index = -1;
    this.follow();
    /* A filter that changes the page count changes how far this band runs, and the
       document grows or shrinks under the visitor's feet while the stage is on screen.
       Put the stage back where it was and hand it the page it was showing. */
    if (wasRun && wasRun !== this.run.offsetHeight && inside) {
      const i = Math.max(0, Math.min(wasIndex < 0 ? 0 : wasIndex, n - 1));
      scrollTo({top: this.top() + (n > 1 ? (i / (n - 1)) * this.span() : 0), behavior: "auto"});
      this.index = -1;
      this.follow();
    }
  };

  Band.prototype.stamp = function () {
    const title = this.band.querySelector("h2");
    if (title) this.rail.setAttribute("aria-label", title.textContent.trim());
    const names = this.groups.map((g, i) => name(g[0]) || String(i + 1));
    /* A filtered set can keep the same page count and change every card, so the count
       alone cannot say whether the stones still read true. */
    if (this.rail.childElementCount === names.length && names.join("|") === this.keys) return;
    this.keys = names.join("|");
    this.rail.textContent = "";
    for (let i = 0; i < names.length; i++) {
      const b = el("button", "pstory__step");
      b.type = "button";
      const label = el("span", "pstory__step-label");
      label.textContent = names[i];
      const stone = el("span", "pstory__diamond");
      const face = el("span", "pstory__diamond-in");
      const icon = el("span", "pstory__icon");
      icon.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
        'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M9 5l7 7-7 7"/></svg>';
      face.appendChild(icon);
      stone.appendChild(face);
      b.appendChild(label);
      b.appendChild(stone);
      b.setAttribute("aria-label", label.textContent);
      b.addEventListener("click", () => this.goTo(i));
      this.rail.appendChild(b);
    }
    this.steps = [].slice.call(this.rail.children);
  };

  /* The track is pulled back by exactly how far its own page sits inside it. Upright
   * that is always a pull upward; sideways the sign belongs to the row, because a
   * right-to-left shelf has to be pushed the other way to bring its next page in. */
  Band.prototype.place = function (v) {
    this.strip.style.translate = this.axis === "x"
      ? (this.rtl ? v : -v) + "px 0" : "0 " + (-v) + "px";
  };

  /* A page coordinate is a place in the row, not a switch. Given the fraction the wheel has
     travelled, the shelf stands between the two pages it is passing: that is the difference
     between a stage that answers the scroll and one that holds its picture dead still for a
     whole viewport and then teleports it, which is what a visitor calls "the scrolling
     freezes". One instrument walked over both builds with the same settings
     (tools/pandead679.mjs --div=26, judging only the stuck length): the live portfolio shelf
     spent 45% of its pinned length painting no track motion at 1440x900 and 45% at 390x844 —
     .exp 52/47%, the engineering grid 21/23%, catalog 4% — while this build spends none of it. */
  Band.prototype.pull = function (p) {
    const at = this.at;
    if (!at || !at.length) return;
    /* The wheel is the animation, so nothing else may be. An empty inline value is NOT the way to
       say that: css/style.css arms `transition: translate .55s` on exactly these strips
       (.pinband--paged .pinband__window .shots/.cards/.exp__items), so clearing the inline style
       hands the shelf straight back to it and the track spends half a second chasing every frame —
       it keeps sliding after the wheel has stopped. `none` has to be written. */
    this.strip.style.transition = "none";
    if (at.length < 2) { this.place(at[0]); return; }
    const f = p < 0 ? 0 : p > at.length - 1 ? at.length - 1 : p;
    const k = Math.floor(f);
    const j = k >= at.length - 1 ? at.length - 1 : k + 1;
    this.place(at[k] + (at[j] - at[k]) * (f - k));
  };

  Band.prototype.set = function (i, glide) {
    if (i === this.index || !this.steps) return;
    this.index = i;
    /* The page the clock hands over travels; the page the wheel hands over is held
       exactly where the scroll put it, so a scrub stays tight. The glide is written on
       the same pass that moves the shelf, and taken back off it the moment the scroll
       takes the wheel, because a shelf that lags half a second behind the wheel is a
       shelf that never catches up. */
    this.strip.style.transition = glide ? GLIDE : "";
    if (glide) this.cutAt = Date.now();
    this.place(this.at[i] || 0);
    for (let k = 0; k < this.steps.length; k++) {
      const on = k === i;
      this.steps[k].dataset.active = on ? "true" : "false";
      if (on) this.steps[k].setAttribute("aria-current", "step");
      else this.steps[k].removeAttribute("aria-current");
    }
    /* A card clipped out of the window is also out of the tab order: invisible but
     * landable is a trap for the keyboard. */
    if ("inert" in HTMLElement.prototype) {
      for (let p = 0; p < this.groups.length; p++) {
        for (let k = 0; k < this.groups[p].length; k++) this.groups[p][k].inert = p !== i;
      }
    }
  };

  /* The pin is sticky, so once it is stuck its own rect has stopped telling the
     story — it sits at --nav-h for the whole scroll. The run is the sibling that
     keeps moving, and the stage began exactly one stage-height above where the run
     starts, so the run is what the progress has to be read off.

     The run's place in the document is a number that only changes when the document
     is re-laid-out, and four bands asked for it twice every frame. Held for a quarter
     second instead: a picture arriving above the stage, a filter that changes the
     card count, or a window that changes size all drop the hold, and the header's own
     condense is never part of it — --nav-h is added at the end, so the stage keeps up
     with the nav without re-reading the document. */
  Band.prototype.anchor = function () {
    if (this.held === undefined || Date.now() - this.held > 250) {
      this.held = Date.now();
      this.abs = this.run.getBoundingClientRect().top + scrollY - this.pin.offsetHeight;
      this.runH = this.run.offsetHeight;
    }
    return this.abs;
  };

  Band.prototype.release = function () { this.held = undefined; };

  Band.prototype.top = function () {
    return this.anchor() - navH();
  };

  Band.prototype.span = function () {
    this.anchor();
    return this.runH || 1;
  };

  Band.prototype.follow = function () {
    /* The scroll is the only thing that says the band has come back below the reader, so
       it is what pays an arrangement debt. A quarter of a second is the same hold the
       anchor already keeps, which leaves an ordinary frame free of extra reads. */
    if (this.pending !== undefined && Date.now() - (this.paidAt || 0) > 250) {
      this.paidAt = Date.now();
      if (this.belowReader()) { this.pending = undefined; this.aside = false; this.ask(); return; }
    }
    if (!this.paged) return;
    /* `p` is the page the scroll stands on, fraction included. Only the rail is asked to
       answer in whole pages: a stone that flickers between two states tells the reader
       nothing, while a shelf that only moves at the boundaries is a screen that sits still
       for a viewport of scrolling. */
    const p = clamp((scrollY - this.top()) / this.span()) * (this.pages - 1);
    if (!this.auto) { this.set(Math.round(p)); this.pull(p); return; }
    /* Scrolling is the visitor taking the wheel, so the clock waits a beat after the
       last one. A band that turns by itself can be showing a page the scroll has not
       reached yet: scrolling down must never rewind it, since the visitor is travelling
       forward either way, while scrolling up is a request for that exact page and so
       hands the shelf back. A hand-over of more than one page travels rather than cuts. */
    const down = scrollY >= this.lastY;
    this.lastY = scrollY;
    this.touched = Date.now();
    this.walk = Math.max(0, Math.min(this.pages - 1, down && p < this.walk ? this.walk : p));
    const cut = this.index >= 0 && Math.abs(Math.round(this.walk) - this.index) > 1;
    this.set(Math.round(this.walk), cut);
    /* A cut the clock asked for is an animation with eight-tenths of a second of its own;
       pinning the shelf to the scroll while it runs snaps it out of the air. The wheel is
       handed the track again the moment the cut has landed. */
    if (Date.now() - (this.cutAt || 0) >= GLIDE_MS) this.pull(this.walk);
  };

  /* One beat of the band's own clock. Nobody driving, the stage on screen, the page
     behind it for a whole hold, and the next picture arrives from the right edge. */
  Band.prototype.turn = function () {
    if (!this.auto || !this.paged || reduce.matches) return;
    const now = Date.now();
    /* A held or hidden band re-seeds its own clock instead of banking a debt: the
       shelf starts turning a full step after the pointer leaves, rather than leaping
       the moment it does. */
    if (this.paused || doc.hidden) { this.beat = now; return; }
    if (!this.onStage()) return;
    if (now - this.touched < IDLE) return;
    if (now - this.beat < (this.walk >= this.pages - 1 ? LAST : STEP)) return;
    this.beat = now;
    /* The row travels one way, so the last page is cut back to the first card instead
       of sliding backwards across every page it has already turned. */
    const next = this.walk >= this.pages - 1 ? 0 : this.walk + 1;
    this.walk = next;
    this.set(next, next !== 0);
  };

  /* The run ends exactly where the stage stops being a stage, so a band is only worth
     turning while the scroll sits inside it. Off stage the clock asks for nothing —
     which is also what makes a printed page show the first picture rather than whichever
     one the timer had reached. The anchor's own hold keeps this to a few reads a second. */
  Band.prototype.onStage = function () {
    const top = this.top();
    return scrollY >= top - 40 && scrollY <= top + this.span() + 40;
  };

  /* Landing a hair inside the page's own window stops the rounding in follow() from
     handing back the page you meant to leave. */
  Band.prototype.goTo = function (i) {
    /* On a band that turns by itself a stone is asked for a picture, not for a journey:
       the clock may be showing a page further along than the wheel has reached, so the
       shelf comes to the page that was picked and the viewport stays where the visitor
       left it. Their own scroll still takes over the moment they move. */
    if (this.auto) { this.walk = i; this.set(i, true); return; }
    scrollTo({ top: this.top() + (i / (this.pages - 1)) * this.span() + 2,
      behavior: reduce.matches ? "auto" : "smooth" });
  };

  Band.prototype.arrow = function (e) {
    /* On a shelf that reads right to left, the arrow that means 'onwards' points the
       other way. Up and down are never sideways, so they keep their meaning everywhere. */
    const back = this.axis === "x" && this.rtl;
    const fwd = back ? "ArrowLeft" : "ArrowRight", away = back ? "ArrowRight" : "ArrowLeft";
    const d = e.key === fwd || e.key === "ArrowDown" ? 1
      : e.key === away || e.key === "ArrowUp" ? -1 : 0;
    if (!d || !this.steps) return;
    e.preventDefault();
    const i = Math.min(this.pages - 1, Math.max(0, (this.index < 0 ? 0 : this.index) + d));
    /* Focus the stone first, and without the browser's own scroll: moving focus is a
       scroll request even when the stone is already on screen, and it cancels the
       smooth turn the key just asked for. */
    this.steps[i].focus({ preventScroll: true });
    this.goTo(i);
  };

  Band.prototype.setPaged = function (want) {
    if (want === this.paged) return;
    this.paged = want;
    this.release();
    this.band.classList.toggle("pinband--paged", want);
    /* Coming back out of the plain grid takes the marker off first: the row the next pass
       measures has to be the row the stage will get, not the one the grid handed back. */
    if (want) this.strip.classList.remove("pinband--plain");
    this.run.hidden = !want;
    this.rail.hidden = !want;
    if (want) return;
    this.index = -1;
    this.keys = "";
    this.breaks();
    this.uncard();
    this.win.style.removeProperty("--pin-bleed");
    this.run.style.removeProperty("--pin-page-h");
    this.strip.style.removeProperty("--pin-media-h");
    if (this.steps) {
      this.steps.forEach((s) => { s.removeAttribute("data-active"); s.removeAttribute("aria-current"); });
    }
    if ("inert" in HTMLElement.prototype) {
      [].slice.call(this.strip.children).forEach((c) => { c.inert = false; });
    }
  };

  const bands = [].slice.call(doc.querySelectorAll("[data-pin]")).map((b) => new Band(b)).filter((b) => b.block);
  if (!bands.length) return;
  let queued = false;
  const follow = () => { queued = false; bands.forEach((b) => b.follow()); };
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(follow); } }, { passive: true });

  /* A band that turns by itself is driven by a clock and not by a second
     requestAnimationFrame loop: a picture that changes once every second and a half has
     nothing to decide sixty times a second, and the page keeps its frames for the
     scroll. The timer is only ever started on a page that asks for it. */
  const autos = bands.filter((b) => b.auto);
  if (autos.length) setInterval(() => autos.forEach((b) => b.turn()), BEAT);

  /* Turning the stage off is a switch, not a rebuild: the grid, its filters and its
     cards are the same nodes either way. */
  function evaluate() {
    const on = room.matches && !reduce.matches;
    root.classList.toggle("js-pinband", on);
    /* This stage never writes `js-pstory`, and cannot afford to. The rails here are built
       with the process story's markup classes, so every rule that arranges one of them —
       the phone's short stones, the hairline under them — is written twice over, as
       `html.js-pstory .pstory__rail` for the story and `.pinband--paged .pstory__rail` for
       a band that is actually paging; measured at 390x844, taking the class off a catalog
       shelf changes nothing but the height of a rail that is hidden either way. What the
       class is for on the home page belongs to js/pstory.js alone: it stands the story's
       stage up, asks the screen — and the notices at the bottom of it — whether the step
       fits, and takes it back down when it does not. A second writer of the same class,
       answering only the media query, hands the stage straight back after that answer,
       and on a phone holding four hundred pixels of notices the story is then a clipped
       strip of itself. */
    /* A visitor who asked for less motion still gets the same grid: the handback below
       is an arrangement, not an animation, and a phone reading one card a row out of it
       is a smaller picture than the file they already paid for. */
    bands.forEach((b) => { if (on) b.layout(); else { b.setPaged(false); b.strip.classList.add("pinband--plain"); } });
    if (on) follow();
  }
  room.addEventListener("change", evaluate);
  reduce.addEventListener("change", evaluate);
  /* Fonts and pictures both land after this script runs, and a card measured before
     its picture arrives is measured at the wrong height. */
  addEventListener("load", () => { if (root.classList.contains("js-pinband")) bands.forEach((b) => b.layout()); }, { once: true });
  evaluate();
})();
