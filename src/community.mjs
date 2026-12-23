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

// The event for search engines (schema.org), as data and not as a script that runs.
function eventData(event, origin) {
  return '<script type="application/ld+json">' + JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    startDate: event.start,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: { "@type": "Place", name: event.location.split(",")[0], address: event.google_address || event.location, hasMap: mapUrl(event) },
    image: [origin + "/images/og-event.jpg"],
    description: event.note || event.title,
    url: origin + event.url,
  }).replaceAll("<", "\\u003c") + "</script>";
}

export function renderCommunity(escape, data = community, now = Date.now(), current = undefined, origin = "") {
  const timeZone = "Asia/Jerusalem";
  const dateOnly = e => e.start.length === 10;
  const day = new Intl.DateTimeFormat("he-IL", { timeZone, dateStyle: "full" });
  const events = data.events.filter(e => !isOver(e, now))
    .sort((a,b) => Date.parse(a.start) - Date.parse(b.start));
  const date = new Intl.DateTimeFormat("he-IL", {
    timeZone, dateStyle: "full", timeStyle: "short"
  });
  const when = e => '<time datetime="' + escape(e.start) + '">' + (dateOnly(e) ? day : date).format(new Date(e.start)) + '</time>';
  const invite = data.whatsapp;
  const request = "https://wa.me/972549319574?text=" + encodeURIComponent("שלום אסף, אשמח לקבל קישור לקבוצת העדכונים של החטיבה");
  return {
    WHATSAPP: '<a href="' + escape(invite || request) + '">' +
      (invite ? "הצטרפות לקבוצת העדכונים בוואטסאפ" : "בקשת קישור לקבוצת העדכונים בוואטסאפ מאסף") + '</a>',
    NEXT_URL: escape(events[0]?.url || "/calendar"),
    EVENT_TITLE: current ? escape(current.title) : "",
    EVENT_URL: current ? escape(current.url) : "",
    EVENT_DATE: current ? when(current) : "",
    EVENT_WHEN: current ? escape((dateOnly(current) ? day : date).format(new Date(current.start))) : "",
    EVENT_DATA: current ? eventData(current, origin) : "",
    EVENT_LOCATION: current ? escape(current.location) : "",
    EVENT_NOTE: current && !isOver(current, now) ? escape(current.note || "") : "המפגש עבר.",
    EVENT_MAP: current ? escape(mapUrl(current)) : "",
    NEXT: events.length ? 'המפגש הבא · ' + escape(events[0].title) + '<br>' + when(events[0]) : "לוח מפגשים ומסמכי תכנון ←",
    EVENTS: events.map(e => '<article>' + when(e) + '<h3>' + escape(e.title) + '</h3>' + escape(e.location) +
      (e.note ? '<p>' + escape(e.note.split("\n")[0]) + '</p>' : '') +
      (e.url ? '<a class="button" href="' + escape(e.url) + '">' + (e.registration_open ? "לפרטים ולהרשמה ←" : "לפרטי המפגש ולניווט ←") + '</a>' : '') + '</article>').join("") ||
      "<p>עדיין לא נקבע מועד למפגש הבא. נעדכן כאן ובקבוצת הוואטסאפ.</p>",
    MATERIALS: data.materials.map(m => '<article><h3><a href="' + escape(m.url) + '">' + escape(m.title) + '</a></h3>' + escape(m.detail) + '</article>').join("")
  };
}
