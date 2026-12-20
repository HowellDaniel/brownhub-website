(function () {
  "use strict";

  // ===== 1. Paystack ==========================================================
  // paystack.com -> Dashboard -> Settings -> API keys & webhooks -> Public Key.
  // Only the pk_... key belongs in this file. The sk_... secret can move money
  // and issue refunds, so it must never be pasted here or shipped in a page.
  var PK_KEY = "pk_live_b3a14638fa5e88c6988d25666ae9bc20864fc28f";
  // Paystack's hosted checkout frame, fetched on the first tap of a pay button so
  // a visitor who never buys never downloads a third-party script.
  var PK_SRC = "https://js.paystack.co/v1/inline.js";
  // Ways a buyer can pay in the popup. Ghana rails are card and mobile_money;
  // apple_pay only appears for a visitor on an Apple device once Paystack has
  // verified this domain — the checkout also hides any channel the account has not
  // switched on, so listing one costs nothing. bank_transfer is deliberately NOT
  // listed: the tab would print the one-time account Paystack's partner bank mints
  // for that transaction, and the owner has decided a buyer who wants to bank with
  // this studio should be given his account and nothing else. The dashboard's own
  // Bank Transfer toggle stays on; a checkout that does not name the channel simply
  // never shows it. The studio's account reaches buyers through the panel below.
  var CHANNELS = ["card", "mobile_money", "apple_pay"];
  // The studio's transfer account is not written into this file: it is held in
  // Supabase's secret store and returned to supabase/functions/bank-details, which
  // answers only this site's Origin and only with no-store. So the number is never
  // served, cached, indexed or committed as page content — a buyer who asks for it
  // still gets to read it, which is the whole point of the panel.
  var BANK_EP = "https://rmvyrfqyxgupwuzxadyx.supabase.co/functions/v1/bank-details";
  // Anything that is not a public key is treated as no key. This is the guard that
  // keeps a pasted sk_... secret from being published to the whole internet, since
  // this file is served to every visitor.
  var PK_LIVE = /^pk_[a-z0-9_]+$/i.test(PK_KEY.trim()) ? PK_KEY.trim() : "";

  // ===== 2. What the studio sells, priced in Ghana cedis ======================
  // A price of 0 means "the studio has not set one yet": that card then asks for
  // a quote instead of taking money, so the site never advertises a figure that
  // nobody priced. Put a number in and the pay button appears on its own.
  // Placeholder figures the owner approved as payable on 2026-09-24; changing one
  // here changes what Paystack charges, so refund any order placed at the old rate.
  var PACKAGES = [
    { id: "logo", name: "Logo & Brand Identity", price: 1200 },
    { id: "social", name: "Social Media & Advertising", price: 450 },
    { id: "print", name: "Flyers, Posters & Print", price: 300 },
    { id: "packaging", name: "Packaging Design", price: 800 }
  ];

  // ===== 3. Listing subscriptions ===============================================
  // Selling a business a place on this site, as a term rather than a single month.
  // The id stays the placement key: the bank reference is built from it, the Paystack
  // metadata carries it, and `tag` is what the owner types into the bank's narration
  // field, so a transfer that arrives with no message is still recognisable as the top
  // of the catalog rather than the home banner. Renaming those would break how money
  // that has already landed gets identified.
  // What a subscriber actually receives is rendered by renderFeatured() below from
  // data/featured.json — a tier with no entry there shows nothing at all, so the band
  // never appears as a hole and nothing is invented about a business that has not paid.
  // The ladder follows the position, on the owner's word (2026-10-18, kept when the
  // slots became tiers on 2026-12-20): GH₵500 a month for the home page, 350 at the top
  // of the catalog, 250 in the middle of it. Each step is about a 1.4x rank premium,
  // which is what Ghanaian media publish for the gap between a top slot and a lower one
  // — Jobberman's rate card sells a homepage top banner at GHS 6,000 a month against a
  // bottom one at 4,800, and search-page top at 7,200 against mid-results at 5,400.
  // A term is billed at the monthly figure times the months, and nothing else: the owner
  // has not set a discounted rate, so inventing one here would charge it for real.
  var TERMS = [1, 3, 6, 12];
  var TIERS = [
    { id: "catalog-mid", tier: "Standard", price: 250, tag: "MID", place: "Middle of the catalog",
      slots: ["catalog-mid"],
      perks: ["Your name, a short blurb, a link and an optional picture",
        "Marked Sponsored, with a nofollow link",
        "Live for the whole term you choose"] },
    { id: "catalog-top", tier: "Priority", price: 350, tag: "TOP", place: "Top of the catalog",
      slots: ["catalog-top"],
      perks: ["Your name, a short blurb, a link and an optional picture",
        "Marked Sponsored, with a nofollow link",
        "Live for the whole term you choose",
        "Artwork supplied in print and web formats"] },
    { id: "home-banner", tier: "Premium", price: 500, tag: "HOME", place: "Home page banner",
      slots: ["home-banner", "catalog-top"],
      perks: ["Your name, a short blurb, a link and an optional picture",
        "Marked Sponsored, with a nofollow link",
        "Live for the whole term you choose",
        "Artwork supplied in print and web formats",
        "Plus the tile at the top of the catalog",
        "One social media post for your business each month",
        "A flyer refresh each quarter"] }
  ];
  var FEATURED_EP = "data/featured.json";

  // ===== 4. Tools we recommend ================================================
  // Add an entry once that program has approved the site, with your own affiliate
  // id already inside the url. rel="sponsored nofollow" is set for you.
  var TOOLS = [];

  // ===== 5. Display ads ======================================================
  // Two numbers, both read off the AdSense dashboard. The account is still at
  // "Requires review", so Google answers these requests with nothing until it
  // approves the site — the requests themselves are how it sees the code is
  // installed. ADSENSE has to name the same publisher as the line in the root
  // ads.txt, or these pages hand their revenue to whoever owns the other number.
  //
  //   ADSENSE       "ca-pub-XXXXXXXXXXXXXXXX" — the publisher id, from
  //                 AdSense > Account > Account information.
  //   ADSENSE_SLOT  "NNNNNNNNNN" — one ad unit's id, from AdSense > Ads > "By
  //                 ad unit". Empty, the loader still runs and Google's own
  //                 Auto ads switch chooses where pictures go; filled, the
  //                 [data-store="ads"] box on this page becomes that unit.
  //
  // The old trap here was that pasting a key was only half the job: every
  // document's content policy used to read script-src 'self' https://js.paystack.co,
  // so Google's script was refused and the slot stayed invisible with no error
  // in the page. That policy now admits the ad hosts in all nineteen documents,
  // so a key lands and works on the next deploy with no second commit. The
  // widening asks for nothing while ADSENSE is empty — this file then creates no
  // tag and sends no request.
  //
  // And nothing at all loads until the visitor has said yes to advertising in the
  // cookie centre; an ad Google does not fill leaves the box hidden rather than a
  // grey rectangle where the work should be.
  var ADSENSE = "ca-pub-9752746325683248";
  var ADSENSE_SLOT = "";

  var WA = "https://wa.me/233502954541";
  var CURRENCY = "GHS";

  // ---------------------------------------------------------------------------

  var LOADED = null;
  var emailRow, noteEl;

  function txt(el, s) {
    el.textContent = "";
    el.appendChild(document.createTextNode(s));
    return el;
  }

  // For strings that go into a URL or an attribute rather than the page, where
  // the MutationObserver never reaches.
  function T(s) {
    return window.I18N && window.I18N.t ? window.I18N.t(s) : s;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) txt(n, text);
    return n;
  }

  function money(v) {
    // The locale's own currency name would print "GHS 1,200"; buyers here read
    // the symbol, so the number is grouped locally and the symbol is fixed.
    // Whatever this returns goes through noI18n() at each call site — see why there.
    try {
      return "GH\u20B5" + new Intl.NumberFormat(undefined, {
        minimumFractionDigits: 0, maximumFractionDigits: 2
      }).format(v);
    } catch (e) {
      return "GH\u20B5" + v;
    }
  }

  // Money and account data must read exactly as they get banked or copied, so the
  // dictionary is told to leave these nodes alone. It would otherwise rewrite a
  // figure whenever that string happens to be a key — "GH₵250" and "GH₵500" are,
  // because the hand-written price spans in the HTML needed localising, and a slot
  // priced GH₵350 is not one. Two cards reordered and one did not.
  function noI18n(n) {
    n.setAttribute("data-i18n-off", "");
    return n;
  }

  function emailOf() {
    var inp = emailRow ? emailRow.querySelector("input") : null;
    if (inp && inp.value.trim()) return inp.value.trim();
    var known = (window.BHAccounts && window.BHAccounts.email) ? (window.BHAccounts.email() || "") : "";
    // A signed-in client already proved this address, so show it rather than
    // asking them to type it again.
    if (inp && known) inp.value = known;
    return known;
  }

  // The note sits below the cards, so a message written while the visitor is
  // looking elsewhere still waits for them rather than interrupting.
  function say(msg, reference, item) {
    if (!noteEl) return;
    noteEl.textContent = "";
    if (!msg) { noteEl.hidden = true; return; }
    noteEl.hidden = false;
    noteEl.appendChild(txt(el("span", "pay-note__msg"), msg));
    // A value never goes inside a translatable sentence: the reference gets its
    // own line so the copy around it stays a dictionary key.
    if (reference) {
      noteEl.appendChild(el("span", "pay-ref-label", "Payment reference"));
      noteEl.appendChild(el("span", "pay-ref", reference));
    }
    if (reference && item) {
      var a = el("a", "btn btn--ghost btn--sm", "Send the reference to us on WhatsApp");
      a.href = WA + "?text=" + encodeURIComponent("I have paid for " + item.name + ". Reference: " + reference);
      a.target = "_blank";
      a.rel = "noopener";
      noteEl.appendChild(a);
    }
  }

  function ref(item) {
    return "BH-" + item.id + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function loadPk() {
    if (LOADED) return LOADED;
    LOADED = new Promise(function (resolve, reject) {
      if (window.PaystackPop) return resolve();
      var s = document.createElement("script");
      s.src = PK_SRC;
      s.async = true;
      s.onload = function () { window.PaystackPop ? resolve() : reject(new Error("no PaystackPop")); };
      s.onerror = function () { LOADED = null; s.remove(); reject(new Error("blocked")); };
      document.head.appendChild(s);
    });
    return LOADED;
  }

  // Unpriced cards, and any pay that cannot reach Paystack, end up here: the
  // contact form with the item already written into the message.
  function quote(item) {
    // The same handoff a catalog card makes: the package's own id names the service the
    // enquiry is for, and its price is the rung the client is already looking at.
    location.href = "contact.html?item=" + encodeURIComponent(item.name) +
      "&cat=" + encodeURIComponent(item.id) +
      (item.price ? "&amt=" + item.price : "");
  }

  function record(item, reference) {
    if (!window.BHAccounts || !window.BHAccounts.record) return;
    window.BHAccounts.record({
      service: item.name,
      message: "Paid order: " + item.name + " | " + money(item.price) + " | reference " + reference
    });
  }

  function paid(item, res) {
    var reference = (res && res.reference) || "";
    var status = (res && res.status) ? String(res.status).toLowerCase() : "success";
    // Mobile money and some bank flows can hit this callback while Paystack is still
    // awaiting confirmation from the network. Treating a pending charge as final is
    // how a buyer ends up looking paid before the money has actually settled.
    if (status === "pending") {
      say("Your payment is still being processed. We will confirm once Paystack completes it.", reference, item);
      return;
    }
    if (status === "failed" || status === "cancelled" || status === "abandoned") {
      say("Payment not completed. Try again, or send us the brief and we will quote it.");
      return;
    }
    record(item, reference);
    // Meta learns that a paid order happened and what it came to, in the currency the
    // card already showed. The buyer's address, the item's title and the reference all
    // stay on this page.
    window.bhPixel("Purchase", { currency: "GHS", value: item.price });
    // The callback only means Paystack closed a session that ended in payment;
    // the money is confirmed in the dashboard, so nothing here claims more.
    say("We have your payment. We will confirm on WhatsApp and start the work.", reference, item);
  }

  function buy(item) {
    // Ask for an email only once there is actually a payment to make: the receipt
    // field stays hidden while nothing is priced, so checking it first would send
    // visitors to an input they cannot see.
    if (!PK_LIVE || !item.price) { quote(item); return; }
    var mail = emailOf();
    if (!mail || mail.indexOf("@") < 1) {
      say("Add your email first, so we can send the receipt.");
      if (emailRow) { emailRow.hidden = false; var inp = emailRow.querySelector("input"); if (inp) inp.focus(); }
      return;
    }
    say("");
    // Generated here rather than at setup() because the close handler has to name
    // the same reference the charge was opened with.
    var reference = ref(item);
    loadPk().then(function () {
      // setup() only builds the checkout frame in hiding; openIframe() is what the
      // buyer actually sees, so a missing call leaves the button doing nothing.
      window.PaystackPop.setup({
        key: PK_LIVE,
        channels: CHANNELS,
        email: mail,
        amount: Math.round(item.price * 100),
        currency: CURRENCY,
        ref: reference,
        metadata: { custom_fields: [{ display_name: "Item", variable_name: "bh_item", value: item.name }] },
        callback: function (res) { paid(item, res); },
        // A mobile money buyer approves the charge on their phone and shuts this frame
        // before Paystack calls back, so the closing is not proof of not paying. The
        // reference is the only thread between that money and this order, so leave it
        // on screen with the one action that hands it to us.
        onClose: function () { say("Payment not completed. Try again, or send us the brief and we will quote it.", reference, item); }
      }).openIframe();
    }).catch(function () { quote(item); });
  }

  // The order text is built before the dictionary has arrived, so each link is
  // refreshed when translate.js reports that a language has been applied.
  var waLinks = [];

  function orderHref(a, item) {
    a.href = WA + "?text=" + encodeURIComponent(T("I'd like to order:") + " " + labelOf(item));
  }

  function copyText(s) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).catch(function () {});
      return;
    }
    var t = document.createElement("textarea");
    t.value = s;
    t.setAttribute("readonly", "");
    t.style.cssText = "position:fixed;top:-10rem;opacity:0";
    document.body.appendChild(t);
    t.select();
    try { document.execCommand("copy"); } catch (e) { /* nothing else to try */ }
    t.remove();
  }

  // Held in a variable and nowhere else: not localStorage, not sessionStorage, so
  // the account leaves the tab when the tab closes.
  var bankData = null;

  function bankDetails() {
    if (bankData) return Promise.resolve(bankData);
    return fetch(BANK_EP, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("off")); })
      .then(function (d) {
        if (!d || !d.bank || !d.name || !d.number) return Promise.reject(new Error("empty"));
        bankData = { bank: String(d.bank), name: String(d.name), number: String(d.number) };
        return bankData;
      });
  }

  var openXfer = null;

  function onXferKey(e) {
    if (e.key === "Escape") closeXfer();
  }

  function closeXfer() {
    if (!openXfer) return;
    var node = openXfer;
    openXfer = null;
    document.removeEventListener("keydown", onXferKey);
    node.remove();
  }

  function stepText(s) {
    var li = el("li", "pay-xfer__step");
    li.appendChild(el("span", "pay-xfer__say", s));
    return li;
  }

  // A label the dictionary may translate, and a value it may not: the account
  // number, the account name and the exact amount are what the buyer sends, and
  // a re-worded figure is a payment that does not match.
  function dataRow(label, value, copyable) {
    var row = el("div", "pay-xfer__row");
    row.appendChild(el("span", "pay-xfer__k", label));
    row.appendChild(noI18n(el("span", "pay-xfer__v", value)));
    if (copyable) {
      var b = el("button", "pay-xfer__copy", "Copy");
      b.type = "button";
      b.addEventListener("click", function () {
        copyText(value);
        txt(b, "Copied");
        setTimeout(function () { txt(b, "Copy"); }, 2600);
      });
      row.appendChild(b);
    }
    return row;
  }

  function openTransfer(item) {
    closeXfer();
    // A code the buyer types into the bank's narration field, so a transfer that
    // arrives without a message can still be matched to the order it belongs to.
    // A slot's code carries its position too: the three places now cost different
    // figures, but an amount alone still says nothing about which shelf was bought.
    var tag = item.tag ? "-" + item.tag : "";
    var code = "BH" + tag + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
    var wrap = el("div", "pay-xfer");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", T("Transfer to our own bank account"));
    var back = el("div", "pay-xfer__backdrop");
    back.addEventListener("click", closeXfer);
    wrap.appendChild(back);

    var box = el("div", "pay-xfer__box");
    var close = el("button", "pay-xfer__close", "×");
    close.type = "button";
    close.setAttribute("aria-label", T("Close"));
    close.addEventListener("click", closeXfer);
    box.appendChild(close);

    var head = el("div", "pay-xfer__head");
    head.appendChild(el("p", "pay-xfer__title", "Transfer to our own bank account"));
    var lead = el("p", "pay-xfer__item");
    lead.appendChild(el("span", null, item.name));
    lead.appendChild(noI18n(el("strong", null, money(item.price))));
    head.appendChild(lead);
    box.appendChild(head);

    // The five rows are on screen before the account arrives, so the panel opens at
    // roughly its final height and never rebuilds itself under the buyer's thumb.
    var rows = el("div", "pay-xfer__rows");
    var wait = 5;
    while (wait--) rows.appendChild(el("div", "pay-xfer__row pay-xfer__row--wait"));
    box.appendChild(rows);
    var steps = el("ol", "pay-xfer__steps");
    box.appendChild(steps);
    var foot = el("p", "pay-xfer__load", "Loading the account details…");
    box.appendChild(foot);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    openXfer = wrap;
    document.addEventListener("keydown", onXferKey);
    close.focus();

    function wire() {
      foot.className = "pay-xfer__note";
      txt(foot, "Send the exact amount, and put the reference in the message field, so we can match it to your order.");
      var acts = el("div", "pay-xfer__acts");
      var w = el("a", "btn btn--primary btn--sm", "Tell us on WhatsApp once you have sent it.");
      w.target = "_blank";
      w.rel = "noopener";
      function hrefFor() {
        w.href = WA + "?text=" + encodeURIComponent(
          T("I have sent a bank transfer.") + ": " + labelOf(item) + " " + money(item.price) +
          " " + T("Reference") + " " + code
        );
      }
      hrefFor();
      waLinks.push({ a: w, item: item, extra: hrefFor });
      acts.appendChild(w);
      var alt = el("button", "btn btn--ghost btn--sm", "Pay by card or mobile money");
      alt.type = "button";
      alt.addEventListener("click", function () { closeXfer(); buy(item); });
      acts.appendChild(alt);
      box.appendChild(acts);
    }

    bankDetails().then(function (d) {
      rows.textContent = "";
      rows.appendChild(dataRow("Bank", d.bank, false));
      rows.appendChild(dataRow("Account number", d.number, true));
      rows.appendChild(dataRow("Account name", d.name, true));
      rows.appendChild(dataRow("Amount", money(item.price), true));
      rows.appendChild(dataRow("Reference", code, true));
      steps.appendChild(stepText("Open your bank app or internet banking."));
      steps.appendChild(stepText("Choose Instant pay or GIP if your bank offers it."));
      wire();
    }).catch(function () {
      rows.remove();
      steps.remove();
      foot.className = "pay-xfer__note pay-xfer__note--bad";
      txt(foot, "We could not load our account details just now. Message us and we will send them across.");
      var acts = el("div", "pay-xfer__acts");
      var w = el("a", "btn btn--ghost btn--sm", "Order this on WhatsApp");
      w.target = "_blank";
      w.rel = "noopener";
      w.href = WA + "?text=" + encodeURIComponent(T("I'd like to order:") + " " + labelOf(item));
      acts.appendChild(w);
      box.appendChild(acts);
    });
  }

  // "1 month" and "3 months" are separate dictionary keys rather than one
  // compound string, because a language with more than one plural form cannot be
  // built by string concatenation.
  function termLabel(m) {
    return m === 1 ? "1 month" : m + " months";
  }

  // The thing a tier actually charges. `name` is what the studio reads back in its
  // own records and Paystack metadata, so it stays English; `label()` is what a
  // visitor is shown or sent to WhatsApp, and that goes through the dictionary.
  function tierItem(t, m) {
    return {
      id: t.id, tag: t.tag, tier: t.tier, months: m, slots: t.slots,
      price: t.price * m,
      name: t.tier + " \u00b7 " + termLabel(m),
      label: function () { return T(t.tier) + " \u00b7 " + T(termLabel(m)); }
    };
  }

  // Two parts, so a WhatsApp sentence never has a value glued inside it: the
  // dictionary rewrites the words and the reference stays byte-exact.
  function labelOf(item) {
    return item.label ? item.label() : T(item.name);
  }

  function tierCard(t, priced) {
    var c = el("div", "card card--pay tier");
    c.appendChild(el("p", "tier__badge", t.tier));
    c.appendChild(el("p", "tier__place", t.place));
    var monthly = el("p", "pay-price");
    monthly.appendChild(noI18n(el("strong", null, money(t.price))));
    monthly.appendChild(el("span", "tier__per", "per month"));
    c.appendChild(monthly);

    // Kept in a variable rather than a data attribute: the total is what gets
    // charged, so the number the buyer read and the number Paystack asks for have
    // to come from the same place.
    var state = { months: TERMS[0] };
    var total = el("p", "tier__total");
    c.appendChild(total);

    var group = el("div", "tier__terms");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", T("Billing term"));
    var buttons = TERMS.map(function (m) {
      var b = el("button", "tier__term", termLabel(m));
      b.type = "button";
      b.addEventListener("click", function () {
        state.months = m;
        sync();
      });
      group.appendChild(b);
      return b;
    });
    c.appendChild(group);

    var perks = el("ul", "tier__perks");
    t.perks.forEach(function (p) { perks.appendChild(el("li", null, p)); });
    c.appendChild(perks);

    function sync() {
      for (var i = 0; i < TERMS.length; i++) {
        buttons[i].className = "tier__term" + (TERMS[i] === state.months ? " is-on" : "");
        buttons[i].setAttribute("aria-pressed", TERMS[i] === state.months ? "true" : "false");
      }
      // A single month is what the price line already says, so the total line only
      // earns its place when it adds something.
      total.hidden = state.months === 1;
      total.textContent = "";
      if (!total.hidden) {
        total.appendChild(noI18n(el("strong", null, money(t.price * state.months))));
        // The bullet comes from CSS, so the span holds exactly "6 months" — a text node
        // of "· 6 months" matches no key and would sit untranslated in an Arabic page.
        total.appendChild(el("span", null, termLabel(state.months)));
      }
      // The order sentence names the term, so a thumb that moves the term has to move
      // it too: picking 12 months must not send the studio a one-month request.
      orderHref(w, pricedItem());
    }

    var pricedItem = function () { return tierItem(t, state.months); };
    var actions = el("div", "pay-actions");
    if (priced) {
      var x = el("button", "btn btn--primary pay-xfer-open", "Transfer to our account");
      x.type = "button";
      x.addEventListener("click", function () { openTransfer(pricedItem()); });
      actions.appendChild(x);
    }
    var b = el("button", "btn " + (priced ? "btn--ghost btn--sm" : "btn--ghost"), priced ? "Pay now" : "Ask for a price");
    b.type = "button";
    b.addEventListener("click", function () { buy(pricedItem()); });
    actions.appendChild(b);
    var w = el("a", "btn btn--ghost btn--sm", "Order this on WhatsApp");
    w.target = "_blank";
    w.rel = "noopener";
    waLinks.push({ a: w, get: pricedItem });
    actions.appendChild(w);
    c.appendChild(actions);
    sync();
    return c;
  }

  function card(item, priced) {
    var c = el("div", "card card--pay");
    c.appendChild(el("h3", null, item.name));
    if (item.term) c.appendChild(el("p", "pay-term", item.term));
    // An unpriced card says nothing about money: the button already asks for a
    // quote, and a repeated line would read like a missing price.
    if (priced) {
      c.appendChild(el("p", "pay-price")).appendChild(noI18n(el("strong", null, money(item.price))));
      c.appendChild(el("p", "pay-methods", "Card, mobile money or Apple Pay — or transfer to our account"));
    }
    var actions = el("div", "pay-actions");
    // On a priced card the heaviest action is the one that pays the studio directly.
    // Paystack's popup is the secondary choice and does exactly what it always did —
    // card, mobile money, Apple Pay, and its own single-use transfer number — but a
    // buyer who wants to bank with us rather than with a processor should not have to
    // find that route in the second row.
    if (priced) {
      var x = el("button", "btn btn--primary pay-xfer-open", "Transfer to our account");
      x.type = "button";
      x.addEventListener("click", function () { openTransfer(item); });
      actions.appendChild(x);
    }
    var b = el("button", "btn " + (priced ? "btn--ghost btn--sm" : "btn--ghost"), priced ? "Pay now" : "Ask for a price");
    b.type = "button";
    b.addEventListener("click", function () { buy(item); });
    actions.appendChild(b);
    // WhatsApp is where this studio actually closes jobs, so the card offers it
    // whether or not a card terminal is wired up yet.
    var w = el("a", "btn btn--ghost btn--sm", "Order this on WhatsApp");
    w.target = "_blank";
    w.rel = "noopener";
    waLinks.push({ a: w, item: item });
    orderHref(w, item);
    actions.appendChild(w);
    c.appendChild(actions);
    return c;
  }

  function renderInto(host, items) {
    if (!host) return;
    host.textContent = "";
    items.forEach(function (i) {
      var priced = i.price > 0 && !!PK_LIVE;
      // A tier carries its own term control and perk list; a plain package card is
      // untouched, so the services page pays the price of this change in nothing.
      host.appendChild(i.tier ? tierCard(i, priced) : card(i, priced));
    });
    if (emailRow && items.some(function (i) { return i.price > 0 && PK_LIVE; })) emailRow.hidden = false;
  }

  function mount(name) { return document.querySelector('[data-store="' + name + '"]'); }

  function renderTools() {
    var host = mount("tools");
    if (!host) return;
    /* The band ships hidden, so an empty list has nothing to undo — and a visitor
       with script off is never left reading the heading over a bare shelf. */
    if (!TOOLS.length) return;
    var wrap = host.closest(".store-tools");
    if (wrap) wrap.hidden = false;
    TOOLS.forEach(function (t) {
      var a = el("a", "tool", t.name);
      a.href = t.url;
      a.target = "_blank";
      a.rel = "sponsored nofollow noopener";
      if (t.why) a.appendChild(el("small", null, t.why));
      host.appendChild(a);
    });
  }

  // AdSense pays on impressions served from its own script, so there is nothing
  // to show until the account number exists — and nothing may load until the
  // visitor has said yes to it in the cookie centre. Google asks for the same
  // thing the site already promises, so this is a consent gate, not a style
  // choice: no ad request for anyone who has not decided, and a second chance
  // when the decision arrives during the visit (the bhconsent event below).
  var adsFired = false;
  var adsQueued = false;

  // A half-pasted id is worse than none. Google would answer with a failing
  // request and the visitor would be left holding the empty box the comment
  // above promises never to show, so the shape is checked before anything loads.
  function adClient() {
    var v = typeof ADSENSE === "string" ? ADSENSE.trim() : "";
    return /^ca-pub-\d{10,20}$/.test(v) ? v : "";
  }

  function renderAds() {
    var hosts = document.querySelectorAll('[data-store="ads"]');
    if (!hosts.length) return;
    var hide = function () {
      Array.prototype.forEach.call(hosts, function (h) { h.hidden = true; });
    };
    // js/cookies.js is a defer tag after this one, so on this file's first pass
    // window.bhConsent does not exist yet and a yes given on an earlier visit
    // reads as "not decided". Every script tag on the page is defer, so they have
    // all run by the time the document settles — wait for that instead of
    // hiding the slot for the rest of the visit. The boxes ship hidden in the
    // markup, so doing nothing here is already the safe state.
    if (typeof window.bhConsent !== "function" && !adsQueued) {
      adsQueued = true;
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", renderAds);
      } else {
        window.setTimeout(renderAds, 0);
      }
      return;
    }
    var client = adClient();
    var c = typeof window.bhConsent === "function" ? window.bhConsent() : {};
    if (!client || !c.decided || !c.advertising || adsFired) return hide();
    adsFired = true;

    // A slot id means this page carries that unit; without one the loader alone
    // runs and Auto ads brings its own containers, so no box of ours is opened.
    var unit = /^\d{10,16}$/.test(String(ADSENSE_SLOT).trim()) ? hosts[0] : null;
    if (unit) {
      var ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.cssText = "display:block";
      ins.setAttribute("data-ad-client", client);
      ins.setAttribute("data-ad-slot", String(ADSENSE_SLOT).trim());
      ins.setAttribute("data-ad-format", "auto");
      ins.setAttribute("data-full-width-responsive", "true");
      unit.appendChild(ins);
    }
    Array.prototype.forEach.call(hosts, function (h) { h.hidden = h !== unit; });

    var s = document.createElement("script");
    s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(client);
    s.async = true;
    s.crossOrigin = "anonymous";
    // Refused by the network, a filter list or a policy this file no longer
    // sets: every box closes again rather than sit waiting for an ad that is
    // not coming.
    s.onerror = hide;
    document.head.appendChild(s);
    if (unit) {
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* not approved yet */ }
    }
  }

  // The paid placements, once someone has bought one. An empty or malformed file
  // renders nothing: this never fills a slot with an invented business.
  function renderFeatured() {
    var hosts = document.querySelectorAll("[data-featured]");
    if (!hosts.length) return;
    // no-cache, and the service worker answers /data from the network first, so the
    // owner editing this file by hand is the whole publishing step.
    fetch(FEATURED_EP, { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) return;
        Array.prototype.forEach.call(hosts, function (host) {
          var key = host.getAttribute("data-featured");
          var list = Array.isArray(data[key]) ? data[key] : [];
          var today = new Date().toISOString().slice(0, 10);
          var live = list.filter(function (f) {
            return f && typeof f.name === "string" && f.name.trim() &&
              typeof f.url === "string" && /^https?:\/\//i.test(f.url.trim()) &&
              (!f.until || String(f.until).slice(0, 10) >= today);
          }).slice(0, 2);
          if (!live.length) return;
          host.hidden = false;
          host.textContent = "";
          live.forEach(function (f) { host.appendChild(featuredCard(f)); });
        });
      })
      .catch(function () { /* no placement is worse than a broken one, so say nothing */ });
  }

  function featuredCard(f) {
    var box = el("div", "featured__card");
    box.appendChild(el("span", "featured__tag", "Sponsored"));
    if (typeof f.image === "string" && /^images\/[\w.-]+$/.test(f.image.trim())) {
      var pic = el("div", "featured__pic");
      var img = document.createElement("img");
      img.src = f.image.trim();
      img.alt = String(f.name).slice(0, 120);
      img.width = 108; img.height = 108; img.loading = "lazy"; img.decoding = "async";
      pic.appendChild(img);
      box.appendChild(pic);
    }
    var body = el("div", "featured__body");
    var name = el("h3", "featured__name");
    var a = el("a", null, String(f.name).slice(0, 120));
    a.href = String(f.url).trim();
    a.target = "_blank";
    // A buyer paid for the position, not for this site's endorsement, and search
    // engines ask for exactly this attribute on a paid link.
    a.rel = "sponsored nofollow noopener";
    name.appendChild(a);
    body.appendChild(name);
    if (f.blurb) body.appendChild(el("p", "featured__blurb", String(f.blurb).slice(0, 240)));
    box.appendChild(body);
    return box;
  }

  function init() {
    emailRow = mount("email");
    noteEl = mount("note");
    // The card-details promise is only worth making when a key exists *and*
    // something carries a price; the line ships hidden so it never flashes on
    // ahead of this script.
    var payable = !!PK_LIVE && PACKAGES.concat(TIERS).some(function (i) { return i.price > 0; });
    var secure = mount("secure");
    if (secure) secure.hidden = !payable;
    renderInto(mount("packages"), PACKAGES);
    renderInto(mount("tiers"), TIERS);
    renderTools();
    renderFeatured();
    renderAds();
    if (window.BHAccounts && window.BHAccounts.email && emailRow) {
      var known = window.BHAccounts.email();
      var inp = emailRow.querySelector("input");
      if (known && inp && !inp.value) inp.value = known;
    }
    document.addEventListener("i18n-applied", function () {
      waLinks.forEach(function (l) {
        if (l.extra) l.extra();
        else orderHref(l.a, l.get ? l.get() : l.item);
      });
    });
    // Consent can arrive after this file has run: the notice is answered by a click,
    // and an ad is worth requesting once it has been allowed.
    document.addEventListener("bhconsent", renderAds);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.BHStore = {
    packages: PACKAGES,
    channels: function () { return CHANNELS.slice(); },
    tiers: TIERS,
    pay: buy,
    transfer: openTransfer,
    configured: function () { return !!PK_LIVE; },
    // The chat assistant quotes prices, and a second copy of the rate card would
    // drift from what the pay button charges, so it reads them from here.
    offers: function () {
      return PACKAGES.concat(TIERS).filter(function (i) { return i.price > 0; });
    }
  };
})();
