// Read-only admin reports on the site's forms: expressions of interest, proposed corrections and the parents group.
// National IDs are masked everywhere, downloads included.
import { badge, card, downloadLink, emptyState, pageHeader } from "./admin-ui.mjs";
import { escapeHtml, respond, text } from "./http.mjs";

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
  ["תלמיד/ה", row => row.student], ["כיתה", row => row.grade], ["יישוב", row => row.city], ["כתובת", address],
  ["הורה", row => row.parent], ["ת״ז הורה", row => maskId(row.parent_id), "ltr"], ...contact, sentAt,
];
const familyColumns = "student, grade, city, street, house, apartment, parent, parent_id, phone, email, submitted_at";

// Forms from before phone or email became required can have neither.
const contactState = `CASE WHEN COALESCE(phone, '') <> '' AND COALESCE(email, '') <> '' THEN 'both'
  WHEN COALESCE(phone, '') <> '' THEN 'phone' WHEN COALESCE(email, '') <> '' THEN 'email' ELSE 'none' END`;
const contactNames = { both: "יש טלפון ודוא״ל", phone: "חסר דוא״ל", email: "חסר טלפון", none: "חסרים טלפון ודוא״ל" };
const interestFrom = `FROM interest WHERE (? = '' OR grade = ?) AND (? = '' OR city = ?) AND (? = '' OR ${contactState} = ?)`;

const reports = {
  "/admin/interest": {
    title: "הבעות עניין", icon: "interest", file: "interest", action: "interest.export", filters: true, columns: family,
    from: interestFrom, select: familyColumns.replace("parent_id", "COALESCE(parent_id, sibling_parent_id) AS parent_id"), order: "submitted_at DESC, rowid DESC",
  },
  "/admin/updates": {
    title: "בקשות עדכון", icon: "updates", file: "updates", action: "updates.export", columns: family,
    intro: "כשמגיע טופס נוסף לאותו תלמיד או תלמידה, הוא נשמר כאן והרישום המקורי אינו משתנה. הבקשות אינן נספרות כהבעות עניין.",
    from: "FROM interest_updates", select: familyColumns, order: "id DESC",
  },
  "/admin/parents": {
    title: "קבוצת ההורים", icon: "parents", file: "parents", action: "parents.export",
    columns: [["הורה", row => row.parent], ...contact, ["ועדות ועזרה", row => row.help, "lines"], sentAt],
    from: "FROM parent_group", select: "parent, phone, email, help, submitted_at", order: "id DESC",
  },
};

export const reportLinks = Object.entries(reports).map(([path, { title, icon }]) => [path, title, icon]);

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

function bars(name, key, rows, filter) {
  const most = Math.max(...rows.map(row => row.n));
  const total = rows.reduce((sum, row) => sum + row.n, 0);
  return card(name, `<table class="bars"><tbody>${rows.map(({ value, label = value, n }) => {
    const width = 100 * n / most;
    return `<tr><th scope="row"><a href="${link(filter, { [key]: value })}">${escapeHtml(label)}</a></th>
<td><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect${value === "none" ? ' class="alert"' : ""} x="${100 - width}" width="${width}" height="10"/></svg></td>
<td>${n} <small>(${Math.round(100 * n / total)}%)</small></td></tr>`;
  }).join("")}</tbody></table>`, { flush: true });
}

const israelDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" });
const shortDay = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", day: "numeric", month: "numeric", year: "2-digit" });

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

async function interestSummary(env, filter) {
  const { grade, city, contact, bound } = filter;
  const [allGrades, allCities, grades, cities, contacts, hours, [recent]] = await Promise.all([
    all(env, "SELECT DISTINCT grade AS value FROM interest ORDER BY grade"),
    all(env, "SELECT DISTINCT city AS value FROM interest ORDER BY city"),
    all(env, `SELECT grade AS value, COUNT(*) AS n ${interestFrom} GROUP BY grade ORDER BY grade`, ...bound),
    all(env, `SELECT city AS value, COUNT(*) AS n ${interestFrom} GROUP BY city ORDER BY n DESC, city`, ...bound),
    all(env, `SELECT ${contactState} AS value, COUNT(*) AS n ${interestFrom} GROUP BY 1`, ...bound),
    all(env, `SELECT substr(submitted_at, 1, 13) AS hour, COUNT(*) AS n ${interestFrom} GROUP BY 1`, ...bound),
    all(env, `SELECT COUNT(*) AS n ${interestFrom} AND submitted_at >= datetime('now', '-7 days')`, ...bound),
  ]);
  if (!allGrades.length) return "";
  const states = Object.entries(contactNames).map(([value, label]) => ({ value, label, n: contacts.find(row => row.value === value)?.n || 0 }));
  const count = value => states.find(state => state.value === value).n;
  const total = grades.reduce((sum, row) => sum + row.n, 0);
  return `<form class="filters" method="get" action="/admin/interest">
<label class="field">כיתה<select name="grade">${options(allGrades, grade)}</select></label>
<label class="field">יישוב<select name="city">${options(allCities, city)}</select></label>
<label class="field">פרטי קשר<select name="contact">${options(states, contact)}</select></label>
<button class="btn" type="submit">סינון</button>${grade || city || contact ? '<a class="btn ghost" href="/admin/interest">ניקוי הסינון</a>' : ""}</form>
${total ? `<div class="figures"><p><strong>${total}</strong> הבעות עניין</p><p><strong>${recent.n}</strong> בשבעת הימים האחרונים</p>
<p><strong>${count("email") + count("none")}</strong> בלי טלפון</p><p><strong>${count("phone") + count("none")}</strong> בלי דוא״ל</p>
<p><strong>${count("none")}</strong> בלי שום פרטי קשר</p></div>
${timeChart(hours)}<div class="breakdown">${bars("פרטי קשר", "contact", states, filter)}${bars("לפי כיתה", "grade", grades, filter)}${bars("לפי יישוב", "city", cities, filter)}</div>` : ""}`;
}

export async function reportPage(env, route, params) {
  const report = Object.hasOwn(reports, route) ? reports[route] : null;
  if (!report) return null;
  const filter = filterValues(params);
  const bound = report.filters ? filter.bound : [];
  const [{ n: count }] = await all(env, `SELECT COUNT(*) AS n ${report.from}`, ...bound);
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const current = Math.min(pages, Math.max(1, Number.parseInt(params.get("page"), 10) || 1));
  const [rows, summary] = await Promise.all([
    all(env, `SELECT ${report.select} ${report.from} ORDER BY ${report.order} LIMIT ? OFFSET ?`, ...bound, pageSize, (current - 1) * pageSize),
    report.filters ? interestSummary(env, filter) : "",
  ]);
  const query = changes => {
    const search = new URLSearchParams(Object.entries({ ...(report.filters && { grade: filter.grade, city: filter.city, contact: filter.contact }), ...changes }).filter(([, value]) => value));
    return search.size ? "?" + escapeHtml(search.toString()) : "";
  };
  const turn = (to, label) => to < 1 || to > pages ? "" : `<a class="btn small" href="${route}${query({ page: to })}">${label}</a>`;
  const title = count === 1 ? "רשומה אחת" : count + " רשומות";
  return { title: report.title, content: `${pageHeader(report.title, { description: report.intro, actions: count ? downloadLink(`${route}.csv${query({})}`) : "" })}${summary}
${card(count ? title : "", count ? table(report.columns, rows) : emptyState(report.icon, "אין רשומות להצגה"), { flush: true })}
${pages > 1 ? `<div class="pages"><span>עמוד ${current} מתוך ${pages}</span><div>${turn(current - 1, "הקודם")}${turn(current + 1, "הבא")}</div></div>` : ""}` };
}

// The download has the same filter as the page. `action` is the name for the audit log.
export async function reportCsv(env, route, params) {
  const report = route.endsWith(".csv") && Object.hasOwn(reports, route.slice(0, -4)) ? reports[route.slice(0, -4)] : null;
  if (!report) return null;
  const rows = await all(env, `SELECT ${report.select} ${report.from} ORDER BY ${report.order}`, ...(report.filters ? filterValues(params).bound : []));
  return { action: report.action, response: csv(report.file, [report.columns.map(([name]) => name), ...rows.map(row => report.columns.map(([, read]) => read(row)))]) };
}
