/* The home welcome card.
   Shows once per arrival at the home page — a first load, a refresh, or the Home
   link, which reloads the page — and never when the visitor has followed a link
   straight to a section. On a desk the card is a dialog: focus moves into it, Tab
   stays inside, Escape and the backdrop close it, and the page behind cannot
   scroll. On the narrow branch the sheet seats itself over the reader's thumb, so
   there it gives the scroll back and the gesture that wants to read on closes it. */
(function () {
  "use strict";

  var box = document.getElementById("home-promo");
  if (!box) return;
  var card = box.querySelector(".promo__card");
  var lastFocus = null;
  /* The same width css/style.css uses to seat the card as a bottom sheet. Both halves have to
     agree: releasing the lock without a dismissal leaves a sheet over the reading, and a
     dismissal where the page is still locked can never fire. */
  var narrow = window.matchMedia ? window.matchMedia("(max-width:640px)") : { matches: false };
  var atOpen = 0, y0 = null;

  function focusables() {
    return Array.prototype.slice.call(card.querySelectorAll("a[href], button:not([disabled])"))
      .filter(function (el) { return el.offsetParent !== null; });
  }

  function show() {
    if (!box.hidden) return;
    lastFocus = document.activeElement;
    /* Taking the page's scrollbar away would shift everything behind the card
       by its width; pay that width back as padding so nothing moves. */
    var gap = window.innerWidth - document.documentElement.clientWidth;
    if (gap > 0) document.body.style.paddingRight = gap + "px";
    box.hidden = false;
    document.body.classList.add("promo-open");
    var first = card.querySelector(".promo__actions .btn") || card.querySelector(".promo__close");
    if (first) first.focus({ preventScroll: true });
    if (!narrow.matches) return;
    atOpen = window.scrollY;
    y0 = null;
    window.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("touchstart", onAnchor, { passive: true });
    box.addEventListener("touchmove", onDrag, { passive: true });
  }

  function hide() {
    if (box.hidden) return;
    box.hidden = true;
    document.body.classList.remove("promo-open");
    document.body.style.paddingRight = "";
    window.removeEventListener("scroll", onScroll);
    box.removeEventListener("touchstart", onAnchor);
    box.removeEventListener("touchmove", onDrag);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  function onScroll() {
    if (box.hidden) return;
    if (Math.abs(window.scrollY - atOpen) < 10) return;
    hide();
  }

  function onAnchor(e) {
    y0 = e.touches && e.touches[0] ? e.touches[0].clientY : null;
  }

  /* The document listener alone does not free a thumb: the card is `overflow-y:auto` with
     `overscroll-behavior:contain`, so a drag that starts on it is spent inside it and the page
     under it never moves. Passively, because a watcher that can cancel a scroll is the very thing
     this card was guilty of. */
  function onDrag(e) {
    if (box.hidden) return;
    if (!e.touches || !e.touches[0]) return;
    if (y0 === null) y0 = e.touches[0].clientY;
    var dy = y0 - e.touches[0].clientY;
    if (Math.abs(dy) < 24) return;
    /* A card with text left to read in that direction is being read, not walked past. */
    if (card.scrollHeight - card.clientHeight > 3 &&
        (dy > 0 ? card.scrollTop + card.clientHeight < card.scrollHeight - 1 : card.scrollTop > 0)) return;
    hide();
  }

  box.addEventListener("click", function (e) {
    if (e.target.closest("[data-promo-close]")) { e.preventDefault(); hide(); }
  });

  document.addEventListener("keydown", function (e) {
    if (box.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); hide(); return; }
    if (e.key !== "Tab") return;
    var f = focusables();
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* A link with a hash is someone on their way to a band, not someone arriving. */
  if (location.hash) return;
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* The light switch owns the first frame: the card opens once the veil lifts,
     never underneath it, where its focus trap would fight the switch. */
  var gate = document.getElementById("light-overlay");
  if (gate && !document.documentElement.hasAttribute("data-lights")) {
    document.addEventListener("lights-on", function () {
      setTimeout(show, still ? 0 : 420);
    }, { once: true });
    return;
  }
  setTimeout(show, still ? 350 : 900);
})();
