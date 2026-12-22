// Anonymous visit counts for the owner's PostHog project (the one buildingis.art uses).
// Only page paths, the referring site's name and clicks towards the interest form are sent.
// Never load this file on /interest or /admin, and never read form fields or query strings here.
const hosts = ["hertzel.co.il", "www.hertzel.co.il", "school.buildingis.art"];
const idle = 30 * 60 * 1000;

// PostHog groups events into visits only when the id is a version 7 UUID.
function visitId(now) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 6; i++) bytes[i] = Math.floor(now / 256 ** (5 - i)) % 256;
  bytes[6] = 0x70 | (bytes[6] & 0x0f);
  bytes[8] = 0x80 | (bytes[8] & 0x3f);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
    .replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

// The id lives in this tab only and is replaced after 30 idle minutes, so visits are not linked.
function visit() {
  const now = Date.now();
  let id;
  try {
    const [saved, last] = (sessionStorage.getItem("visit") || "").split(" ");
    id = saved && now - Number(last) < idle ? saved : visitId(now);
    sessionStorage.setItem("visit", id + " " + now);
  } catch {
    id ||= visitId(now);
  }
  return id;
}

function referrer() {
  try {
    return new URL(document.referrer);
  } catch {
    return null;
  }
}

function capture(event, properties) {
  const id = visit();
  fetch("https://eu.i.posthog.com/i/v0/e/", {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({
      api_key: "phc_clbczde8R7nhDG5DotKjfobXyzz5RIqeFupxH96ZjHl",
      event,
      properties: {
        distinct_id: id,
        $session_id: id,
        $current_url: location.origin + location.pathname,
        $host: location.hostname,
        $pathname: location.pathname,
        $device_type: innerWidth < 768 ? "Mobile" : "Desktop",
        $process_person_profile: false,
        $geoip_disable: true,
        site: "democratic-school",
        ...properties
      }
    })
  }).catch(() => {});
}

if (hosts.includes(location.hostname) && !navigator.globalPrivacyControl && navigator.doNotTrack !== "1") {
  const from = referrer();
  if (location.pathname === "/thanks") {
    // The form sends the visitor here only after it was saved. A reload is not another form.
    const opened = performance.getEntriesByType("navigation")[0]?.type;
    if (from?.origin === location.origin && from.pathname === "/interest" && opened === "navigate") {
      capture("interest_submitted");
    }
  } else {
    const internal = hosts.includes(from?.hostname);
    capture("$pageview", internal ? {} : { $referring_domain: from?.hostname || "$direct" });
    document.addEventListener("click", event => {
      const link = event.target.closest?.('a[href="/interest"]');
      if (link) capture("interest_clicked", { placement: link.closest("header") ? "header" : "page" });
    });
  }
}
