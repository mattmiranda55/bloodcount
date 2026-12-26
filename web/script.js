// Bloodcount tracking script. Uses no cookies or browser storage.
(function () {
  var me = document.currentScript;
  var site = me && me.getAttribute("data-site");
  if (!site) return;
  var target = new URL("/api/send", me.src).href;
  var zone = "";
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
  var last = "";
  var from = document.referrer;

  function send(name) {
    var body = { site: site, url: location.href, referrer: from, name: name || "", zone: zone };
    // A plain-text body avoids a second "preflight" request from other domains.
    try {
      fetch(target, { method: "POST", body: JSON.stringify(body), keepalive: true, mode: "no-cors", credentials: "omit" })
        .catch(function () {});
    } catch (e) {}
  }

  function view() {
    var here = location.pathname + location.search;
    if (here === last) return;
    last = here;
    send("");
    from = location.href;
  }

  // Single-page apps change the address without loading a page.
  ["pushState", "replaceState"].forEach(function (key) {
    var original = history[key];
    history[key] = function () {
      var result = original.apply(this, arguments);
      setTimeout(view, 0);
      return result;
    };
  });
  addEventListener("popstate", view);

  // <button data-track="signup"> records an event without writing any script.
  document.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest("[data-track]");
    if (el) send(el.getAttribute("data-track"));
  }, true);

  window.bloodcount = { track: function (name) { if (name) send(String(name)); } };
  if (document.visibilityState === "prerender") {
    document.addEventListener("visibilitychange", view, { once: true });
  } else view();
})();
