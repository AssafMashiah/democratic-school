// Public events and registration. Events are rows in D1, managed from /admin (src/admin.mjs).
import { audit } from "./admins.mjs";
import { familiesRecap } from "./families-recap.mjs";
import { community, isOver, onZoom } from "./community.mjs";
import { audiences } from "./brochure.mjs";
import { withImages } from "./event-images.mjs";
import { groupById, readGroup, saveGroup, withGroup } from "./groups.mjs";
import { json, text } from "./http.mjs";
import { readGoogle } from "./locations.mjs";

// Saved with each registration: which consent text the family agreed to. Raise it when that text changes.
const noticeVersion = "event-registration-v2";
// Where families write to change or delete a registration. The other forms use the SCHOOL_CONTACT secret.
const eventContact = "support@buildingis.art";
export const maxGuests = 10;
export const maxQuestions = 20;

// All columns, so that the site also reads events before the newest migration has run.
// date_taken: an earlier event of the same day, or a fixed page, already has the address with only the date.
const columns = `events.*,
  (SELECT COALESCE(SUM(guests), 0) FROM event_registrations WHERE event_id = events.id) AS registered,
  EXISTS (SELECT 1 FROM events AS other WHERE other.id <> events.id AND (other.path = '/events/' || events.event_date
    OR (other.path IS NULL AND other.event_date = events.event_date AND other.id < events.id))) AS date_taken`;

// "2026-12-27" stays a date. With a time it becomes an ISO timestamp with Israel's offset on that day.
export function israelStart(date, time) {
  if (!time) return date;
  const near = new Date(Date.parse(date + "T" + time + ":00Z") - 2 * 3600e3);
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", timeZoneName: "longOffset" })
    .formatToParts(near).find(part => part.type === "timeZoneName").value.replace("GMT", "");
  return date + "T" + time + ":00" + zone;
}

// Registration closes when the event starts. The event itself stays on the site all day (isOver in community.mjs).
export function isPast(event, now = Date.now()) {
  if (event.start.length > 10) return Date.parse(event.start) < now;
  return event.start < new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" }).format(now);
}

// Legacy rows contain a plain FAQ array. Keep event and recap content separate
// in the existing JSON field so the same audited save covers both tabs. The audience and the Zoom link are there too.
function contentOf(row) {
  try {
    const value = JSON.parse(row.faq || "[]");
    if (Array.isArray(value)) return { questions: value };
    if (value?.version === 1) return { questions: value.questions, recap: value.recap, audience: value.audience, zoom_url: value.zoom_url };
  } catch {}
  return { questions: [] };
}

export function recapOf(event) {
  return event.recap ?? (event.url === "/events/2026-12-27" ? familiesRecap : {});
}

// An empty recap has no page: the event's link stays on its details.
export function hasRecap(event) {
  const { title, intro, watch, pdf, questions } = recapOf(event);
  return Boolean(title || intro || watch || pdf || questions?.length);
}

// Published events that are over and have a recap, newest first, for the events page and the homepage.
export function recapsOf(events, now = Date.now()) {
  return events.filter(event => isOver(event, now) && hasRecap(event))
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
    .map(event => ({ start: event.start, title: recapOf(event).title || "סיכום המפגש · " + event.title, url: event.url + "?view=summary" }));
}

export function validMaterial(link) {
  if (!link || link.length > 1000 || /[\\\s\x00-\x1f]/.test(link)) return false;
  if (/^\/(?!\/)/.test(link)) return true;
  try {
    const url = new URL(link);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

// "/events/2027-01-08". Another event on the same day gets its number too: "/events/2027-01-08-3".
const addressOf = row => row.path || "/events/" + row.event_date + (row.date_taken ? "-" + row.id : "");

export function fromRow(row) {
  return { ...row, ...contentOf(row), url: addressOf(row), start: israelStart(row.event_date, row.event_time), note: row.details };
}

export async function allEvents(env) {
  const { results } = await env.DB.prepare(`SELECT ${columns} FROM events ORDER BY event_date, event_time, id`).bind().all();
  return results.map(fromRow);
}

export async function eventById(env, id) {
  const row = await env.DB.prepare(`SELECT ${columns} FROM events WHERE id = ?`).bind(id).first();
  return row ? fromRow(row) : null;
}

// Published events. The site keeps working on the built-in list while the database is missing or not migrated yet.
export async function loadEvents(env) {
  if (!env.DB) return community.events;
  try {
    return (await allEvents(env)).filter(event => event.published);
  } catch {
    console.error("Events could not be read");
    return community.events;
  }
}

// "/events/2" and "/events/2027-01-08-2" always lead to event 2, so shared links and printed codes keep working.
export async function findEvent(env, route) {
  const events = await loadEvents(env);
  const id = route.match(/^\/events\/(?:\d{4}-\d\d-\d\d-)?(\d{1,9})$/)?.[1];
  const event = events.find(event => event.url === route) || events.find(event => String(event.id) === id) ||
    events.find(event => "/events/" + event.event_date === route);
  return withGroup(env, await withImages(env, event));
}

export function registrationForm(event, accepting) {
  if (!event.registration_open || isPast(event)) return "";
  if (event.capacity !== null && event.registered >= event.capacity) {
    return '<section class="form-card registration"><h2>הרשמה למפגש</h2><p>כל המקומות למפגש נתפסו.</p></section>';
  }
  return `<form class="form-card registration" id="event-form" method="post" action="/api/event-registration">
<h2>הרשמה למפגש</h2>
${accepting ? "" : "<p>תצוגה מקדימה בלבד. השליחה אינה פעילה.</p>"}
<input type="hidden" name="event" value="${event.id}">
<div hidden><label>אין למלא שדה זה<input name="website" tabindex="-1" autocomplete="off"></label></div>
<div class="fields"><label class="wide">שם מלא<input name="parent" autocomplete="name" maxlength="100" required></label>
<strong class="wide">איך נוכל ליצור איתכם קשר? יש למלא לפחות אחד מהשדות.</strong>
<label>טלפון<input type="tel" name="phone" dir="ltr" maxlength="24" autocomplete="tel"></label>
<label>דוא״ל<input type="email" name="email" dir="ltr" maxlength="254" autocomplete="email"></label>
<label>כמה תגיעו, כולל ילדים?<input type="number" name="guests" min="1" max="${maxGuests}" value="1" required></label>
<label>משהו שחשוב שנדע? (רשות)<input name="note" maxlength="300"></label></div>
<label class="consent"><input type="checkbox" name="consent" value="yes" required><span>אני מסכים/ה שהנהגת ההורים תשמור את הפרטים שמילאתי ותפנה אליי בנוגע למפגש הזה.</span></label>
<p>לשינוי, לביטול או למחיקת הפרטים: <a href="mailto:${eventContact}">${eventContact}</a></p>
<button class="button" type="submit"${accepting ? "" : " disabled"}>הרשמה</button>
<p id="form-result" role="status" tabindex="-1"></p></form>
<script type="module" src="/interest-form-v4.js?rev=events"></script>`;
}

// One registration per phone (or email) for each event, so a second tap does not take more seats.
function contactKey(phone, email) {
  return phone ? phone.replace(/^\+?972/, "0") : email.toLowerCase();
}

// The caller (submit in worker.mjs) has already checked the origin, rate limit, honeypot, phone and email.
export async function register(env, data, { phone, email }) {
  const id = text(data.get("event"));
  const parent = text(data.get("parent"));
  const note = text(data.get("note"));
  const guests = text(data.get("guests"));
  if (!/^[0-9]{1,9}$/.test(id) || !parent || parent.length > 100 || note.length > 300 ||
      !/^[0-9]{1,2}$/.test(guests) || +guests < 1 || +guests > maxGuests || data.get("consent") !== "yes") {
    return json({ message: "יש למלא שם ומספר משתתפים ולאשר יצירת קשר." }, 400);
  }
  try {
    const event = await eventById(env, +id);
    if (!event?.published || !event.registration_open || isPast(event)) {
      return json({ message: "ההרשמה למפגש סגורה." }, 409);
    }
    // The seat count is part of the insert, so two families cannot take the last seat together.
    const result = await env.DB.prepare(`INSERT INTO event_registrations
      (event_id, contact_key, parent, phone, email, guests, note, notice_version)
      SELECT id, ?, ?, ?, ?, ?, ?, ? FROM events WHERE id = ? AND published = 1 AND registration_open = 1 AND (capacity IS NULL OR
        capacity >= ? + (SELECT COALESCE(SUM(guests), 0) FROM event_registrations WHERE event_id = events.id))
      ON CONFLICT DO NOTHING`)
      .bind(contactKey(phone, email), parent, phone || null, email || null, +guests, note, noticeVersion, +id, +guests).run();
    if (!result.meta.changes && event.capacity !== null && event.registered + +guests > event.capacity) {
      return json({ message: "לא נשארו מספיק מקומות למפגש." }, 409);
    }
    // The same answer for a repeated contact: it must not reveal who is registered.
    return json({ message: "תודה! ההרשמה התקבלה. אם כבר נרשמתם עם אותם פרטי קשר, ההרשמה הראשונה נשמרה." });
  } catch {
    console.error("Event registration could not be saved");
    return json({ message: "ההרשמה לא נשמרה. אפשר לנסות שוב." }, 503);
  }
}

// The admin form and the MCP server (src/mcp.mjs) both go through checkEvent and saveEvent.
const lines = value => String(value ?? "").replace(/\r\n?/g, "\n").trim();

function pairs(data, prefix = "") {
  const answers = data.getAll(prefix + "answer");
  return data.getAll(prefix + "question").map((question, index) => ({ question: text(question), answer: lines(answers[index]) }))
    .filter(({ question, answer }) => question || answer);
}

// Visitors follow this link from the site, so only Zoom is accepted. An invitation can be pasted whole: only the link is kept.
export const zoomLink = value => (text(value).match(/https:\/\/[^\s<>"\\]+/g) || []).find(link => {
  if (link.length > 1000 || !URL.canParse(link)) return false;
  const { hostname, pathname, username, password, port } = new URL(link);
  return /^([a-z0-9-]+\.)*zoom\.(us|com)$/.test(hostname) && pathname.length > 1 && !username && !password && !port;
});

const missingGroup = "קבוצת הוואטסאפ שנבחרה לא נמצאה.";

// readEvent, and a check that the chosen WhatsApp group still exists.
export async function checkEvent(env, data, previousRecap) {
  const { values, error } = readEvent(data, previousRecap);
  const id = values.whatsapp_group_id;
  return { values, error: error || (typeof id === "number" && !await groupById(env, id) ? missingGroup : undefined) };
}

function readEvent(data, previousRecap) {
  const questions = pairs(data);
  const recap = data.has("recap_title") ? {
    title: text(data.get("recap_title")), intro: lines(data.get("recap_intro")),
    watch: text(data.get("recap_watch")), pdf: text(data.get("recap_pdf")),
    questions: pairs(data, "recap_"),
  } : previousRecap;
  const allPairs = [...questions, ...(recap?.questions || [])];
  const audience = text(data.get("audience")) || undefined;
  const google = readGoogle(data);
  const typedZoom = text(data.get("zoom_url"));
  const zoom_url = zoomLink(typedZoom);
  const group = text(data.get("whatsapp_group_id"));
  const newGroup = group === "new" ? readGroup(data, "group_") : null;
  const values = {
    title: text(data.get("title")),
    event_date: text(data.get("event_date")),
    event_time: text(data.get("event_time")) || null,
    location: text(data.get("location")) || (zoom_url ? onZoom : ""),
    zoom_url: zoom_url ?? typedZoom,
    ...google.values,
    details: lines(data.get("details")),
    questions,
    recap,
    audience,
    faq: JSON.stringify(recap || audience || zoom_url ? { version: 1, questions, recap, audience, zoom_url } : questions),
    published: data.get("published") ? 1 : 0,
    registration_open: data.get("registration_open") ? 1 : 0,
    capacity: text(data.get("capacity")) || null,
    whatsapp_group_id: /^[1-9]\d{0,8}$/.test(group) ? +group : group || null,
    ...(newGroup ? { new_group: newGroup.values } : {}),
  };
  const date = /^20\d\d-\d\d-\d\d$/.test(values.event_date) ? new Date(values.event_date + "T00:00:00Z") : null;
  let error;
  if (typedZoom && !zoom_url) error = "הקישור צריך להיות קישור של זום שמתחיל ב־https, למשל https://zoom.us/j/…";
  else if (!values.title || values.title.length > 120 || !values.location || values.location.length > 200) error = "יש למלא שם ומקום.";
  else if (audience && !Object.hasOwn(audiences, audience)) error = "יש לבחור למי המפגש.";
  else if (google.error) error = google.error;
  else if (newGroup?.error) error = newGroup.error;
  else if (!newGroup && typeof values.whatsapp_group_id === "string") error = missingGroup;
  else if (!date || Number.isNaN(+date) || date.toISOString().slice(0, 10) !== values.event_date) error = "התאריך אינו תקין.";
  else if (values.event_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.event_time)) error = "השעה אינה תקינה.";
  else if (values.details.length > 2000) error = "הפרטים ארוכים מ־2,000 תווים.";
  else if (recap && (recap.title.length > 120 || recap.intro.length > 2000)) error = "כותרת הסיכום מוגבלת ל־120 תווים והסיכום ל־2,000.";
  else if ([recap?.watch, recap?.pdf].some(link => link && !validMaterial(link))) error = "יש להזין קישור באתר או כתובת HTTPS תקינה.";
  else if (questions.length > maxQuestions || recap?.questions.length > maxQuestions) error = `אפשר להוסיף עד ${maxQuestions} שאלות.`;
  else if (allPairs.some(({ question, answer }) => !question || !answer)) error = "לכל שאלה צריך למלא גם תשובה, ולכל תשובה גם שאלה.";
  else if (allPairs.some(({ question, answer }) => question.length > 200 || answer.length > 2000)) error = "שאלה יכולה לכלול עד 200 תווים, ותשובה עד 2,000.";
  else if (values.capacity && (!/^[1-9]\d{0,3}$/.test(values.capacity) || +values.capacity > 5000)) error = "מספר המקומות צריך להיות בין 1 ל־5,000.";
  else if (values.capacity) values.capacity = +values.capacity;
  return { values, error };
}

const savedFields = ["title", "event_date", "event_time", "location", "google_address", "map_url", "details", "published", "registration_open", "capacity", "faq", "whatsapp_group_id"];

// Creates an event, or updates the one with this id. Returns its id. A new WhatsApp group is saved first, for other events too.
export async function saveEvent(env, user, values, id, source = "") {
  const group = values.new_group ? await saveGroup(env, user, values.new_group, undefined, source) : values.whatsapp_group_id;
  const fields = savedFields.map(name => name === "whatsapp_group_id" ? group : values[name]);
  const [saved] = await env.DB.batch(id ? [
    env.DB.prepare(`UPDATE events SET ${savedFields.map(name => name + " = ?").join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(...fields, id),
    audit(env, user, source + "event.update", id),
  ] : [
    env.DB.prepare(`INSERT INTO events (${savedFields.join(", ")}) VALUES (${savedFields.map(() => "?").join(", ")})`).bind(...fields),
    audit(env, user, source + "event.create"),
  ]);
  return id ?? saved.meta.last_row_id;
}
