// Public events and registration. Events are rows in D1, managed from /admin (src/admin.mjs).
import { community } from "./community.mjs";
import { withImages } from "./event-images.mjs";
import { json, text } from "./http.mjs";

const noticeVersion = "event-registration-v1";
export const maxGuests = 10;

// All columns, so that the site also reads events before the newest migration has run.
const columns = `events.*,
  (SELECT COALESCE(SUM(guests), 0) FROM event_registrations WHERE event_id = events.id) AS registered`;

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

function questionsOf(row) {
  try {
    return JSON.parse(row.faq || "[]");
  } catch {
    return [];
  }
}

export function fromRow(row) {
  return { ...row, questions: questionsOf(row), url: row.path || "/events/" + row.id, start: israelStart(row.event_date, row.event_time), note: row.details };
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

export async function findEvent(env, route) {
  return withImages(env, (await loadEvents(env)).find(event => event.url === route || "/events/" + event.id === route));
}

export function registrationForm(event, accepting, controller, contact) {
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
<label class="consent"><input type="checkbox" name="consent" value="yes" required><span>אני מסכים/ה ש${controller || "מארגני המפגש"} ישמור את הפרטים שמילאתי ויפנה אליי בנוגע למפגש הזה.</span></label>
${contact ? `<p>לשינוי, לביטול או למחיקת הפרטים: <a href="mailto:${contact}">${contact}</a></p>` : ""}
<button class="button" type="submit"${accepting ? "" : " disabled"}>הרשמה ←</button>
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
