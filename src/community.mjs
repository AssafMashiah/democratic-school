// Use ISO timestamps including Israel's UTC offset. Only publish public information.
export const community = {
  whatsapp: "https://chat.whatsapp.com/J2OVbamUMOaBk4xh8rHwIo",
  events: [
    { title: "חשיפת החטיבה למשפחות בהרצליה", start: "2026-12-27", url: "/events/2026-12-27",
      location: "בית החינוך הדמוקרטי ע״ש יאנוש קורצ׳אק, פארק הרצליה שלב ב׳, ז׳בוטינסקי 29, הרצליה 4680001",
      note: "שעת המפגש תפורסם בהמשך." }
  ],
  materials: [
    { title: "תכנון הלמידה בחטיבה", url: "/pedagogy", detail: "יום לדוגמה, חונכות אישית ותיק עבודות" }
  ]
};

export function renderCommunity(escape, data = community, now = Date.now()) {
  const timeZone = "Asia/Jerusalem";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
  const dateOnly = e => e.start.length === 10;
  const day = new Intl.DateTimeFormat("he-IL", { timeZone, dateStyle: "full" });
  const events = data.events.filter(e => dateOnly(e) ? e.start >= today : Date.parse(e.start) >= now)
    .sort((a,b) => Date.parse(a.start) - Date.parse(b.start));
  const date = new Intl.DateTimeFormat("he-IL", {
    timeZone, dateStyle: "full", timeStyle: "short"
  });
  const when = e => '<time datetime="' + escape(e.start) + '">' + (dateOnly(e) ? day : date).format(new Date(e.start)) + '</time>';
  const reveal = data.events.find(e => e.url === "/events/2026-12-27");
  const invite = data.whatsapp;
  const request = "https://wa.me/972549319574?text=" + encodeURIComponent("שלום אסף, אשמח לקבל קישור לקבוצת העדכונים של החטיבה");
  return {
    WHATSAPP: '<a href="' + escape(invite || request) + '">' +
      (invite ? "הצטרפות לקבוצת העדכונים בוואטסאפ" : "בקשת קישור לקבוצת העדכונים בוואטסאפ מאסף") + '</a>',
    NEXT_URL: escape(events[0]?.url || "/calendar"),
    REVEAL_DATE: reveal ? when(reveal) : "",
    REVEAL_LOCATION: reveal ? escape(reveal.location) : "",
    REVEAL_NOTE: reveal && today <= reveal.start ? escape(reveal.note) : "המפגש עבר.",
    NEXT: events.length ? 'המפגש הבא · ' + escape(events[0].title) + '<br>' + when(events[0]) : "לוח מפגשים ומסמכי תכנון ←",
    EVENTS: events.map(e => '<article>' + when(e) + '<h3>' + escape(e.title) + '</h3>' + escape(e.location) +
      (e.note ? '<p>' + escape(e.note) + '</p>' : '') +
      (e.url ? '<a class="button" href="' + escape(e.url) + '">לפרטי המפגש ולניווט ←</a>' : '') + '</article>').join("") ||
      "<p>עדיין לא נקבע מועד למפגש הבא. נעדכן כאן ובקבוצת הוואטסאפ.</p>",
    MATERIALS: data.materials.map(m => '<article><h3><a href="' + escape(m.url) + '">' + escape(m.title) + '</a></h3>' + escape(m.detail) + '</article>').join("")
  };
}
