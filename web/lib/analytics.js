/* firmloop analytics
   - Vercel Web Analytics: page views, referrers, countries, devices (cookieless), on the firmloop project.
   - Microsoft Clarity: heatmaps, recordings and the events below. Typed text is masked, and the API key
     field is a password input marked data-clarity-mask, so a key is never recorded.
   - Events: generate (Build it or a demo), each download, Flash over USB, the GitHub links, the key dialog.
     No event ever carries a key, an idea's text or anything a visitor typed.
   Works on firmloop.vercel.app and under anshmamgain.com/firmloop/ (paths are relative to the page). */

(() => {
  "use strict";
  const CLARITY_ID = "zpgxd6n9as"; // same Clarity project as anshmamgain.com

  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };

  // Relative to this page, so behind the /firmloop rewrite the beacons still reach this project.
  const base = new URL(".", location.href).pathname;
  const va = document.createElement("script");
  va.defer = true;
  va.src = base + "_vercel/insights/script.js";
  va.dataset.endpoint = base + "_vercel/insights";
  document.head.appendChild(va);

  const c = document.createElement("script");
  c.async = true;
  c.src = "https://www.clarity.ms/tag/" + CLARITY_ID;
  document.head.appendChild(c);
  window.clarity("set", "app", "firmloop");

  // First touch of the visit: UTM tags and referrer ride along with every event.
  let src = {};
  try { src = JSON.parse(sessionStorage.getItem("fl_src") || "null") || {}; } catch (e) { src = {}; }
  if (!src.landing) {
    const q = new URLSearchParams(location.search);
    ["utm_source", "utm_medium", "utm_campaign", "utm_content"].forEach((k) => { if (q.get(k)) src[k] = q.get(k).slice(0, 80); });
    src.referrer = document.referrer ? new URL(document.referrer).hostname : "direct";
    src.landing = location.pathname;
    try { sessionStorage.setItem("fl_src", JSON.stringify(src)); } catch (e) {}
  }
  Object.entries(src).forEach(([k, v]) => window.clarity("set", k, String(v)));

  /** One call per event: Clarity gets the event name (prefixed, since the project is shared) and tags;
      Vercel gets it too (custom events count on Pro plans, page views on every plan). */
  const track = (name, data = {}) => {
    const event = "firmloop_" + name;
    window.clarity("event", data.what ? `${event}:${data.what}` : event);
    Object.entries(data).forEach(([k, v]) => window.clarity("set", `fl_${k}`, String(v)));
    window.va("event", { name: event, data: { ...data, utm_source: src.utm_source || "", referrer: src.referrer || "" } });
  };
  window.flTrack = track;

  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href*='github.com']");
    if (a) track("github_click", { where: a.closest("header") ? "header" : a.closest("footer") ? "footer" : "page" });
  }, { capture: true });
})();
