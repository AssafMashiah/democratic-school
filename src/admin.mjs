// The admin pages. People sign in with the auth service (AUTH_URL, AUTH_PROJECT_ID). Its accounts are open to
// anyone and carry no roles, so only the account ids in the ADMIN_USERS secret get in.
import { allEvents, eventById, isPast } from "./events.mjs";
import { templateCard } from "./template-card.mjs";
import { allow, escapeHtml, json, readForm, respond, text } from "./http.mjs";
import { csv, reportCsv, reportLinks, reportPage, submitted } from "./reports.mjs";

const accessCookie = "__Host-admin_access";
const refreshCookie = "__Host-admin_refresh";
const month = 30 * 24 * 60 * 60;
// The auth service links to these from its emails.
const accountPages = { "/confirm-email": "אישור כתובת הדוא״ל", "/reset-password": "בחירת סיסמה חדשה" };

export const isAdminRoute = route => route === "/admin" || route.startsWith("/admin/") || Object.hasOwn(accountPages, route);

const cookie = (name, value, seconds) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
const signedIn = tokens => [cookie(accessCookie, tokens.accessToken, month), cookie(refreshCookie, tokens.refreshToken, month)];
const signedOut = () => [cookie(accessCookie, "", 0), cookie(refreshCookie, "", 0)];

function readCookie(request, name) {
  const pair = (request.headers.get("Cookie") || "").split(/;\s*/).find(part => part.startsWith(name + "="));
  return pair?.slice(name.length + 1) || "";
}

function withCookies(response, cookies) {
  for (const line of cookies) response.headers.append("set-cookie", line);
  return response;
}

const authBase = env => env.AUTH_URL + "/api/auth/" + encodeURIComponent(env.AUTH_PROJECT_ID);

// The data of an answer, or null when the service refuses the token. An outage throws, so that it signs nobody out.
async function ask(env, path, init) {
  const response = await fetch(authBase(env) + path, { ...init, signal: AbortSignal.timeout(8000) });
  const body = await response.json().catch(() => null);
  if (response.ok && body?.success) return body.data;
  if (response.status >= 400 && response.status < 500 && response.status !== 429) return null;
  throw new Error("The auth service answered " + response.status);
}

const post = body => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const whoIs = (env, token) => ask(env, "/me", { headers: { authorization: "Bearer " + token } });

// Who is signed in. The service is asked every time, so a suspended account is out at once.
async function currentUser(request, env) {
  const access = readCookie(request, accessCookie);
  const refresh = readCookie(request, refreshCookie);
  const known = access ? await whoIs(env, access) : null;
  if (known) return { user: known, cookies: [] };
  if (!access && !refresh) return { user: null, cookies: [] };
  const tokens = refresh ? await ask(env, "/refresh", post({ refreshToken: refresh })) : null;
  const user = tokens ? await whoIs(env, tokens.accessToken) : null;
  return { user, cookies: user ? signedIn(tokens) : signedOut() };
}

const isAdmin = (user, env) => (env.ADMIN_USERS || "").split(",").map(id => id.trim()).filter(Boolean).includes(user.id);

const sections = [["/admin", "מפגשים"], ...reportLinks];

function page(env, title, content, { status = 200, user, route } = {}) {
  const connect = env.AUTH_URL ? "'self' " + env.AUTH_URL : "'self'";
  return respond(`<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} | ניהול האתר</title><meta name="robots" content="noindex, nofollow">
<link rel="icon" href="/school-logo.webp"><link rel="stylesheet" href="/school-style-v15.css?rev=reports">
<script type="module" src="/admin.js"></script></head><body><main class="shell admin" id="main">
<div class="admin-bar"><a class="brand" href="/admin"><img src="/school-logo.webp" width="45" height="45" alt=""><span>ניהול האתר</span></a>
${user ? `<form method="post" action="/admin/sign-out"><bdi>${escapeHtml(user.email)}</bdi><button class="plain">יציאה</button></form>` : '<a href="/">לאתר</a>'}</div>
${user && isAdmin(user, env) ? `<nav class="admin-nav" aria-label="ניהול">${sections.map(([path, name]) =>
    `<a href="${path}"${path === route ? ' aria-current="page"' : ""}>${name}</a>`).join("")}</nav>` : ""}${content}</main></body></html>`, "text/html", status, {
    "x-robots-tag": "noindex, nofollow",
    "content-security-policy": `default-src 'self'; connect-src ${connect}; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
  });
}

const redirect = location => respond(null, "text/plain", 303, { location });
const message = (env, title, body, status, user) =>
  page(env, title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p><p><a href="/admin">חזרה לניהול</a></p>`, { status, user });

function signInPage(env) {
  return page(env, "כניסה", `<div class="admin-narrow" data-auth="${escapeHtml(authBase(env))}">
<form class="form-card" id="sign-in"><h1>כניסה לניהול</h1>
<div class="fields"><label class="wide">דוא״ל<input type="email" name="email" dir="ltr" autocomplete="username" required></label>
<label class="wide" id="password-field">סיסמה<input type="password" name="password" dir="ltr" autocomplete="current-password" maxlength="72" required></label></div>
<p id="password-rule" hidden>8 עד 72 תווים, עם אות לטינית קטנה, אות לטינית גדולה וספרה.</p>
<p><button class="button" type="submit">כניסה</button></p><p id="form-result" role="status" tabindex="-1"></p>
<p class="switches"><button class="plain" type="button" data-mode="register">יצירת חשבון</button>
<button class="plain" type="button" data-mode="forgot">שכחתי סיסמה</button>
<button class="plain" type="button" data-mode="login" hidden>חזרה לכניסה</button></p></form>
<noscript><p>הכניסה דורשת JavaScript.</p></noscript></div>`, { status: 401 });
}

function accountPage(env, route) {
  const form = route === "/reset-password" ? `<form id="new-password"><label>סיסמה חדשה
<input type="password" name="password" dir="ltr" autocomplete="new-password" minlength="8" maxlength="72" required></label>
<p>8 עד 72 תווים, עם אות לטינית קטנה, אות לטינית גדולה וספרה.</p><button class="button" type="submit">שמירה</button></form>` : "";
  return page(env, accountPages[route], `<div class="admin-narrow form-card" id="account" data-auth="${escapeHtml(authBase(env))}">
<h1>${accountPages[route]}</h1>${form}<p id="form-result" role="status" tabindex="-1"></p><p><a href="/admin">לכניסה לניהול</a></p></div>`);
}

const day = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", dateStyle: "medium" });
const when = event => day.format(new Date(event.event_date)) + (event.event_time ? ", " + event.event_time : "");
const badge = (on, yes, no) => `<span class="badge${on ? " on" : ""}">${on ? yes : no}</span>`;
const seats = event => event.registered + (event.capacity === null ? "" : " מתוך " + event.capacity);

function eventTable(events) {
  return `<div class="table-scroll"><table><thead><tr><th>מפגש</th><th>מועד</th><th>באתר</th><th>הרשמה</th><th>משתתפים</th></tr></thead><tbody>${
    events.map(event => `<tr><td><a href="/admin/events/${event.id}">${escapeHtml(event.title)}</a></td><td>${when(event)}</td>
<td>${badge(event.published, "מפורסם", "טיוטה")}</td><td>${badge(event.registration_open, "פתוחה", "סגורה")}</td><td>${seats(event)}</td></tr>`).join("")
  }</tbody></table></div>`;
}

async function dashboard(env, user) {
  const events = await allEvents(env);
  const upcoming = events.filter(event => !isPast(event));
  const past = events.filter(event => isPast(event)).reverse();
  return page(env, "מפגשים", `<div class="admin-bar"><h1>מפגשים</h1><a class="button" href="/admin/events/new">מפגש חדש</a></div>
${upcoming.length ? eventTable(upcoming) : "<p>אין מפגשים קרובים.</p>"}
${past.length ? "<h2>מפגשים שעברו</h2>" + eventTable(past) : ""}
<h2>מצגות</h2><p><a href="/slides">למצגת החטיבה באתר</a></p>${templateCard("h3")}`, { user, route: "/admin" });
}

function eventForm(event, action, error) {
  const value = name => escapeHtml(String(event[name] ?? ""));
  const checked = name => event[name] ? " checked" : "";
  return `${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}<form class="form-card" method="post" action="${action}">
<div class="fields"><label class="wide">שם המפגש<input name="title" maxlength="120" required value="${value("title")}"></label>
<label>תאריך<input type="date" name="event_date" required value="${value("event_date")}"></label>
<label>שעה (רשות)<input type="time" name="event_time" value="${value("event_time")}"></label>
<label class="wide">מקום<input name="location" maxlength="200" required value="${value("location")}"></label>
<label class="wide">פרטים (רשות)<textarea name="details" maxlength="2000">${value("details")}</textarea></label>
<label>מספר מקומות (ריק: ללא הגבלה)<input type="number" name="capacity" min="1" max="5000" value="${value("capacity")}"></label></div>
<label class="consent"><input type="checkbox" name="published" value="1"${checked("published")}><span>להציג באתר</span></label>
<label class="consent"><input type="checkbox" name="registration_open" value="1"${checked("registration_open")}><span>לפתוח הרשמה בעמוד המפגש</span></label>
<button class="button" type="submit">שמירה</button></form>`;
}

const confirmForm = (action, question, button) => `<form class="confirm" method="post" action="${action}">
<label><input type="checkbox" name="confirm" value="yes" required> ${question}</label><button class="plain">${button}</button></form>`;

async function registrationsOf(env, id) {
  const { results } = await env.DB.prepare(`SELECT id, parent, phone, email, guests, note, submitted_at
    FROM event_registrations WHERE event_id = ? ORDER BY id`).bind(id).all();
  return results;
}

async function eventPage(env, user, event, { error, values, saved } = {}) {
  const rows = await registrationsOf(env, event.id);
  const list = rows.length ? `<p>${rows.length} הרשמות, ${seats(event)} משתתפים. <a href="/admin/events/${event.id}/registrations.csv">הורדת הרשימה (CSV)</a></p>
<div class="table-scroll"><table><thead><tr><th>שם</th><th>טלפון</th><th>דוא״ל</th><th>משתתפים</th><th>הערה</th><th>נשלח</th><th>מחיקה</th></tr></thead><tbody>${
    rows.map(row => `<tr><td>${escapeHtml(row.parent)}</td><td><bdi dir="ltr">${escapeHtml(row.phone || "")}</bdi></td>
<td><bdi>${escapeHtml(row.email || "")}</bdi></td><td>${row.guests}</td><td>${escapeHtml(row.note)}</td><td>${submitted(row)}</td>
<td>${confirmForm(`/admin/events/${event.id}/registrations/${row.id}/delete`, "לצמיתות", "מחיקה")}</td></tr>`).join("")
  }</tbody></table></div>` : "<p>עדיין אין הרשמות.</p>";
  return page(env, event.title, `<p><a href="/admin">→ לכל המפגשים</a></p><h1>${escapeHtml(event.title)}</h1>
${saved ? '<p class="notice" role="status">השינויים נשמרו.</p>' : ""}
${event.published ? `<p><a href="${escapeHtml(event.url)}">לעמוד המפגש באתר</a></p>` : "<p>המפגש הוא טיוטה ואינו מוצג באתר.</p>"}
${event.path ? "<p>לעמוד של המפגש הזה יש כותרת וטקסט פתיחה קבועים. המועד, המקום, הפרטים וההרשמה מתעדכנים מכאן.</p>" : ""}
${eventForm(values || event, "/admin/events/" + event.id, error)}<h2>הרשמות</h2>${list}
${rows.length ? "" : `<h2>מחיקת המפגש</h2>${confirmForm(`/admin/events/${event.id}/delete`, "למחוק את המפגש לצמיתות", "מחיקה")}`}`,
    { user, status: error ? 400 : 200 });
}

async function registrationsCsv(env, event) {
  const rows = (await registrationsOf(env, event.id))
    .map(row => [row.parent, row.phone, row.email, row.guests, row.note, submitted(row)]);
  return csv(`event-${event.id}-registrations`, [["שם", "טלפון", "דוא״ל", "משתתפים", "הערה", "נשלח"], ...rows]);
}

function readEvent(data) {
  const values = {
    title: text(data.get("title")),
    event_date: text(data.get("event_date")),
    event_time: text(data.get("event_time")) || null,
    location: text(data.get("location")),
    details: String(data.get("details") ?? "").replace(/\r\n?/g, "\n").trim(),
    published: data.get("published") ? 1 : 0,
    registration_open: data.get("registration_open") ? 1 : 0,
    capacity: text(data.get("capacity")) || null,
  };
  const date = /^20\d\d-\d\d-\d\d$/.test(values.event_date) ? new Date(values.event_date + "T00:00:00Z") : null;
  let error;
  if (!values.title || values.title.length > 120 || !values.location || values.location.length > 200) error = "יש למלא שם ומקום.";
  else if (!date || Number.isNaN(+date) || date.toISOString().slice(0, 10) !== values.event_date) error = "התאריך אינו תקין.";
  else if (values.event_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.event_time)) error = "השעה אינה תקינה.";
  else if (values.details.length > 2000) error = "הפרטים ארוכים מ־2,000 תווים.";
  else if (values.capacity && (!/^[1-9]\d{0,3}$/.test(values.capacity) || +values.capacity > 5000)) error = "מספר המקומות צריך להיות בין 1 ל־5,000.";
  else if (values.capacity) values.capacity = +values.capacity;
  return { values, error };
}

// Every change is saved together with a row that says who made it.
const audit = (env, user, action, target) => target === undefined
  ? env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, last_insert_rowid())").bind(user.id, user.email, action)
  : env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, ?)").bind(user.id, user.email, action, target);

const eventFields = ["title", "event_date", "event_time", "location", "details", "published", "registration_open", "capacity"];

async function change(request, env, user, route) {
  if (!request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")) return message(env, "הבקשה לא התקבלה", "יש לשלוח את הטופס מתוך האתר.", 403, user);
  const data = await readForm(request, 32768);
  if (!data) return message(env, "הבקשה לא התקבלה", "הטופס ריק או ארוך מדי.", 400, user);

  if (route === "/admin/events") {
    const { values, error } = readEvent(data);
    if (error) return page(env, "מפגש חדש", `<h1>מפגש חדש</h1>${eventForm(values, "/admin/events", error)}`, { status: 400, user });
    const [created] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO events (title, event_date, event_time, location, details, published, registration_open, capacity)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(...eventFields.map(name => values[name])),
      audit(env, user, "event.create"),
    ]);
    return redirect(`/admin/events/${created.meta.last_row_id}?saved=1`);
  }

  const [, id, rest] = route.match(/^\/admin\/events\/([0-9]{1,9})(\/.*)?$/) || [];
  const event = id && await eventById(env, +id);
  if (!event) return message(env, "לא נמצא", "המפגש לא נמצא.", 404, user);

  if (!rest) {
    const { values, error } = readEvent(data);
    if (error) return eventPage(env, user, event, { error, values });
    await env.DB.batch([
      env.DB.prepare(`UPDATE events SET title = ?, event_date = ?, event_time = ?, location = ?, details = ?, published = ?,
        registration_open = ?, capacity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(...eventFields.map(name => values[name]), event.id),
      audit(env, user, "event.update", event.id),
    ]);
    return redirect(`/admin/events/${event.id}?saved=1`);
  }

  if (data.get("confirm") !== "yes") return message(env, "הפעולה לא בוצעה", "יש לסמן את תיבת האישור לפני מחיקה.", 400, user);
  if (rest === "/delete") {
    const [deleted] = await env.DB.batch([
      env.DB.prepare("DELETE FROM events WHERE id = ? AND NOT EXISTS (SELECT 1 FROM event_registrations WHERE event_id = events.id)").bind(event.id),
      audit(env, user, "event.delete", event.id),
    ]);
    if (!deleted.meta.changes) return message(env, "המפגש לא נמחק", "יש למפגש הרשמות. אפשר להסיר אותו מהאתר במקום למחוק.", 409, user);
    return redirect("/admin");
  }
  const registration = rest.match(/^\/registrations\/([0-9]{1,9})\/delete$/)?.[1];
  if (!registration) return message(env, "לא נמצא", "העמוד לא נמצא.", 404, user);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM event_registrations WHERE id = ? AND event_id = ?").bind(+registration, event.id),
    audit(env, user, "registration.delete", +registration),
  ]);
  return redirect(`/admin/events/${event.id}?saved=1`);
}

async function view(env, user, url) {
  const route = url.pathname;
  if (route === "/admin") return dashboard(env, user);
  if (route === "/admin/events/new") return page(env, "מפגש חדש", `<p><a href="/admin">→ לכל המפגשים</a></p><h1>מפגש חדש</h1>${eventForm({}, "/admin/events")}`, { user });
  const report = await reportPage(env, route, url.searchParams);
  if (report) return page(env, report.title, report.content, { user, route });
  const download = await reportCsv(env, route, url.searchParams);
  if (download) {
    await audit(env, user, download.action, null).run();
    return download.response;
  }
  const [, id, list] = route.match(/^\/admin\/events\/([0-9]{1,9})(\/registrations\.csv)?$/) || [];
  const event = id && await eventById(env, +id);
  if (!event) return message(env, "לא נמצא", "העמוד לא נמצא.", 404, user);
  if (!list) return eventPage(env, user, event, { saved: url.searchParams.has("saved") });
  await audit(env, user, "registrations.export", event.id).run();
  return registrationsCsv(env, event);
}

// The page signs in at the auth service and hands over the refresh token. It is exchanged there, so a made-up
// token never becomes a cookie.
async function startSession(request, env) {
  if (!await allow(env, request, "admin")) return json({ message: "ניסיונות רבים. אפשר לנסות שוב בעוד דקה." }, 429);
  if (Number(request.headers.get("Content-Length")) > 8192) return json({ message: "הבקשה לא התקבלה." }, 400);
  const { refreshToken } = await request.json().catch(() => null) || {};
  const tokens = typeof refreshToken === "string" ? await ask(env, "/refresh", post({ refreshToken })) : null;
  return tokens ? withCookies(json({ message: "" }), signedIn(tokens)) : json({ message: "הכניסה לא הושלמה. אפשר לנסות שוב." }, 401);
}

export async function handleAdmin(request, url, env) {
  const route = url.pathname;
  if (!env.AUTH_URL || !env.AUTH_PROJECT_ID || !env.DB) return message(env, "הניהול אינו זמין", "הניהול אינו מוגדר בסביבה הזו.", 503);
  const read = request.method === "GET";
  if (!read && request.method !== "POST") return respond("Method not allowed", "text/plain", 405, { allow: "GET, POST" });
  if (Object.hasOwn(accountPages, route)) return read ? accountPage(env, route) : respond("Method not allowed", "text/plain", 405, { allow: "GET" });
  if (!read && request.headers.get("Origin") !== url.origin) return message(env, "הבקשה לא התקבלה", "יש לשלוח את הטופס מתוך האתר.", 403);
  try {
    if (!read && route === "/admin/session") return await startSession(request, env);
    if (!read && route === "/admin/sign-out") {
      const refreshToken = readCookie(request, refreshCookie);
      if (refreshToken) await ask(env, "/logout", post({ refreshToken })).catch(() => null);
      return withCookies(redirect("/admin"), signedOut());
    }
    const { user, cookies } = await currentUser(request, env);
    if (!user) return withCookies(signInPage(env), cookies);
    if (!isAdmin(user, env)) {
      return withCookies(page(env, "אין הרשאה", `<h1>החשבון עדיין לא אושר לניהול</h1>
<p>כדי לקבל גישה, שלחו לאחראי האתר את מזהה החשבון:</p><p class="notice"><bdi dir="ltr">${escapeHtml(user.id)}</bdi></p>`, { status: 403, user }), cookies);
    }
    return withCookies(read ? await view(env, user, url) : await change(request, env, user, route), cookies);
  } catch (error) {
    console.error("Admin request failed:", error.message);
    return message(env, "הניהול אינו זמין כרגע", "אפשר לנסות שוב בעוד רגע.", 503);
  }
}
