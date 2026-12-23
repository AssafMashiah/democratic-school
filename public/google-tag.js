// Google Analytics page views. The Worker adds this script only to pages without a form,
// and only when GOOGLE_TAG_ID is set. See "Analytics" in AGENTS.md.
if (!navigator.globalPrivacyControl && navigator.doNotTrack !== "1") {
  const id = document.currentScript.dataset.id;
  // Keep only campaign parameters, so nothing else in an address reaches Google.
  const page = new URL(location.pathname, location.origin);
  for (const [name, value] of new URLSearchParams(location.search)) {
    if (/^utm_(?:source|medium|campaign|term|content|id)$/.test(name)) page.searchParams.set(name, value);
  }
  // A visit from another page of the site, such as /admin, is sent without its path.
  const referrer = document.referrer.startsWith(location.origin + "/") ? location.origin + "/" : document.referrer;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted",
  });
  window.gtag("js", new Date());
  window.gtag("config", id, {
    page_location: page.href,
    page_referrer: referrer,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
  document.head.append(script);
}
