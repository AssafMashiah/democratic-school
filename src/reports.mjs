// Read-only admin reports on the site's forms: expressions of interest, proposed corrections and the parents group.
// National IDs are masked everywhere, downloads included.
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
const contact = [["טלפון", row => row.phone, "ltr"], ["דוא״ל", row => row.email, "ltr"]];
const family = [
  ["תלמיד/ה", row => row.student], ["כיתה", row => row.grade], ["יישוב", row => row.city], ["כתובת", address],
  ["הורה", row => row.parent], ["ת״ז הורה", row => maskId(row.parent_id), "ltr"], ...contact, sentAt,
];
const familyColumns = "student, grade, city, street, house, apartment, parent, parent_id, phone, email, submitted_at";

const reports = {
  "/admin/interest": {
    title: "הבעות עניין", file: "interest", action: "interest.export", filters: true, columns: family,
    from: "FROM interest WHERE (? = '' OR grade = ?) AND (? = '' OR city = ?)", select: familyColumns, order: "submitted_at DESC, rowid DESC",
  },
  "/admin/updates": {
    title: "בקשות עדכון", file: "updates", action: "updates.export", columns: family,
    intro: "כשמגיע טופס נוסף עם אותה תעודת זהות או עם אותם פרטי תלמיד, הוא נשמר כאן והרישום המקורי אינו משתנה. הבקשות אינן נספרות כהבעות עניין.",
    from: "FROM interest_updates", select: familyColumns, order: "id DESC",
  },
  "/admin/parents": {
    title: "קבוצת ההורים", file: "parents", action: "parents.export",
    columns: [["הורה", row => row.parent], ...contact, ["ועדות ועזרה", row => row.help, "lines"], sentAt],
    from: "FROM parent_group", select: "parent, phone, email, help, submitted_at", order: "id DESC",
  },
};

export const reportLinks = Object.entries(reports).map(([path, { title }]) => [path, title]);

function filterValues(params) {
  const grade = text(params.get("grade")).slice(0, 5);
  const city = text(params.get("city")).slice(0, 80);
  return { grade, city, bound: [grade, grade, city, city] };
}

const all = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;

function table(columns, rows) {
  const cell = (value, kind) => kind === "ltr" ? `<bdi dir="ltr">${value}</bdi>` : kind === "lines" ? `<span class="details">${value}</span>` : value;
  return `<div class="table-scroll"><table><thead><tr>${columns.map(([name]) => `<th>${name}</th>`).join("")}</tr></thead><tbody>${
    rows.map(row => `<tr>${columns.map(([, read, kind]) => `<td>${cell(escapeHtml(String(read(row) ?? "")), kind)}</td>`).join("")}</tr>`).join("")
  }</tbody></table></div>`;
}

function totals(name, key, rows) {
  const most = Math.max(...rows.map(row => row.n));
  return `<section><h2>${name}</h2><div class="table-scroll"><table class="totals"><tbody>${rows.map(row => `<tr>
<th scope="row"><a href="/admin/interest?${escapeHtml(new URLSearchParams({ [key]: row.value }).toString())}">${escapeHtml(row.value)}</a></th>
<td><meter min="0" max="${most}" value="${row.n}">${row.n}</meter></td><td>${row.n}</td></tr>`).join("")}</tbody></table></div></section>`;
}

const options = (rows, chosen) => `<option value="">הכול</option>` + rows.map(({ value }) =>
  `<option value="${escapeHtml(value)}"${value === chosen ? " selected" : ""}>${escapeHtml(value)}</option>`).join("");

async function interestSummary(env, { grade, city }) {
  const [grades, cities, [recent]] = await Promise.all([
    all(env, "SELECT grade AS value, COUNT(*) AS n FROM interest GROUP BY grade ORDER BY grade"),
    all(env, "SELECT city AS value, COUNT(*) AS n FROM interest GROUP BY city ORDER BY n DESC, city"),
    all(env, "SELECT COUNT(*) AS n FROM interest WHERE submitted_at >= datetime('now', '-7 days')"),
  ]);
  const total = grades.reduce((sum, row) => sum + row.n, 0);
  if (!total) return "";
  return `<div class="figures"><p><strong>${total}</strong> הבעות עניין</p><p><strong>${recent.n}</strong> בשבעת הימים האחרונים</p>
<p><strong>${cities.length}</strong> יישובים</p></div>
<div class="breakdown">${totals("לפי כיתה", "grade", grades)}${totals("לפי יישוב", "city", cities)}</div>
<h2>הרשימה</h2><form class="filters" method="get" action="/admin/interest">
<label>כיתה<select name="grade">${options(grades, grade)}</select></label>
<label>יישוב<select name="city">${options(cities, city)}</select></label>
<button class="button" type="submit">סינון</button>${grade || city ? '<a href="/admin/interest">ניקוי הסינון</a>' : ""}</form>`;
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
    const search = new URLSearchParams(Object.entries({ ...(report.filters && { grade: filter.grade, city: filter.city }), ...changes }).filter(([, value]) => value));
    return search.size ? "?" + escapeHtml(search.toString()) : "";
  };
  const turn = (to, label) => to < 1 || to > pages ? "" : `<a href="${route}${query({ page: to })}">${label}</a>`;
  return { title: report.title, content: `<h1>${report.title}</h1>${report.intro ? `<p>${report.intro}</p>` : ""}${summary}
${count ? `<p>${count === 1 ? "רשומה אחת" : count + " רשומות"}. <a href="${route}.csv${query({})}">הורדת הרשימה (CSV)</a></p>
${table(report.columns, rows)}${pages > 1 ? `<p class="switches">${turn(current - 1, "→ הקודם")}<span>עמוד ${current} מתוך ${pages}</span>${turn(current + 1, "הבא ←")}</p>` : ""}`
    : "<p>אין רשומות להצגה.</p>"}` };
}

// The download has the same filter as the page. `action` is the name for the audit log.
export async function reportCsv(env, route, params) {
  const report = route.endsWith(".csv") && Object.hasOwn(reports, route.slice(0, -4)) ? reports[route.slice(0, -4)] : null;
  if (!report) return null;
  const rows = await all(env, `SELECT ${report.select} ${report.from} ORDER BY ${report.order}`, ...(report.filters ? filterValues(params).bound : []));
  return { action: report.action, response: csv(report.file, [report.columns.map(([name]) => name), ...rows.map(row => report.columns.map(([, read]) => read(row)))]) };
}
