import { logoTag, shareTags } from "./event-images.mjs";
import { richText, withLinks, withoutLinks } from "./rich-text.mjs";

// Use ISO timestamps including Israel's UTC offset. Only publish public information.
export const community = {
  whatsapp: "https://chat.whatsapp.com/J2OVbamUMOaBk4xh8rHwIo",
  // Shown only when the database cannot be read. Events are managed in /admin.
  events: [
    { title: "חשיפת החטיבה למשפחות בהרצליה", start: "2026-12-27", url: "/events/2026-12-27",
      location: "בית החינוך הדמוקרטי ע״ש יאנוש קורצ׳אק, פארק הרצליה שלב ב׳, ז׳בוטינסקי 29, הרצליה 4680001",
      google_address: "Jabotinski St 29, Herzliya, 4680001, Israel",
      note: "שעת המפגש תפורסם בהמשך." }
  ],
  materials: [
    { title: "תכנון הלמידה בחטיבה", url: "/pedagogy", detail: "יום לדוגמה, חונכות אישית ותיק עבודות" }
  ]
};

// An event stays on the site until its day ends in Israel, so its schedule is there while it takes place.
export function isOver(event, now = Date.now()) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" });
  return day.format(new Date(event.start)) < day.format(now);
}

// Where the navigation button leads: the link from the admin, or a search for the Google location or the place.
export function mapUrl(event) {
  if (event.map_url) return event.map_url;
  const known = community.events.find(e => e.location === event.location);
  return "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(event.google_address || known?.google_address || event.location);
}

// An event with a Zoom link takes place there, so the site shows the link and not the address or the map.
export const onZoom = "מפגש בזום";
export const placeName = event => event.zoom_url ? onZoom : event.location;

// Facts for search engines (schema.org), as data and not as a script that runs.
const dataScript = data => '<script type="application/ld+json">' +
  JSON.stringify({ "@context": "https://schema.org", ...data }).replaceAll("<", "\\u003c") + "</script>";

function eventData(event, origin) {
  const images = [event.background, event.logo].filter(Boolean).map(image => origin + image.url);
  return dataScript({
    "@type": "Event",
    name: event.title,
    startDate: event.start,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: `https://schema.org/${event.zoom_url ? "Online" : "Offline"}EventAttendanceMode`,
    location: event.zoom_url ? { "@type": "VirtualLocation", url: event.zoom_url } : { "@type": "Place", name: event.location.split(",")[0], address: event.google_address || event.location, hasMap: mapUrl(event) },
    image: images.length ? images : [origin + "/images/og-event.jpg"],
    description: event.note || event.title,
    url: origin + event.url,
  }) + (event.questions?.length ? dataScript({
    "@type": "FAQPage",
    mainEntity: event.questions.map(({ question, answer }) =>
      ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } })),
  }) : "");
}

// The text under the title in search results and shared links: when, where, and as much of the details as fits.
function summary(event, when) {
  const full = [when + ", " + placeName(event), withoutLinks(event.note || "").trim().replace(/\s*\n\s*/gu, " · ")].filter(Boolean).join(". ").replace(/\s+/gu, " ");
  return full.length <= 200 ? full : full.slice(0, 199).replace(/\s+\S*$/u, "") + "…";
}

const questionList = (event, escape) => event.questions?.length ? '<section class="answers event-questions"><h2>שאלות ותשובות</h2>' +
  event.questions.map(({ question, answer }) =>
    '<details><summary>' + escape(question) + '</summary><div class="event-text">' + richText(answer, escape) + '</div></details>').join("") + '</section>' : "";

// The first part of an address is the name of the place.
function place(event, escape) {
  const [name, ...rest] = placeName(event).split(",");
  return '<strong>' + withLinks(name, escape) + '</strong>' + (rest.length ? '<span>' + withLinks(rest.join(",").trim(), escape) + '</span>' : "");
}

const details = html => html && '<section class="event-card event-details"><h2>פרטי המפגש</h2><div class="event-text">' + html + '</div></section>';

export function renderCommunity(escape, data = community, now = Date.now(), current = undefined, origin = "") {
  const timeZone = "Asia/Jerusalem";
  const dateOnly = e => e.start.length === 10;
  const day = new Intl.DateTimeFormat("he-IL", { timeZone, dateStyle: "full" });
  const events = data.events.filter(e => !isOver(e, now))
    .sort((a,b) => Date.parse(a.start) - Date.parse(b.start));
  const recaps = data.recaps || [];
  const date = new Intl.DateTimeFormat("he-IL", {
    timeZone, dateStyle: "full", timeStyle: "short"
  });
  const plainWhen = e => (dateOnly(e) ? day : date).format(new Date(e.start));
  const when = e => '<time datetime="' + escape(e.start) + '">' + plainWhen(e) + '</time>';
  const shortDay = new Intl.DateTimeFormat("he-IL", { timeZone, dateStyle: "short" });
  const part = (e, options) => new Intl.DateTimeFormat("he-IL", { timeZone, ...options }).format(new Date(e.start));
  const invite = data.whatsapp;
  const request = "https://wa.me/972549319574?text=" + encodeURIComponent("שלום אסף, אשמח לקבל קישור לקבוצת העדכונים של החטיבה");
  return {
    WHATSAPP: '<a href="' + escape(invite || request) + '">' +
      (invite ? "הצטרפות לקבוצת העדכונים בוואטסאפ" : "בקשת קישור לקבוצת העדכונים בוואטסאפ מאסף") + '</a>',
    NEXT_URL: escape(events[0]?.url || recaps[0]?.url || "/calendar"),
    EVENT_TITLE: current ? escape(current.title) : "",
    EVENT_URL: current ? escape(current.url) : "",
    EVENT_DATE: current ? when(current) : "",
    EVENT_SHARE_TITLE: current ? escape(current.title + " | " + shortDay.format(new Date(current.start))) : "",
    EVENT_SUMMARY: current ? escape(summary(current, plainWhen(current))) : "",
    EVENT_SHARE: current ? shareTags(current, origin) : "",
    EVENT_LOGO: current ? logoTag(current) : "",
    EVENT_QUESTIONS: current ? questionList(current, escape) : "",
    EVENT_DATA: current ? eventData(current, origin) : "",
    EVENT_LEAF: current ? '<span class="leaf" aria-hidden="true"><span>' + part(current, { month: "long" }) + '</span><span>' + part(current, { day: "numeric" }).replace(/\D/gu, "") + '</span></span>' : "",
    EVENT_WHEN: current ? '<time datetime="' + escape(current.start) + '"><strong>' + part(current, { weekday: "long", day: "numeric", month: "long" }) + '</strong><span>' +
      (dateOnly(current) ? part(current, { year: "numeric" }) : "בשעה " + part(current, { timeStyle: "short" })) + '</span></time>' : "",
    EVENT_LOCATION: current ? place(current, escape) : "",
    EVENT_NOTE: details(current && !isOver(current, now) ? richText(current.rest ?? current.note ?? "", escape) : "<p>המפגש עבר.</p>"),
    EVENT_GO: current ? '<a class="secondary" href="' + escape(current.zoom_url || mapUrl(current)) + '">' + (current.zoom_url ? "כניסה לזום" : "ניווט במפות Google") + '</a>' : "",
    NEXT: events.length ? 'המפגש הבא · ' + escape(events[0].title) + '<br>' + when(events[0]) : recaps.length ? escape(recaps[0].title) + '<br>' + when(recaps[0]) : "ללוח המפגשים ←",
    EVENTS: events.map(e => '<article>' + when(e) + '<h3>' + escape(e.title) + '</h3>' + escape(placeName(e)) +
      (e.note ? '<p>' + withLinks(e.note.split("\n")[0], escape) + '</p>' : '') +
      (e.url ? '<div class="event-links"><a class="button" href="' + escape(e.url) + '">' + (e.registration_open ? "לפרטים ולהרשמה ←" : e.zoom_url ? "לפרטי המפגש ←" : "לפרטי המפגש ולניווט ←") + '</a>' +
        '<a class="share" href="' + escape("https://wa.me/?text=" + encodeURIComponent(e.title + "\n" + plainWhen(e) + "\n" + origin + e.url)) + '">שיתוף בוואטסאפ</a></div>' : '') + '</article>').join("") ||
      "<p>עדיין לא נקבע מועד למפגש הבא. נעדכן כאן ובקבוצת הוואטסאפ.</p>",
    RECAPS: recaps.length ? '<section class="form-card recaps"><h2>סיכומי מפגשים</h2>' + recaps.map(e => '<article>' + when(e) + '<h3>' + escape(e.title) +
      '</h3><a class="button" href="' + escape(e.url) + '">לסיכום המפגש</a></article>').join("") + '</section>' : "",
    MATERIALS: data.materials.map(m => '<article><h3><a href="' + escape(m.url) + '">' + escape(m.title) + '</a></h3>' + escape(m.detail) + '</article>').join("")
  };
}
