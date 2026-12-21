(function () {
  const toggle = document.querySelector(".nav__toggle");
  const menu = document.getElementById("nav-menu");

  if (toggle && menu) {
    /* The island keys its sheet on the pill, not on the menu: html.is-island .nav__menu
       is declared after every legacy .nav__menu.open rule and would otherwise keep the
       links hidden. Both classes move together so nexus-lab, which has the nav without
       the island wrapper, keeps the drawer it has. */
    const island = document.querySelector(".nav__island");
    const setSheet = (on) => {
      menu.classList.toggle("open", on);
      if (island) island.classList.toggle("is-open", on);
      toggle.setAttribute("aria-expanded", String(on));
    };
    toggle.addEventListener("click", () => setSheet(!menu.classList.contains("open")));
    menu.addEventListener("click", (e) => {
      if (e.target.matches(".nav__link")) setSheet(false);
    });
    if (island) {
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") setSheet(false); });
      document.addEventListener("pointerdown", (e) => {
        if (island.classList.contains("is-open") && !island.contains(e.target)) setSheet(false);
      });
    }
  }

  // iOS Safari only moves a node into :active on tap when a touch/click handler
  // is reachable; without it the (hover:none) press styles in style.css never
  // fire on plain article/div cards. A passive document listener is the accepted
  // enabler — it cannot block scroll or shadow the shelf's own touchstart.
  if (window.matchMedia && window.matchMedia("(hover: none)").matches) {
    document.addEventListener("touchstart", function () {}, { passive: true });
  }

  // Liquid glass: the bar's specular highlight trails the pointer across it and
  // the frost thickens once content scrolls underneath.
  const header = document.querySelector(".site-header");
  if (header) {
    let glassFrame;
    const moveGlow = (x, y) => {
      cancelAnimationFrame(glassFrame);
      glassFrame = requestAnimationFrame(() => {
        const r = header.getBoundingClientRect();
        header.style.setProperty("--gx", `${((x - r.left) / Math.max(r.width, 1)) * 100}%`);
        header.style.setProperty("--gy", `${((y - r.top) / Math.max(r.height, 1)) * 100}%`);
      });
    };
    header.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      moveGlow(e.clientX, e.clientY);
      header.classList.add("is-glass-hot");
    });
    header.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      moveGlow(e.clientX, e.clientY);
    }, { passive: true });
    header.addEventListener("pointerleave", () => header.classList.remove("is-glass-hot"));
    /* One read per frame, and one class write only when the threshold is crossed.
       Asking scrollY on every scroll event made the browser flush the parallax
       writes js/scroll.js had just queued, so each frame paid for a full layout —
       the largest single script cost the home page had. */
    let glass = null, glassQueued = false;
    const thicken = () => {
      if (glassQueued) return;
      glassQueued = true;
      requestAnimationFrame(() => {
        glassQueued = false;
        const on = window.scrollY > 8;
        if (on === glass) return;
        glass = on;
        header.classList.toggle("is-glass-scrolled", on);
      });
    };
    window.addEventListener("scroll", thicken, { passive: true });
    window.addEventListener("resize", thicken, { passive: true });
    thicken();
  }

  // The same highlight rides the glass panes; the selector mirrors the ::after
  // group in style.css, and CSS fades it in on :hover without any help from us.
  const GLASS_PANES = ".card,.feature,.step,.product-card,.hero__card,.panel,.contact-info__card,.map-card,.catalog-cta,.modal__card,.shot,.form-success,.faq details,.review,.reviews-empty,.chat-widget__panel,.chat-widget__toggle,.kpi";
  let paneFrame;
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const pane = e.target.closest && e.target.closest(GLASS_PANES);
    if (!pane) return;
    cancelAnimationFrame(paneFrame);
    paneFrame = requestAnimationFrame(() => {
      const r = pane.getBoundingClientRect();
      pane.style.setProperty("--gx", `${((e.clientX - r.left) / Math.max(r.width, 1)) * 100}%`);
      pane.style.setProperty("--gy", `${((e.clientY - r.top) / Math.max(r.height, 1)) * 100}%`);
    });
  }, { passive: true });

  /* Count-up: a figure holds at zero and runs to its data-count the first time it
     scrolls into view. Numbers rendered after a fetch join through
     BROWNHUB_COUNT.watch rather than needing the page reloaded, and easing keeps
     the last few counts slow enough to read. Someone who asked for less motion is
     handed the finished number. */
  const counted = new WeakSet();
  const COUNT_MS = 1400;
  const writeCount = (el, v) => { el.textContent = v.toLocaleString(); };
  const runCount = (el) => {
    const target = Number(el.dataset.count);
    if (!isFinite(target)) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return writeCount(el, target);
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min((now - start) / COUNT_MS, 1);
      writeCount(el, Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const countIO = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          countIO.unobserve(e.target);
          runCount(e.target);
        });
      }, { threshold: 0.4 })
    : null;
  const watchCounts = (root) => {
    (root || document).querySelectorAll("[data-count]").forEach((el) => {
      if (counted.has(el)) return;
      counted.add(el);
      if (!countIO) return writeCount(el, Number(el.dataset.count));
      writeCount(el, 0);
      countIO.observe(el);
    });
  };
  watchCounts(document);
  window.BROWNHUB_COUNT = { watch: watchCounts };

  // Add the brand explicitly in the navigation so it remains visible even if
  // the image has transparent space or the stylesheet has logo constraints.
  // :not(.nx-mark) because nexus-lab's nav wears the Nexus mark and names itself in its
  // own span; appending this brand to it read "Nexus Lab BrownHub Studio".
  document.querySelectorAll(".site-header .nav__logo:not(.nx-mark)").forEach((brand) => {
    if (brand.querySelector(".brand-name")) return;
    const name = document.createElement("span");
    name.className = "brand-name";
    name.textContent = "BrownHub Studio";
    name.setAttribute("aria-hidden", "true");
    brand.appendChild(name);
  });

  const contactForm = document.getElementById("contact-form");
  if (contactForm) {
    contactForm.autocomplete = "on";
    const fields = { name: "name", email: "email", company: "organization", message: "off" };
    Object.entries(fields).forEach(([id, value]) => {
      const field = contactForm.querySelector(`#${id}`);
      if (field) field.autocomplete = value;
    });
    const params = new URLSearchParams(location.search);
    const item = params.get("item");
    if (item) {
      const message = document.getElementById("message");
      const service = document.getElementById("service");
      // The card already knows what it is. Its internal category key is English and
      // never translated, so it can name the service option outright — which is what
      // makes the budget filter line up, since each option carries its own window.
      // Guessing one service for every order used to put a GH₵500 floor under a
      // printed banner and hide the studio's own GH₵450 social figure.
      const SERVICE_BY_CAT = {
        print: "Flyer & Poster Design",
        banners: "Flyer & Poster Design",
        books: "Brochure & Company Profile Design",
        logo: "Logo Design",
        social: "Social Media Design",
        packaging: "Packaging Design",
        frames: "Something else",
        merch: "Something else",
        "catalog-top": "Something else",
        "catalog-mid": "Something else",
        "home-banner": "Something else",
        // The software shelf on engineering.html: a page, an app, a shop or care.
        // The window those jobs belong to is the one the Website-or-Software option
        // carries, so they must not arrive asking for a graphic-design budget.
        pages: "Website or Software",
        shop: "Website or Software",
        apps: "Website or Software",
        care: "Website or Software"
      };
      const want = params.get("cat");
      const pickService = () => {
        if (!service) return;
        // Matched on data-svc and set by index, never on the words: these options
        // carry no value attribute, so option.value is their *translated* text and an
        // English name would only ever resolve for an English visitor.
        const named = SERVICE_BY_CAT[want] || "Custom Graphic Design";
        const keys = [].map.call(service.options, (o) => o.dataset.svc || "");
        let at = keys.indexOf(named);
        if (at < 0) at = keys.indexOf("Custom Graphic Design");
        if (at > -1) service.selectedIndex = at;
      };
      let auto = null;
      const tr = (s) => (window.I18N && I18N.t ? I18N.t(s) : s);
      const setPrefill = () => {
        if (message && (auto === null || message.value === auto)) {
          auto = tr("I'd like to order:") + " " + tr(item);
          message.value = auto;
        }
        pickService();
      };
      setPrefill();
      document.addEventListener("i18n-applied", setPrefill);
    }

    // A website and a flyer are not the same size of job, so the budget picker
    // should not offer a flyer-sized range to someone asking for a website. Each
    // service names the window that fits it — data-budget-min for the lowest band
    // it can carry and data-budget-max for the highest one worth showing — and the
    // bands outside that window come out of the list. Both sides are matched on
    // data attributes, never on the words: an option's text is a dictionary key,
    // so under any other language option.value is translated and would not match.
    const serviceSel = document.getElementById("service");
    const budgetSel = document.getElementById("budget");
    if (serviceSel && budgetSel) {
      const budgetNote = document.createElement("p");
      budgetNote.className = "form-note";
      budgetNote.hidden = true;
      budgetNote.textContent = "Only the ranges that fit this service are shown.";
      budgetSel.parentNode.appendChild(budgetNote);

      const bandFloor = (o) => Number((o && o.dataset.bandMin) || 0);
      const serviceFloor = (o) => Number((o && o.dataset.budgetMin) || 0);
      const serviceCeil = (o) => Number((o && o.dataset.budgetMax) || 0);
      const outside = (o, min, max) => {
        const f = bandFloor(o);
        return !!f && (f < min || (!!max && f > max));
      };
      // Out-of-window bands leave the document, they are not merely marked hidden. A
      // phone builds its picker from the option nodes rather than from their styles,
      // so iOS Safari and Android Chrome both keep listing a hidden option: on a
      // handset every service offered the whole ladder from GH₵100 while the desktop
      // list looked correct. Removing the node is the one rule every engine obeys, and
      // `hidden` stays alongside it for the engines that honour it and for screen
      // readers, which must not read out a band the picker cannot offer. Never
      // `disabled`: that leaves FormData entirely, so an answer already on file would
      // vanish between the page and the inbox.
      const rungs = [].slice.call(budgetSel.options).filter((o) => bandFloor(o) > 0);
      // clear=false hides nothing that a visitor answered: a service put in the form by
      // a re-request or restored by the browser arrives with its budget already
      // chosen, and that answer is not ours to throw away.
      const fit = (clear) => {
        const svc = serviceSel.selectedOptions[0];
        const min = serviceFloor(svc);
        const max = serviceCeil(svc);
        if (clear && (min || max) && outside(budgetSel.selectedOptions[0], min, max)) budgetSel.value = "";
        const chosen = budgetSel.selectedOptions[0];
        let dropped = 0;
        rungs.forEach((o) => {
          const gone = outside(o, min, max);
          o.hidden = gone;
          if (gone && o !== chosen) {
            if (o.parentNode === budgetSel) budgetSel.removeChild(o);
            dropped++;
          } else {
            // Appended in ladder order, so a band coming back after a service change
            // returns to its own place in the list instead of to the bottom.
            budgetSel.appendChild(o);
          }
        });
        budgetNote.hidden = !dropped;
      };
      // js/accounts.js fills both pickers from a stored enquiry and looks a band up by
      // its value, so the ladder has to be whole while it does; it calls fit() after.
      window.BHBudget = {
        expand: () => {
          rungs.forEach((o) => { o.hidden = false; budgetSel.appendChild(o); });
          budgetNote.hidden = true;
        },
        fit: () => fit(false)
      };
      const userPick = () => fit(true);
      const silentPass = () => fit(false);
      serviceSel.addEventListener("change", userPick);
      serviceSel.addEventListener("input", userPick);
      // i18n-applied is when accounts.js refills both fields, so the picker has
      // to be re-filtered after it rather than before.
      document.addEventListener("i18n-applied", silentPass);
      window.addEventListener("pageshow", silentPass);
      silentPass();
      // A client who arrived from a priced card should not have to hunt for the figure
      // the card just showed them. The ladder's values are the English strings that
      // reach the inbox, so match on those, and only accept a rung the filter left in.
      const amount = Number((params.get("amt") || "").replace(/[^0-9]/g, ""));
      if (amount > 0) {
        const rung = "GH\u20B5" + amount.toLocaleString("en-US");
        const match = [].filter.call(budgetSel.options,
          (o) => o.value === rung && !o.hidden)[0];
        if (match) budgetSel.value = rung;
      }
    }

    const FORM_EMAIL = "https://formsubmit.co/ajax/howelldaniel533@gmail.com";
    const WA_NUMBER = "https://wa.me/233502954541";
    const status = document.getElementById("form-status");
    const submitBtn = contactForm.querySelector('button[type="submit"]');

    // Bots fill every field they can find, including the off-screen "website"
    // honeypot, and submit within milliseconds of the page loading. A real
    // visitor either edits a field or physically cannot be that quick.
    const HUMAN_MS = 2500;
    const REPEAT_MS = 1500;
    const openedAt = Date.now();
    let touched = false;
    let lastSentAt = 0;
    try { lastSentAt = Number(sessionStorage.getItem("brownhub-last-enquiry")) || 0; } catch (e) { /* storage blocked */ }
    contactForm.addEventListener("input", () => { touched = true; }, true);

    const addHidden = (name, value) => {
      let el = contactForm.querySelector(`input[name="${name}"]`);
      if (!el) {
        el = document.createElement("input");
        el.type = "hidden";
        el.name = name;
        contactForm.appendChild(el);
      }
      el.value = value;
    };

    const renderSuccess = (data) => {
      const waText = "Hello BrownHub! I just sent this enquiry from your website:\n\n" +
        "Name: " + (data.name || "-") + "\nEmail: " + (data.email || "-") +
        (data.company ? "\nCompany: " + data.company : "") +
        (data.phone ? "\nWhatsApp: " + data.phone : "") +
        (data.service ? "\nService: " + data.service : "") +
        (data.budget ? "\nBudget: " + data.budget : "") +
        "\n\n" + (data.message || "");
      status.innerHTML = '<div class="form-success"><div class="form-success__icon" aria-hidden="true">✓</div>' +
        "<strong>Message sent successfully!</strong>" +
        "<p>We'll get back to you within some few minutes. Thank you! 🙏 😊</p>" +
        '<div class="form-success__actions"><button type="button" class="btn btn--primary" id="wa-continue">Continue to WhatsApp</button>' +
        '<a class="btn btn--ghost" href="index.html">Back to home</a></div></div>';
      document.getElementById("wa-continue").addEventListener("click", () => {
        window.open(WA_NUMBER + "?text=" + encodeURIComponent(waText), "_blank", "noopener");
        location.href = "index.html";
      });
    };

    contactForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!status) return;
      // A real click already gets this check from the browser, which cancels the
      // event before it reaches here. This catches a submit() call from a script
      // or a console, which would otherwise post a half-empty enquiry.
      if (!contactForm.checkValidity()) {
        contactForm.reportValidity();
        return;
      }
      // English only: the translate.js MutationObserver localises the card on insert.
      const data = Object.fromEntries(new FormData(contactForm).entries());
      const honeypot = data.website;
      delete data.website;
      if (honeypot || (!touched && Date.now() - openedAt < HUMAN_MS) || Date.now() - lastSentAt < REPEAT_MS) {
        // Reply exactly like a delivered enquiry so the bot gets nothing to probe.
        contactForm.reset();
        renderSuccess(data);
        return;
      }
      submitBtn.disabled = true;
      status.innerHTML = '<span class="form-status-busy">Sending your message…</span>';
      const fd = new FormData();
      Object.entries(data).forEach(([k, v]) => fd.append(k, v));
      fd.append("_subject", "New enquiry from the BrownHub website");
      fd.append("_captcha", "false");
      fd.append("_template", "table");
      fd.append("page", location.href);
      fd.append("time", new Date().toISOString());
      let sent = false;
      for (let attempt = 0; attempt < 2 && !sent; attempt++) {
        try {
          sent = (await fetch(FORM_EMAIL, { method: "POST", body: fd })).ok;
        } catch (err) { /* retry or fall through to the iframe POST */ }
        if (!sent && attempt === 0) await new Promise((r) => setTimeout(r, 1200));
      }
      if (!sent) {
        // Some networks block fetch() to the email service but allow a plain
        // form POST; send it through a hidden iframe so the page never moves.
        addHidden("_subject", "New enquiry from the BrownHub website");
        addHidden("_captcha", "false");
        addHidden("_template", "table");
        addHidden("_next", new URL("index.html", location.href).href);
        addHidden("page", location.href);
        addHidden("time", new Date().toISOString());
        let frame = document.getElementById("form-email-frame");
        if (!frame) {
          frame = document.createElement("iframe");
          frame.id = "form-email-frame";
          frame.name = "form-email-frame";
          frame.setAttribute("aria-hidden", "true");
          frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
          document.body.appendChild(frame);
        }
        contactForm.target = "form-email-frame";
        contactForm.submit();
        contactForm.removeAttribute("target");
      }
      lastSentAt = Date.now();
      try { sessionStorage.setItem("brownhub-last-enquiry", String(lastSentAt)); } catch (e) { /* storage blocked */ }
      // A signed-in client also gets this enquiry in their own request history.
      if (window.BHAccounts) window.BHAccounts.record(data);
      contactForm.reset();
      renderSuccess(data);
      submitBtn.disabled = false;
    });

    // Voice recorder for the "Project description" box: record / pause / listen back,
    // then the audio rides on this enquiry as a voice_note attachment.
    const messageEl = document.getElementById("message");
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const SR_LANGS = { en: "en-GH", fr: "fr-FR", es: "es-ES", pt: "pt-BR", ar: "ar-SA", zh: "zh-CN",
      de: "de-DE", nl: "nl-NL", it: "it-IT", ru: "ru-RU", hi: "hi-IN", sw: "sw-KE", tw: "ak-GH" };
    if (messageEl) {
      const field = messageEl.closest(".form-field") || messageEl.parentNode;
      const T = (k) => (window.I18N && I18N.t ? I18N.t(k) : k);
      const canRec = !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      const VOICE_MIME = canRec
        ? ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]
            .find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || ""
        : "";
      const VOICE_EXT = VOICE_MIME.indexOf("mp4") > -1 ? "m4a" : VOICE_MIME.indexOf("ogg") > -1 ? "ogg" : "webm";
      const CAN_PAUSE = canRec && "pause" in MediaRecorder.prototype;

      const micBtn = document.createElement("button");
      micBtn.type = "button";
      micBtn.className = "msg-mic";
      micBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/><path d="M8 22h8"/></svg>';
      field.classList.add("form-field--voice");
      // The mic stays anchored to the textarea corner while the recorder bar sits below it.
      const wrap = document.createElement("div");
      wrap.className = "msg-wrap";
      field.insertBefore(wrap, messageEl);
      wrap.appendChild(messageEl);
      wrap.appendChild(micBtn);
      const bar = document.createElement("div");
      bar.className = "msg-voice";
      bar.hidden = true;
      field.appendChild(bar);
      const IDLE_LABEL = canRec ? "Record a voice message" : "Dictate your message";
      const setAria = (k) => micBtn.setAttribute("aria-label", T(k));
      const setListening = (on) => micBtn.classList.toggle("listening", !!on);
      setAria(IDLE_LABEL);
      document.addEventListener("i18n-applied", () => { if (phase === "idle") setAria(IDLE_LABEL); });

      // The recording is attached to the enquiry through this file input, which only
      // lives in the form while an audio clip is actually attached.
      const fileInp = document.createElement("input");
      fileInp.type = "file";
      fileInp.name = "voice_note";
      fileInp.hidden = true;
      fileInp.setAttribute("aria-hidden", "true");
      fileInp.tabIndex = -1;

      let stream = null, recorder = null, chunks = [], blob = null, url = null;
      // The playable copy of the same clip, built by js/voice.js while the visitor
      // listens back: the enquiry email and the saved file both use it.
      let out = null, outUrl = null;
      let timer = null, secs = 0, phase = "idle";
      let audioCtx = null, analyser = null, meterRaf = 0, sr = null;

      const fmtTime = () => Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
      const METER_HTML = '<span class="voice-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';
      function vhtml(h) { bar.innerHTML = h; bar.hidden = false; if (window.I18N && I18N.lang !== "en") I18N.translateNode(bar); }
      function freezeMeter() { if (meterRaf) { cancelAnimationFrame(meterRaf); meterRaf = 0; } }
      function stopMeter() { freezeMeter(); if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; analyser = null; } }
      function meterDraw() {
        if (!analyser) return;
        const data = new Uint8Array(analyser.frequencyBinCount);
        const draw = () => {
          if (!analyser) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) { const d = (v - 128) / 128; sum += d * d; }
          const lvl = Math.min(1, Math.sqrt(sum / data.length) * 3.2);
          bar.querySelectorAll(".voice-meter i").forEach((b, i) => {
            const h = Math.max(0.12, Math.min(1, lvl * (0.55 + Math.abs(Math.sin(i * 1.7 + performance.now() / 220)) * 0.9)));
            b.style.transform = "scaleY(" + h + ")";
          });
          meterRaf = requestAnimationFrame(draw);
        };
        draw();
      }
      function startMeter() {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC || !stream) return;
          audioCtx = new AC();
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          audioCtx.createMediaStreamSource(stream).connect(analyser);
          meterDraw();
        } catch (e) { audioCtx = null; analyser = null; }
      }
      function stopSpeech() { if (sr) { try { sr.stop(); } catch (e) {} } }
      function startSpeech() {
        if (!SR) return;
        try {
          sr = new SR();
          sr.lang = SR_LANGS[(window.I18N && window.I18N.lang) || "en"] || "en-GH";
          sr.continuous = true;
          sr.interimResults = true;
          const base = messageEl.value;
          if (base && !/\s$/.test(base)) { messageEl.value = base + " "; }
          const prefix = messageEl.value;
          sr.onresult = (ev) => {
            let final = "", interim = "";
            for (const r of ev.results) { if (r.isFinal) final += r[0].transcript.trim() + " "; else interim += r[0].transcript; }
            messageEl.value = prefix + final.trim() + (interim ? (final ? " " : "") + interim : "");
          };
          sr.onerror = () => {};
          sr.onend = () => { sr = null; if (!canRec) { setListening(false); setAria(IDLE_LABEL); } };
          sr.start();
        } catch (e) { sr = null; }
      }
      function cleanup() {
        if (timer) { clearInterval(timer); timer = null; }
        stopSpeech();
        stopMeter();
        if (stream) { stream.getTracks().forEach((tr) => tr.stop()); stream = null; }
      }
      function discard() {
        cleanup();
        BHPlayer.stop();
        detachFile();
        blob = null; chunks = []; out = null;
        if (url) { URL.revokeObjectURL(url); url = null; }
        if (outUrl) { URL.revokeObjectURL(outUrl); outUrl = null; }
        phase = "idle";
        bar.hidden = true;
        bar.textContent = "";
        setListening(false);
        setAria(IDLE_LABEL);
      }
      function barError(msg) {
        phase = "review";
        vhtml('<span class="voice-error">' + T(msg) + '</span><button type="button" class="btn btn--ghost voice-btn" id="msgDismiss">' + T("Cancel") + "</button>");
        document.getElementById("msgDismiss").addEventListener("click", discard);
      }
      function recBar(paused) {
        vhtml('<span class="voice-dot' + (paused ? " voice-dot--paused" : "") + '" aria-hidden="true"></span><span class="voice-time">' + fmtTime() + "</span>" + METER_HTML +
          (paused
            ? '<button type="button" class="btn btn--primary voice-btn" id="msgResume">' + T("Resume") + '</button><button type="button" class="btn btn--ghost voice-btn" id="msgStop">' + T("Stop") + "</button>"
            : (CAN_PAUSE ? '<button type="button" class="btn btn--ghost voice-btn" id="msgPause">' + T("Pause") + "</button>" : "") + '<button type="button" class="btn btn--primary voice-btn" id="msgStop">' + T("Stop") + "</button>") +
          '<span class="voice-hint">' + T("Tap Stop when you're done") + "</span>");
        const p = document.getElementById("msgPause");
        if (p) p.addEventListener("click", pauseRecording);
        const rz = document.getElementById("msgResume");
        if (rz) rz.addEventListener("click", resumeRecording);
        document.getElementById("msgStop").addEventListener("click", stopRecording);
        setListening(!paused);
        setAria("Stop recording");
      }
      function tickTimer() {
        timer = setInterval(() => {
          secs += 1;
          const el = bar.querySelector(".voice-time");
          if (el) el.textContent = fmtTime();
        }, 1000);
      }
      function barReview() {
        phase = "review";
        url = URL.createObjectURL(blob);
        vhtml('<span class="voice-hint voice-hint--top">' + T("Listen it back, then tap Send") + "</span>" + BHPlayer.html(url) + '<button type="button" class="btn btn--primary voice-btn" id="msgAttach">' + T("Done") + '</button><button type="button" class="btn btn--ghost voice-btn" id="msgRedo">' + T("Try again") + '</button><button type="button" class="btn btn--ghost voice-btn" id="msgCancel">' + T("Cancel") + "</button>");
        BHPlayer.mount(bar);
        document.getElementById("msgAttach").addEventListener("click", barAttached);
        document.getElementById("msgRedo").addEventListener("click", () => { discard(); startRecording(); });
        document.getElementById("msgCancel").addEventListener("click", () => { const keep = messageEl.value; discard(); messageEl.value = keep; });
        setListening(false);
        setAria(IDLE_LABEL);
      }
      function barAttached() {
        phase = "attached";
        attachFile();
        vhtml('<span class="voice-busy">' + T("Voice attached to your enquiry") + "</span>" + BHPlayer.html(url) +
          dlHtml() + '<button type="button" class="btn btn--ghost voice-btn" id="msgRemove">' + T("Remove") + "</button>");
        BHPlayer.mount(bar);
        document.getElementById("msgRemove").addEventListener("click", () => { const keep = messageEl.value; discard(); messageEl.value = keep; });
        setListening(false);
        setAria(IDLE_LABEL);
      }
      // The saved copy is the playable one, so it can also be attached by hand in
      // WhatsApp Web or a mail client instead of going through the form.
      function dlHtml() {
        const src = (out && outUrl) || url;
        if (!src) return "";
        return '<a class="btn btn--ghost voice-btn" download="brownhub-voice-message.' +
          (out ? out.ext : VOICE_EXT) + '" href="' + src + '">' + T("Download audio") + "</a>";
      }
      /* Runs while the visitor listens back, so the copy is ready by the time the
         enquiry goes out. The player keeps the original clip — re-pointing it
         mid-listen would restart it — and only what leaves the page changes. */
      function convert() {
        const src = blob;
        if (!window.BHWVoice) return;
        window.BHWVoice.playable(src).then((o) => {
          if (blob !== src) return;
          out = o;
          if (outUrl) URL.revokeObjectURL(outUrl);
          outUrl = URL.createObjectURL(o.blob);
          if (phase === "attached") barAttached();
        });
      }
      function attachFile() {
        if (!blob) return;
        try {
          const use = out || { blob: blob, ext: VOICE_EXT, mime: blob.type };
          const file = new File([use.blob], "project-details-voice." + use.ext, { type: use.mime || use.blob.type || "audio/webm" });
          const dt = new DataTransfer();
          dt.items.add(file);
          fileInp.files = dt.files;
          if (fileInp.parentNode !== contactForm) contactForm.appendChild(fileInp);
          contactForm.enctype = "multipart/form-data";
        } catch (e) { detachFile(); /* DataTransfer unsupported — the enquiry still sends without audio */ }
      }
      function detachFile() {
        fileInp.value = "";
        if (fileInp.parentNode) fileInp.parentNode.removeChild(fileInp);
        contactForm.enctype = "application/x-www-form-urlencoded";
      }
      async function startRecording() {
        micBtn.disabled = true;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (e) {
          micBtn.disabled = false;
          barError("Microphone access was blocked. Allow it in your browser settings, then try again.");
          return;
        }
        micBtn.disabled = false;
        chunks = [];
        try { recorder = new MediaRecorder(stream, VOICE_MIME ? { mimeType: VOICE_MIME } : {}); }
        catch (e) { recorder = new MediaRecorder(stream); }
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          cleanup();
          micBtn.disabled = false;
          if (!blob || !blob.size) { barError("The recording came out empty. Please try again."); return; }
          barReview();
          convert();
        };
        recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onstop = () => { blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" }); finish(); };
        recorder.onerror = () => { blob = null; finish(); };
        secs = 0;
        phase = "recording";
        recBar(false);
        startSpeech();
        startMeter();
        tickTimer();
        recorder.start(250);
      }
      function pauseRecording() {
        if (!recorder || recorder.state !== "recording") return;
        try { recorder.pause(); } catch (e) { return; }
        phase = "paused";
        if (timer) { clearInterval(timer); timer = null; }
        stopSpeech();
        freezeMeter();
        recBar(true);
      }
      function resumeRecording() {
        if (!recorder || recorder.state !== "paused") return;
        try { recorder.resume(); } catch (e) { return; }
        phase = "recording";
        tickTimer();
        startSpeech();
        recBar(false);
        meterDraw();
      }
      function stopRecording() {
        if (timer) { clearInterval(timer); timer = null; }
        stopSpeech();
        if (recorder && recorder.state !== "inactive") recorder.stop();
      }
      micBtn.addEventListener("click", () => {
        if (!canRec) {
          if (!SR) return;
          if (sr) { stopSpeech(); return; }
          startSpeech();
          setListening(true);
          setAria("Stop dictating");
          return;
        }
        if (phase === "recording" || phase === "paused") { stopRecording(); return; }
        discard();
        startRecording();
      });
      contactForm.addEventListener("reset", () => { if (phase !== "idle") discard(); });
      if (!canRec && !SR) micBtn.hidden = true;
    }
  }

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!prefersReducedMotion) {
    // The glow itself lives in the stylesheet; this only supplies the element it
    // paints into, because the pointer position is read here anyway.
    const background = document.createElement("div");
    background.className = "interactive-background";
    background.setAttribute("aria-hidden", "true");
    document.body.prepend(background);

    let frame;
    document.addEventListener("pointermove", (event) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        background.style.setProperty("--pointer-x", `${event.clientX / window.innerWidth * 100}%`);
        background.style.setProperty("--pointer-y", `${event.clientY / window.innerHeight * 100}%`);
      });
    }, { passive: true });
  }
})();
