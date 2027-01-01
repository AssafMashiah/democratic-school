// Read-only admin reports, one for each of the site's forms: expressions of interest, proposed corrections, the parents
// group, teachers who want to join, and the registration for each event. A new event gets its report as soon as its registration opens.
// National IDs are masked everywhere, downloads included.
import { badge, card, downloadLink, emptyState, pageHeader } from "./admin-ui.mjs";
import { allEvents, eventById } from "./events.mjs";
import { escapeHtml, respond, text } from "./http.mjs";
import { schools } from "./teachers.mjs";
import { neighborhoodOf } from "./neighborhoods.mjs";

const pageSize = 100;
const stamp = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", dateStyle: "short", timeStyle: "short" });
export const submitted = row => stamp.format(new Date(row.submitted_at.replace(" ", "T") + "Z"));

// Spreadsheets run cells that start with these characters as formulas.
const csvCell = value => '"' + String(value ?? "").replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""') + '"';
export const csv = (name, rows) => respond("\ufeff" + rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n",
  "text/csv", 200, { "content-disposition": `attachment; filename="${name}.csv"` });

const maskId = id => id ? "•••••" + id.slice(-4) : "";
const address = row => row.street + " " + row.house + (row.apartment ? ", דירה " + row.apartment : "");

const sentAt = ["נשלח", submitted];
const contact = [["טלפון", row => row.phone, "contact"], ["דוא״ל", row => row.email, "contact"]];
const family = [
  ["תלמיד/ה", row => row.student], ["כיתה", row => row.grade], ["מוסד חינוכי נוכחי", row => row.current_school],
  ["היכרות עם החינוך הדמוקרטי", row => row.familiarity], ["יישוב", row => row.city], ["כתובת", address],
  ["שכונה", row => neighborhoodOf(row.city, row.street, row.house)],
  ["הורה", row => row.parent], ["ת״ז הורה", row => maskId(row.parent_id), "ltr"], ...contact, sentAt,
];
const familyColumns = "student, grade, city, street, house, apartment, parent, parent_id, phone, email, submitted_at, current_school, familiarity";
// Until 0016_interest_school.sql has run, the two answers are read as empty.
const answersReady = async (env, table) =>
  (await all(env, `SELECT COUNT(*) AS n FROM pragma_table_info('${table}') WHERE name IN ('current_school', 'familiarity')`))[0].n === 2;
async function selectOf(env, report) {
  if (!report.answers || await answersReady(env, report.answers)) return report.select;
  return report.select.replace("current_school, familiarity", "NULL AS current_school, NULL AS familiarity");
}

// Forms from before phone or email became required can have neither.
const contactState = `CASE WHEN COALESCE(phone, '') <> '' AND COALESCE(email, '') <> '' THEN 'both'
  WHEN COALESCE(phone, '') <> '' THEN 'phone' WHEN COALESCE(email, '') <> '' THEN 'email' ELSE 'none' END`;
const contactNames = { both: "יש טלפון ודוא״ל", phone: "חסר דוא״ל", email: "חסר טלפון", none: "חסרים טלפון ודוא״ל" };
const interestFrom = `FROM interest WHERE (? = '' OR grade = ?) AND (? = '' OR city = ?) AND (? = '' OR ${contactState} = ?)`;

// The menu leads here, and from here to the report of each form.
export const reportsPath = "/admin/reports";

const reports = {
  "/admin/interest": {
    title: "הבעת עניין", icon: "interest", file: "interest", action: "interest.export", filters: true, columns: family, unit: "הבעות עניין", answers: "interest",
    from: interestFrom, bound: filterValues(new URLSearchParams()).bound, select: familyColumns.replace("parent_id", "COALESCE(parent_id, sibling_parent_id) AS parent_id"), order: "submitted_at DESC, rowid DESC",
  },
  "/admin/updates": {
    title: "בקשות עדכון", icon: "updates", file: "updates", action: "updates.export", columns: family, unit: "בקשות", answers: "interest_updates",
    intro: "כשמגיע טופס נוסף לאותו תלמיד או תלמידה, הוא נשמר כאן והרישום המקורי אינו משתנה. הבקשות אינן נספרות כהבעות עניין.",
    from: "FROM interest_updates", select: familyColumns, order: "id DESC",
  },
  "/admin/parents": {
    unit: "טפסים", title: "קבוצת ההורים", icon: "parents", file: "parents", action: "parents.export",
    columns: [["הורה", row => row.parent], ...contact, ["ועדות ועזרה", row => row.help, "lines"], sentAt],
    from: "FROM parent_group", select: "parent, phone, email, help, submitted_at", order: "id DESC",
  },
  "/admin/teachers": {
    unit: "מורים", title: "הצטרפות לצוות", icon: "teachers", file: "teachers", action: "teachers.export", table: "teacher_applications",
    columns: [["שם", row => row.name], ...contact, ["איפה", row => schools[row.school]], ["מה ללמד", row => row.subjects], ["על עצמם", row => row.about, "lines"], sentAt],
    from: "FROM teacher_applications", select: "name, phone, email, school, subjects, about, submitted_at", order: "id DESC",
    breakdown: { title: "איפה רוצים ללמד", column: "school", names: schools },
  },
};

const shortDay = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", day: "numeric", month: "numeric", year: "2-digit" });

const eventReport = event => ({
  title: event.title, icon: "events", file: `event-${event.id}-registrations`, action: "registrations.export", target: event.id, event, unit: "הרשמות",
  intro: `הרשמה למפגש, ${shortDay.format(new Date(event.event_date))}. מחיקת הרשמה היא <a href="/admin/events/${event.id}">בעמוד המפגש</a>.`,
  columns: [["שם", row => row.parent], ...contact, ["משתתפים", row => row.guests], ["הערה", row => row.note], sentAt],
  from: "FROM event_registrations WHERE event_id = ?", bound: [event.id],
  select: "parent, phone, email, guests, note, submitted_at", order: "id DESC",
});
const eventRoute = event => `${reportsPath}/events/${event.id}`;
// An event has a form once its registration opened. After it closes, the registrations keep the report.
const hasForm = event => event.registration_open || event.registered > 0;

// A report with a `table` waits until the migration that adds the table has run.
async function fixedReports(env) {
  const tables = (await all(env, "SELECT name FROM sqlite_master WHERE type = 'table'")).map(row => row.name);
  return Object.entries(reports).filter(([, { table }]) => !table || tables.includes(table));
}

// Every form with its report: the fixed ones, then the events, the newest first.
async function allReports(env) {
  const [fixed, saved] = await Promise.all([fixedReports(env), allEvents(env)]);
  const events = saved.filter(hasForm).reverse();
  return [...fixed, ...events.map(event => [eventRoute(event), eventReport(event)])];
}

async function findReport(env, route) {
  if (Object.hasOwn(reports, route)) return (await fixedReports(env)).find(([path]) => path === route)?.[1] ?? null;
  const id = route.match(/^\/admin\/reports\/events\/([0-9]{1,9})$/)?.[1];
  const event = id && await eventById(env, +id);
  return event ? eventReport(event) : null;
}

function filterValues(params) {
  const grade = text(params.get("grade")).slice(0, 5);
  const city = text(params.get("city")).slice(0, 80);
  const contact = Object.hasOwn(contactNames, params.get("contact") || "") ? params.get("contact") : "";
  return { grade, city, contact, bound: [grade, grade, city, city, contact, contact] };
}

const all = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;

function table(columns, rows) {
  const cell = (value, kind) => {
    if (kind === "contact" && !value) return badge("warn", "חסר");
    if (kind === "contact" || kind === "ltr") return `<bdi class="nowrap" dir="ltr">${value}</bdi>`;
    return kind === "lines" ? `<span class="lines">${value}</span>` : value;
  };
  return `<table><thead><tr>${columns.map(([name]) => `<th>${name}</th>`).join("")}</tr></thead><tbody>${
    rows.map(row => `<tr>${columns.map(([, read, kind]) => `<td>${cell(escapeHtml(String(read(row) ?? "")), kind)}</td>`).join("")}</tr>`).join("")
  }</tbody></table>`;
}

// Charts are inline SVG without styles, so the strict content policy stays as it is. They stretch to their box,
// and the labels are HTML so that they stay readable on a phone.
const link = (filter, changes) => {
  const { grade, city, contact } = { ...filter, ...changes };
  const search = new URLSearchParams(Object.entries({ grade, city, contact }).filter(([, value]) => value));
  return "/admin/interest" + (search.size ? "?" + escapeHtml(search.toString()) : "");
};

// `href` makes each name a link that filters the report.
function bars(name, rows, href) {
  const most = Math.max(...rows.map(row => row.n));
  const total = rows.reduce((sum, row) => sum + row.n, 0);
  return card(name, `<table class="bars"><tbody>${rows.map(({ value, label = value, n }) => {
    const width = 100 * n / most;
    return `<tr><th scope="row">${href ? `<a href="${href(value)}">${escapeHtml(label)}</a>` : escapeHtml(String(label))}</th>
<td><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect${value === "none" ? ' class="alert"' : ""} x="${100 - width}" width="${width}" height="10"/></svg></td>
<td>${n} <small>(${Math.round(100 * n / total)}%)</small></td></tr>`;
  }).join("")}</tbody></table>`, { flush: true });
}

const israelDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" });
// One entry for each day up to today, or for each week (from Sunday) once there are more than 45 days.
export function timeline(hours, now = Date.now()) {
  const dayOf = time => Date.parse(israelDay.format(time) + "T00:00:00Z");
  const day = 24 * 3600e3;
  const counts = hours.map(({ hour, n }) => [dayOf(new Date(hour.replace(" ", "T") + ":00:00Z")), n]);
  const today = dayOf(now);
  let first = Math.min(...counts.map(([time]) => time));
  const weekly = (today - first) / day >= 45;
  if (weekly) first -= new Date(first).getUTCDay() * day;
  const step = weekly ? 7 * day : day;
  const points = Array.from({ length: Math.floor((Math.max(today, ...counts.map(([time]) => time)) - first) / step) + 1 }, (_, i) => ({ start: first + i * step, n: 0 }));
  for (const [time, n] of counts) points[Math.floor((time - first) / step)].n += n;
  return { weekly, points };
}

function timeChart(hours) {
  const { weekly, points } = timeline(hours);
  const most = Math.max(...points.map(point => point.n));
  const name = point => (weekly ? "שבוע מ־" : "") + shortDay.format(point.start);
  return card(weekly ? "הטפסים לפי שבוע" : "הטפסים לפי יום", `<div class="time-chart" dir="ltr"><div class="scale"><span>${most}</span><span>0</span></div>
<svg viewBox="0 0 ${points.length} 100" preserveAspectRatio="none" role="img" aria-label="מספר הטפסים שהתקבלו לאורך זמן. הנתונים בטבלה שמתחת.">${points.map((point, i) =>
    `<g><title>${name(point)}: ${point.n}</title><rect class="hit" x="${i}" width="1" height="100"/><rect x="${i + .1}" width=".8" y="${100 - 100 * point.n / most}" height="${100 * point.n / most}"/></g>`).join("")}</svg>
<div class="dates"><span>${shortDay.format(points[0].start)}</span>${points.length > 1 ? `<span>${shortDay.format(points.at(-1).start)}</span>` : ""}</div></div>
<details><summary>הנתונים בטבלה</summary>${table([[weekly ? "שבוע" : "יום", name], ["טפסים", point => point.n]], points.filter(point => point.n).reverse())}</details>`);
}

const options = (rows, chosen) => `<option value="">הכול</option>` + rows.map(({ value, label = value }) =>
  `<option value="${escapeHtml(value)}"${value === chosen ? " selected" : ""}>${escapeHtml(label)}</option>`).join("");

const figures = entries => `<div class="figures">${entries.map(([value, name]) => `<p><strong>${value}</strong> ${name}</p>`).join("")}</div>`;

// What every form has: when the forms arrived, and which contact details are missing.
async function readForms(env, from, bound) {
  const [contacts, hours, [recent]] = await Promise.all([
    all(env, `SELECT ${contactState} AS value, COUNT(*) AS n ${from} GROUP BY 1`, ...bound),
    all(env, `SELECT substr(submitted_at, 1, 13) AS hour, COUNT(*) AS n ${from} GROUP BY 1`, ...bound),
    all(env, `SELECT COUNT(*) AS n ${from} ${from.includes(" WHERE ") ? "AND" : "WHERE"} submitted_at >= datetime('now', '-7 days')`, ...bound),
  ]);
  const states = Object.entries(contactNames).map(([value, label]) => ({ value, label, n: contacts.find(row => row.value === value)?.n || 0 }));
  const count = value => states.find(state => state.value === value).n;
  return { states, hours, total: contacts.reduce((sum, row) => sum + row.n, 0), recent: recent.n,
    noPhone: count("email") + count("none"), noEmail: count("phone") + count("none"), none: count("none") };
}

const commonFigures = (forms, unit) => [[forms.total, unit], [forms.recent, "בשבעת הימים האחרונים"], [forms.noPhone, "בלי טלפון"], [forms.noEmail, "בלי דוא״ל"]];

async function interestSummary(env, filter, unit) {
  const { grade, city, contact, bound } = filter;
  const [allGrades, allCities, grades, cities, forms, addresses, answers] = await Promise.all([
    all(env, "SELECT DISTINCT grade AS value FROM interest ORDER BY grade"),
    all(env, "SELECT DISTINCT city AS value FROM interest ORDER BY city"),
    all(env, `SELECT grade AS value, COUNT(*) AS n ${interestFrom} GROUP BY grade ORDER BY grade`, ...bound),
    all(env, `SELECT city AS value, COUNT(*) AS n ${interestFrom} GROUP BY city ORDER BY n DESC, city`, ...bound),
    readForms(env, interestFrom, bound),
    all(env, `SELECT city, street, house ${interestFrom}`, ...bound),
    answersReady(env, "interest"),
  ]);
  const familiarity = answers ? await all(env, `SELECT COALESCE(familiarity, 'לא נשאל') AS value, COUNT(*) AS n ${interestFrom} GROUP BY 1 ORDER BY n DESC, 1`, ...bound) : [];
  const counts = new Map();
  for (const row of addresses) {
    const hood = neighborhoodOf(row.city, row.street, row.house);
    if (hood) counts.set(hood, (counts.get(hood) || 0) + 1);
  }
  const hoods = [...counts].map(([value, n]) => ({ value, n })).sort((a, b) => b.n - a.n || a.value.localeCompare(b.value, "he"));
  if (!allGrades.length) return "";
  const by = key => value => link(filter, { [key]: value });
  return `<form class="filters" method="get" action="/admin/interest">
<label class="field">כיתה<select name="grade">${options(allGrades, grade)}</select></label>
<label class="field">יישוב<select name="city">${options(allCities, city)}</select></label>
<label class="field">פרטי קשר<select name="contact">${options(forms.states, contact)}</select></label>
<button class="btn" type="submit">סינון</button>${grade || city || contact ? '<a class="btn ghost" href="/admin/interest">ניקוי הסינון</a>' : ""}</form>
${forms.total ? `${figures([...commonFigures(forms, unit), [forms.none, "בלי שום פרטי קשר"]])}
${timeChart(forms.hours)}<div class="breakdown">${bars("פרטי קשר", forms.states, by("contact"))}${bars("לפי כיתה", grades, by("grade"))}${bars("לפי יישוב", cities, by("city"))}${
    hoods.length ? bars("לפי שכונה בהרצליה", hoods) : ""}${familiarity.length ? bars("היכרות עם החינוך הדמוקרטי", familiarity) : ""}</div>` : ""}`;
}

async function summary(env, { from, bound = [], unit, event, breakdown }) {
  const [forms, sizes, groups] = await Promise.all([
    readForms(env, from, bound),
    event ? all(env, `SELECT guests AS value, COUNT(*) AS n ${from} GROUP BY guests ORDER BY guests`, ...bound) : [],
    breakdown ? all(env, `SELECT ${breakdown.column} AS value, COUNT(*) AS n ${from} GROUP BY 1 ORDER BY n DESC, 1`, ...bound) : [],
  ]);
  if (!forms.total) return "";
  const guests = event ? [[event.registered + (event.capacity === null ? "" : " מתוך " + event.capacity), "משתתפים"]] : [];
  return `${figures([...guests, ...commonFigures(forms, unit)])}
${timeChart(forms.hours)}<div class="breakdown">${bars("פרטי קשר", forms.states)}${event ? bars("משתתפים בכל הרשמה", sizes) : ""}${
    breakdown ? bars(breakdown.title, groups.map(row => ({ ...row, label: breakdown.names[row.value] }))) : ""}</div>`;
}

const formName = ({ title, event }) => escapeHtml(title) + (event ? ` <small>${shortDay.format(new Date(event.event_date))}</small>` : "");

const switcher = (list, route) => `<nav class="report-tabs" aria-label="דוחות לפי טופס"><a href="${reportsPath}">כל הטפסים</a>${
  list.map(([path, report]) => `<a href="${path}"${path === route ? ' aria-current="page"' : ""}>${formName(report)}</a>`).join("")}</nav>`;

async function overview(env) {
  const list = await allReports(env);
  const counts = await Promise.all(list.map(([, { from, bound = [] }]) =>
    all(env, `SELECT COUNT(*) AS n, COALESCE(SUM(submitted_at >= datetime('now', '-7 days')), 0) AS recent, MAX(submitted_at) AS submitted_at ${from}`, ...bound)));
  const rows = list.map(([path, report], index) => {
    const [{ n, recent, submitted_at }] = counts[index];
    return `<tr><td class="form-name"><a href="${path}">${formName(report)}</a></td><td>${n}</td><td>${report.event ? report.event.registered : ""}</td><td>${recent}</td>
<td class="nowrap">${submitted_at ? submitted({ submitted_at }) : ""}</td><td>${n ? downloadLink(path + ".csv") : ""}</td></tr>`;
  });
  return { title: "דוחות", content: `${pageHeader("דוחות", { description: "דוח לכל טופס באתר. מפגש חדש נוסף לכאן כשפותחים לו הרשמה." })}
${card("", `<table><thead><tr><th>טופס</th><th>התקבלו</th><th>משתתפים</th><th>בשבוע האחרון</th><th>האחרון</th><th>הורדה</th></tr></thead><tbody>${rows.join("")}</tbody></table>`, { flush: true })}` };
}

export async function reportPage(env, route, params) {
  if (route === reportsPath) return overview(env);
  const report = await findReport(env, route);
  if (!report) return null;
  const filter = filterValues(params);
  const bound = report.filters ? filter.bound : report.bound || [];
  const [{ n: count }] = await all(env, `SELECT COUNT(*) AS n ${report.from}`, ...bound);
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const current = Math.min(pages, Math.max(1, Number.parseInt(params.get("page"), 10) || 1));
  const [rows, figuresAndCharts, list] = await Promise.all([
    all(env, `SELECT ${await selectOf(env, report)} ${report.from} ORDER BY ${report.order} LIMIT ? OFFSET ?`, ...bound, pageSize, (current - 1) * pageSize),
    report.filters ? interestSummary(env, filter, report.unit) : summary(env, report),
    allReports(env),
  ]);
  const query = changes => {
    const search = new URLSearchParams(Object.entries({ ...(report.filters && { grade: filter.grade, city: filter.city, contact: filter.contact }), ...changes }).filter(([, value]) => value));
    return search.size ? "?" + escapeHtml(search.toString()) : "";
  };
  const turn = (to, label) => to < 1 || to > pages ? "" : `<a class="btn small" href="${route}${query({ page: to })}">${label}</a>`;
  const title = count === 1 ? "רשומה אחת" : count + " רשומות";
  return { title: report.title, content: `${switcher(list, route)}${pageHeader(escapeHtml(report.title), { description: report.intro, actions: count ? downloadLink(`${route}.csv${query({})}`) : "" })}${figuresAndCharts}
${card(count ? title : "", count ? table(report.columns, rows) : emptyState(report.icon, "אין רשומות להצגה"), { flush: true })}
${pages > 1 ? `<div class="pages"><span>עמוד ${current} מתוך ${pages}</span><div>${turn(current - 1, "הקודם")}${turn(current + 1, "הבא")}</div></div>` : ""}` };
}

// The download has the same filter as the page. `action` and `target` are for the audit log.
export async function reportCsv(env, route, params) {
  const report = route.endsWith(".csv") ? await findReport(env, route.slice(0, -4)) : null;
  if (!report) return null;
  const rows = await all(env, `SELECT ${await selectOf(env, report)} ${report.from} ORDER BY ${report.order}`, ...(report.filters ? filterValues(params).bound : report.bound || []));
  return { action: report.action, target: report.target ?? null, response: csv(report.file, [report.columns.map(([name]) => name), ...rows.map(row => report.columns.map(([, read]) => read(row)))]) };
}
