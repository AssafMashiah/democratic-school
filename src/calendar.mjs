// The public calendar: a list and a month view on /calendar, and /calendar.ics, which calendar apps follow.
// Everything comes from the published events. Name every field that goes out; never spread a database row.
import { allEvents } from "./events.mjs";
import { community, isOver } from "./community.mjs";
import { escapeHtml, respond } from "./http.mjs";

export const feedPath = "/calendar.ics";
const feedName = "מפגשים · בית החינוך הדמוקרטי הרצליה";

const pad = number => String(number).padStart(2, "0");
const israelDay = now => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" }).format(now);
// Months are counted from year 0, so that the next and the previous one are one step away.
const monthNumber = date => +date.slice(0, 4) * 12 + +date.slice(5, 7) - 1;
const monthText = number => Math.floor(number / 12) + "-" + pad(number % 12 + 1);
const monthName = number => new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", month: "long", year: "numeric" })
  .format(Date.UTC(Math.floor(number / 12), number % 12));

function subscribe(origin) {
  const https = origin + feedPath;
  const webcal = https.replace(/^https?:/, "webcal:");
  const google = "https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(webcal);
  const outlook = "https://outlook.live.com/calendar/0/addfromweb?" + new URLSearchParams({ url: https, name: feedName });
  return `<section class="form-card subscribe"><h2>המפגשים ביומן שלכם</h2>
<p>מוסיפים פעם אחת, ומפגשים חדשים ושינויים יופיעו ביומן מעצמם. העדכון ביומן יכול להימשך עד יממה.</p>
<div class="split"><a class="button" href="${escapeHtml(google)}">הוספה ליומן Google</a>
<details class="split-menu"><summary class="button" aria-label="יומנים אחרים"></summary><div>
<a href="${escapeHtml(webcal)}">יומן Apple</a><a href="${escapeHtml(outlook)}">Outlook</a>
<p>ליומן אחר מעתיקים את הכתובת:</p><code dir="ltr">${escapeHtml(https)}</code></div></details></div>
<p>את יומן Google מוסיפים מהמחשב, ואז הוא מופיע גם בטלפון. באייפון אפשר להוסיף ישר מהטלפון: לוחצים על החץ ובוחרים ביומן Apple.</p></section>`;
}

// With "beside" the month stands next to the list: its links keep the list open, and it starts at the next event.
function monthView(events, asked, now, beside = false) {
  const monthLink = (number, label) => `<a href="/calendar?${beside ? "" : "view=month&amp;"}month=${monthText(number)}" rel="nofollow">${label}</a>`;
  const today = israelDay(now);
  const current = monthNumber(today);
  const used = events.map(event => monthNumber(event.start));
  const opening = Math.min(...events.filter(event => !isOver(event, now)).map(event => monthNumber(event.start)), current + 11);
  const first = Math.min(current, ...used);
  const last = Math.max(current + 11, ...used);
  const wanted = /^20\d\d-(0[1-9]|1[0-2])$/.test(asked || "") ? monthNumber(asked) : beside ? opening : current;
  const month = Math.min(Math.max(wanted, first), last);
  const key = monthText(month);
  const inMonth = events.filter(event => event.start.startsWith(key)).sort((a, b) => a.start < b.start ? -1 : 1);
  const [year, index] = [Math.floor(month / 12), month % 12];
  const before = new Date(Date.UTC(year, index)).getUTCDay();
  const length = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((before + length) / 7) * 7 }, (_, cell) => {
    const day = cell - before + 1;
    if (day < 1 || day > length) return "<td></td>";
    const date = key + "-" + pad(day);
    return `<td${date === today ? ' aria-current="date"' : ""}><span>${day}</span>` + inMonth.filter(event => event.start.startsWith(date)).map(event =>
      `<a${isOver(event, now) ? ' class="over"' : ""} href="${escapeHtml(event.url)}"><b>${event.start.length > 10 ? event.start.slice(11, 16) + " " : ""}${escapeHtml(event.title)}</b></a>`).join("") + "</td>";
  });
  const rows = [];
  while (cells.length) rows.push("<tr>" + cells.splice(0, 7).join("") + "</tr>");
  const dayName = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
  return `<section class="form-card month">
<div class="month-head"><h2>${monthName(month)}</h2><nav aria-label="מעבר בין חודשים">${month > first ? monthLink(month - 1, "→ " + monthName(month - 1)) : ""}${
  month !== current ? monthLink(current, "החודש") : ""}${month < last ? monthLink(month + 1, monthName(month + 1) + " ←") : ""}</nav></div>
<table><thead><tr>${["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"].map(name =>
  `<th scope="col"><abbr title="${name}">${name === "שבת" ? "ש׳" : { ראשון: "א׳", שני: "ב׳", שלישי: "ג׳", רביעי: "ד׳", חמישי: "ה׳", שישי: "ו׳" }[name]}</abbr></th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>
${inMonth.length ? `<ul>${inMonth.map(event => `<li><time datetime="${escapeHtml(event.start)}">${dayName.format(Date.parse(event.start.slice(0, 10)))}${
  event.start.length > 10 ? " · " + event.start.slice(11, 16) : ""}</time><a href="${escapeHtml(event.url)}">${escapeHtml(event.title)}</a></li>`).join("")}</ul>` : "<p>אין מפגשים בחודש הזה.</p>"}
</section>`;
}

// The title of /calendar and all that follows it. The list opens first, on wide screens with the month beside it.
export function calendarPage({ events, url, origin, now, content }) {
  const month = url.searchParams.get("view") === "month";
  const tab = (href, name, active) => `<a href="${href}"${active ? ' aria-current="page"' : ""}>${name}</a>`;
  return `<div class="calendar-head"><h1>לוח המפגשים</h1><nav class="calendar-views" aria-label="תצוגת לוח המפגשים">${tab("/calendar", "רשימה", !month)}${tab("/calendar?view=month", "חודש", month)}</nav></div>
${month ? monthView(events, url.searchParams.get("month"), now) : `<div class="columns with-month">
<section class="form-card agenda"><h2>המפגשים הקרובים</h2>${content.EVENTS}<p class="join">${content.WHATSAPP}</p></section>
${monthView(events, url.searchParams.get("month"), now, true)}</div>`}
${subscribe(origin)}
${month ? "" : content.RECAPS}`;
}

// Text values of RFC 5545. A line holds up to 75 bytes and goes on after a line break and a space.
const icsText = value => String(value).replace(/[\x00-\x09\x0b-\x1f\x7f]/g, " ").replace(/[\\;,]/g, "\\$&").replaceAll("\n", "\\n");
function fold(line) {
  const parts = [""];
  let size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 75) {
      parts.push(" ");
      size = 1;
    }
    parts[parts.length - 1] += char;
    size += bytes;
  }
  return parts.join("\r\n");
}
const utc = time => new Date(time).toISOString().replace(/[-:]|\.\d+/g, "");

export function calendarFile(events, origin) {
  const entries = events.flatMap(event => {
    const day = event.start.slice(0, 10);
    const timed = event.start.length > 10;
    // SQLite keeps UTC times as "2026-12-28 10:00:00".
    const changed = utc(event.updated_at ? event.updated_at.replace(" ", "T") + "Z" : day);
    return [
      "BEGIN:VEVENT",
      // The same on every address of the site and after a change of date, so an app updates the event and does not add another.
      `UID:event-${event.id ?? day}@hertzel.co.il`,
      "DTSTAMP:" + changed,
      "LAST-MODIFIED:" + changed,
      // Events have no hour of ending, so none is made up here.
      ...(timed ? ["DTSTART:" + utc(event.start)] : ["DTSTART;VALUE=DATE:" + day.replaceAll("-", ""),
        "DTEND;VALUE=DATE:" + new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10).replaceAll("-", "")]),
      "SUMMARY:" + icsText(event.title),
      "LOCATION:" + icsText(event.zoom_url || event.location),
      "DESCRIPTION:" + icsText([event.note, origin + event.url].filter(Boolean).join("\n\n")),
      "URL:" + origin + event.url,
      "END:VEVENT",
    ];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//hertzel.co.il//Events//HE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "NAME:" + icsText(feedName), "X-WR-CALNAME:" + icsText(feedName), "X-WR-TIMEZONE:Asia/Jerusalem",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H", ...entries, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

export async function calendarFeed(request, env, origin, headers) {
  let events = community.events;
  try {
    if (env.DB) events = (await allEvents(env)).filter(event => event.published);
  } catch {
    // Not the built-in list: an app would delete every event that is missing from it.
    console.error("Events could not be read for the calendar feed");
    return respond("Try again later", "text/plain", 503, { ...headers, "retry-after": "600" });
  }
  return respond(request.method === "HEAD" ? null : calendarFile(events, origin), "text/calendar", 200, { ...headers, "cache-control": "public, max-age=900" });
}
