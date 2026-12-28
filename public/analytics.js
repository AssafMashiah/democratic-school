// Anonymous visit counts for the owner's PostHog project (the one buildingis.art uses).
// Count page views and predefined actions. Never send question text or link targets. Never load this file on /interest or /admin, and never read
// form fields or any other query parameter here.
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

// The label of a shared link, such as ?utm_source=whatsapp. Emails, phone numbers and free text are ignored.
function label(url) {
  const value = url?.searchParams.get("utm_source")?.toLowerCase();
  return /^[a-z][a-z0-9_-]{0,39}$/.test(value) ? value : "";
}

// The id and the label live in this tab only and are replaced after 30 idle minutes, so visits are not linked.
function visit(from) {
  const now = Date.now();
  let id;
  let source = label(new URL(location)) || (from?.origin === location.origin ? label(from) : "");
  try {
    const [saved, last, known] = (sessionStorage.getItem("visit") || "").split(" ");
    const current = saved && now - Number(last) < idle;
    id = current ? saved : visitId(now);
    source ||= current && known || "";
    sessionStorage.setItem("visit", id + " " + now + " " + source);
  } catch {
    id ||= visitId(now);
  }
  return { id, source };
}

function referrer() {
  try {
    return new URL(document.referrer);
  } catch {
    return null;
  }
}

function capture(event, properties) {
  const { id, source } = visit(referrer());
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
        ...(source ? { utm_source: source } : {}),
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
    const tabs = document.querySelector(".event-tabs");
    const view = tabs?.querySelector('[aria-current][href="?view=summary"]') ? "summary" : "event";
    capture("$pageview", {
      ...(internal ? {} : { $referring_domain: from?.hostname || "$direct" }),
      ...(tabs ? { event_view: view } : {})
    });
    document.querySelectorAll(".event-questions details").forEach((item, index) => {
      item.addEventListener("toggle", () => {
        if (item.open) capture("event_question_opened", { event_view: view, question_number: index + 1 });
      });
    });
    document.addEventListener("click", event => {
      const action = event.target.closest?.("a");
      if (!action) return;
      const presentation = tabs && location.pathname !== "/events/2026-12-27" ? "event" : "families";
      if (tabs?.contains(action)) capture("event_tab_clicked", {
        tab: action.matches('[href="?view=summary"]') ? "summary" : "event"
      });
      if (action.matches('a[data-presentation="watch"], a[href="/deck/meeting/"], a[href="/deck/"]')) {
        capture("presentation_clicked", { presentation: action.matches('[href="/deck/"]') ? "school" : presentation });
      }
      if (action.matches('a[data-presentation="pdf"], a[href="/downloads/families-2026-12-27.pdf"]')) {
        capture("presentation_pdf_clicked", { presentation });
      }
      if (!tabs?.contains(action) && action.matches('a[href="/events/2026-12-27?view=summary"], a[href="?view=summary"]')) capture("event_summary_clicked");
      if (action.matches('a[href="/interest"]')) capture("interest_clicked", { placement: action.closest("header") ? "header" : "page" });
    });
  }
}
