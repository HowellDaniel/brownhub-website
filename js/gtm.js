/*
  Google Tag Manager — the one script on this site that lets Google measure which
  pages a visitor reads.

  It is built the way the Meta Pixel is built (js/pixel.js), for the same two reasons:

    1. A half-pasted container id is worse than none. A string that does not look like
       a container id stops anything loading, so a mistyped value cannot send this
       site's traffic into somebody else's account.
    2. Nothing leaves before the visitor has said yes to "Analytics" in the cookie
       centre. js/cookies.js is a defer tag after this one, so the first pass of this
       file cannot know the answer; the document settling is the moment every tag has
       run, and a decision made mid-visit is caught by the "bhconsent" event. A
       visitor who never decides is a visitor nothing is loaded for.

  The container is what decides which tags actually run, so this file is a door rather
  than a measurement: switching Analytics on lets Google's container script execute, and
  whatever the studio has configured inside that container is what it then does. The
  CSP admits googletagmanager.com for the loader and the reporting endpoints for the
  hits, and nothing else — a tag aimed at a host outside that list simply fails.

  There is deliberately no <noscript> fallback, exactly as in js/pixel.js. It would load
  the container for a visitor whose scripting is off, and that visitor could never have
  reached the consent centre this file is built around.

  Google offers to guess page events off the rendered page. Anything it can do without
  this file asking is refused at the container, not here — which is why the copy in
  js/cookies.js and privacy.html describes a page read and nothing more.
*/
(() => {
  "use strict";

  // Paste the container id here. It is the string in the container's own title, in the
  // form GTM-XXXXXXXX, and it is what the address bar of tagmanager.google.com shows.
  var CONTAINER_ID = "GTM-MDZGSJMS";

  var doc = document;
  var BASE = "https://www.googletagmanager.com/gtm.js?id=";

  /* A real container id is "GTM-" plus eight alphanumerics. Google has used shorter
     suffixes in the past, so four to twelve are accepted; a name, a URL or a
     half-selected string is refused here rather than at the network. */
  function containerId() {
    var v = typeof CONTAINER_ID === "string" ? CONTAINER_ID.trim().toUpperCase() : "";
    return /^GTM-[A-Z0-9]{4,12}$/.test(v) ? v : "";
  }

  function consent() {
    return typeof window.bhConsent === "function"
      ? window.bhConsent()
      : { decided: false, analytics: false, advertising: false };
  }

  var loading = false;
  var ready = false;

  function start() {
    var id = containerId();
    if (!id || loading || ready) return;
    loading = true;
    /* The container reads whatever it finds on the page, so the array has to exist
       before its script runs rather than after. */
    window.dataLayer = window.dataLayer || [];
    var s = doc.createElement("script");
    s.src = BASE + id;
    s.async = true;
    s.onload = function () { ready = true; };
    s.onerror = function () { loading = false; };
    doc.head.appendChild(s);
  }

  function maybe() {
    var c = consent();
    if (c.decided && c.analytics) start();
  }

  /* The dependency is the consent centre, not the document — the same lesson js/pixel.js
     records. js/cookies.js runs at readyState "interactive", so testing the document
     here would read a consent centre that does not exist yet and then never ask again,
     which hides a yes stored on an earlier visit until the visitor touches a control. */
  if (typeof window.bhConsent === "function") maybe();
  else doc.addEventListener("DOMContentLoaded", maybe);
  doc.addEventListener("bhconsent", maybe);
})();
