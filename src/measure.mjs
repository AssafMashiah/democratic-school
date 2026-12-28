// Counts how often each form is opened and completed, by the label of the link that led to it.
// The two team pages have a form at their end, so only their completed forms count: opening them is not opening a form.
// The Worker sends the counts itself, so no script runs beside a form. Only the page's path, the site's name and the
// utm_source label are sent. Never pass anything from the form, the visitor's address or browser, or an id that links
// one count to another.
const hosts = ["hertzel.co.il", "www.hertzel.co.il", "school.buildingis.art"];
const formPage = /^\/(?:interest|parents|teachers|faculty|school\/team|events\/[0-9-]{1,20})$/;

// The same rule as in public/analytics.js, so that a label works on every page. Emails, phones and free text do not fit.
export const isLabel = value => /^[a-z][a-z0-9_-]{0,39}$/.test(value);

function label(url) {
  const value = url?.searchParams.get("utm_source")?.toLowerCase() ?? "";
  return isLabel(value) ? value : "";
}

function referrer(request, url) {
  try {
    const from = new URL(request.headers.get("Referer"));
    return from.origin === url.origin ? from : null;
  } catch {
    return null;
  }
}

function send(event, request, url, page, source, context) {
  if (!context?.waitUntil || !hosts.includes(url.hostname) || !formPage.test(page)) return;
  if (request.headers.get("Sec-GPC") === "1" || request.headers.get("DNT") === "1") return;
  context.waitUntil(fetch("https://eu.i.posthog.com/i/v0/e/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({
      api_key: "phc_clbczde8R7nhDG5DotKjfobXyzz5RIqeFupxH96ZjHl",
      event,
      properties: {
        distinct_id: crypto.randomUUID(),
        $current_url: url.origin + page,
        $host: url.hostname,
        $pathname: page,
        $process_person_profile: false,
        $geoip_disable: true,
        site: "democratic-school",
        ...(source ? { utm_source: source } : {}),
      },
    }),
  }).catch(() => {}));
}

// A person opened the page of a form. Link previews in chats and most robots do not say that they load a document.
export function countOpened(request, url, context) {
  if (request.method !== "GET" || request.headers.get("Sec-Fetch-Dest") !== "document" || request.headers.has("Sec-Purpose")) return;
  send("form_opened", request, url, url.pathname, label(url) || label(referrer(request, url)), context);
}

// A form was saved. The page it was sent from says which form it is and holds the label.
export function countCompleted(request, url, context) {
  const from = referrer(request, url);
  if (from) send("form_completed", request, url, from.pathname, label(from), context);
}
