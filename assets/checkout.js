// SoldMargin Greeting Cards checkout + instant delivery (Paddle.js overlay checkout).
// No secrets live here. Payment confirmation is always checked server-side by
// the savvycart-download function before a download link is issued.
(function () {
  "use strict";

  var cfg = window.SAVVYCART_CONFIG || {};
  var TXN_RE = /^txn_[a-z0-9]{26}$/i;
  var TOKEN_RE = /^(live|test)_[a-z0-9]{20,}$/i;
  var PRICE_RE = /^pri_[a-z0-9]{26}$/i;
  var PENDING_KEY = "savvycart_pending_txn";

  function isPlaceholder(value) {
    return typeof value !== "string" || value === "" || value.indexOf("REPLACE_WITH") !== -1;
  }

  function productReady(key) {
    var p = cfg.products && cfg.products[key];
    return !!p && !isPlaceholder(p.priceId) && PRICE_RE.test(p.priceId);
  }

  function checkoutReady(key) {
    return productReady(key) && !isPlaceholder(cfg.clientToken) && TOKEN_RE.test(cfg.clientToken);
  }

  function deliveryReady() {
    return !isPlaceholder(cfg.functionsBaseUrl) && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:\/])/.test(cfg.functionsBaseUrl);
  }

  function store(key, value) {
    try { if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch (e) {}
  }
  function load(key) {
    try { return sessionStorage.getItem(key); } catch (e) { return null; }
  }

  var paddlePromise = null;
  var completedHandler = null;

  function loadPaddle() {
    if (paddlePromise) return paddlePromise;
    paddlePromise = new Promise(function (resolve, reject) {
      function init() {
        try {
          if (cfg.environment === "sandbox") window.Paddle.Environment.set("sandbox");
          window.Paddle.Initialize({
            token: cfg.clientToken,
            eventCallback: function (event) {
              if (event && event.name === "checkout.completed" && completedHandler) completedHandler(event);
            }
          });
          resolve(window.Paddle);
        } catch (err) { reject(err); }
      }
      if (window.Paddle) return init();
      var s = document.createElement("script");
      s.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
      s.async = true;
      s.onload = init;
      s.onerror = function () { reject(new Error("Paddle.js failed to load")); };
      document.head.appendChild(s);
    });
    return paddlePromise;
  }

  function successUrl(txn) {
    var url = new URL("success.html", window.location.href);
    if (txn) url.searchParams.set("txn", txn);
    return url.toString();
  }

  function setStatus(el, text) { if (el) el.textContent = text || ""; }

  function setupBuyButtons() {
    var buttons = document.querySelectorAll("[data-buy]");
    Array.prototype.forEach.call(buttons, function (btn) {
      var key = btn.getAttribute("data-buy");
      var box = btn.closest("[data-checkout-box]") || document;
      var soon = box.querySelector("[data-checkout-soon]");
      var live = box.querySelector("[data-checkout-live]");
      var status = box.querySelector("[data-checkout-status]");
      if (!checkoutReady(key) || !deliveryReady()) return; // stays "Opening soon"
      if (soon) soon.hidden = true;
      if (live) live.hidden = false;
      btn.hidden = false;
      btn.addEventListener("click", function () {
        btn.disabled = true;
        setStatus(status, "Opening secure checkout…");
        loadPaddle().then(function (paddle) {
          completedHandler = function (event) {
            var txn = event.data && (event.data.transaction_id || event.data.id);
            if (txn && TXN_RE.test(txn)) store(PENDING_KEY, txn);
            window.location.href = successUrl(txn && TXN_RE.test(txn) ? txn : null);
          };
          paddle.Checkout.open({
            items: [{ priceId: cfg.products[key].priceId, quantity: 1 }],
            customData: { storefront: "savvycart", product: key },
            settings: {
              displayMode: "overlay",
              theme: "light",
              allowLogout: false,
              successUrl: successUrl(null)
            }
          });
          btn.disabled = false;
          setStatus(status, "");
        }).catch(function () {
          btn.disabled = false;
          setStatus(status, "Checkout could not load. Please refresh the page or contact support.");
        });
      });
    });
  }

  // ----- success page -----
  function setupSuccessPage() {
    var root = document.querySelector("[data-success-page]");
    if (!root) return;
    var title = root.querySelector("[data-success-title]");
    var msg = root.querySelector("[data-success-message]");
    var link = root.querySelector("[data-download-link]");
    var retry = root.querySelector("[data-retry]");
    var ref = root.querySelector("[data-order-ref]");

    var params = new URLSearchParams(window.location.search);
    var txn = params.get("txn") || params.get("_ptxn") || load(PENDING_KEY) || "";

    function show(t, m) { if (title) title.textContent = t; if (msg) msg.textContent = m; }

    if (!TXN_RE.test(txn)) {
      show("We couldn't find your order", "If you just paid, open the link from your checkout again, or email support with your Paddle receipt and we'll send your file.");
      return;
    }
    if (ref) ref.textContent = "Order reference: " + txn;
    if (!deliveryReady()) {
      show("Thanks for your purchase", "Downloads are not switched on yet. Email support with your order reference and we'll send your file.");
      return;
    }

    var attempts = 0;
    var maxAttempts = 20; // about 60 seconds
    if (retry) retry.addEventListener("click", function () { attempts = 0; retry.hidden = true; check(); });

    function check() {
      attempts++;
      fetch(cfg.functionsBaseUrl.replace(/\/$/, "") + "/savvycart-download?txn=" + encodeURIComponent(txn), { cache: "no-store" })
        .then(function (res) { return res.json().then(function (body) { return { status: res.status, body: body }; }); })
        .then(function (r) {
          if (r.status === 200 && r.body && r.body.download_url) {
            store(PENDING_KEY, null);
            show("Thank you! Your download is ready.", "Your PDF is ready. The download link works for 15 minutes; use the button again to get a fresh one. Keep your Paddle receipt in case you need help.");
            if (link) {
              link.hidden = false;
              link.href = r.body.download_url;
              link.setAttribute("download", r.body.file_name || "download.pdf");
            }
            return;
          }
          if (r.status === 202 || r.status === 404 || r.status >= 500) return again();
          if (r.status === 410) {
            show("This order was refunded", "The download for this order is no longer available. Contact support if you think this is a mistake.");
            return;
          }
          show("We couldn't prepare your download", (r.body && r.body.message) || "Please contact support with your order reference and we'll send your file.");
        })
        .catch(again);
    }

    function again() {
      if (attempts < maxAttempts) {
        show("Confirming your payment…", "This usually takes a few seconds. Please keep this page open.");
        setTimeout(check, 3000);
      } else {
        show("Payment received? Your file is almost ready.", "We couldn't confirm the download yet. Try again, or email support with your order reference and we'll send your file.");
        if (retry) retry.hidden = false;
      }
    }
    check();
  }

  document.addEventListener("DOMContentLoaded", function () {
    setupBuyButtons();
    setupSuccessPage();
  });
})();
