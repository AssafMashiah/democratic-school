// The admin pages. People sign in with the auth service (AUTH_URL, AUTH_PROJECT_ID). Its accounts are open to
// anyone and carry no roles, so only owners (the ids in the ADMIN_USERS secret) and the members they chose get in.
import { audienceOf, audiences, brochureUrl, removeBrochures } from "./brochure.mjs";
import { accessTabs, appAbilities, appLogo, connectionsPath, examples, skillCard } from "./access.mjs";
import { accessOf, audit, can } from "./admins.mjs";
import { helpPage, helpPath, quickActions, searchButton, searchDialog, searchPage, searchPath, sectionsFor } from "./help.mjs";
import { community, isOver, mapUrl, placeName } from "./community.mjs";
import { allEvents, checkEvent, eventById, maxQuestions, recapOf, saveEvent } from "./events.mjs";
import { imageKinds, maxImageBytes, readImage, removeUnusedImages, saveImage, withImages } from "./event-images.mjs";
import { templateCard } from "./template-card.mjs";
import { badge, card, copyButton, confirmForm, copyText, downloadLink, emptyState, icon, pageHeader } from "./admin-ui.mjs";
import { allGroups, deleteGroup, groupById, readGroup, saveGroup } from "./groups.mjs";
import { allSchools, deleteSchool, readSchool, saveSchool, schoolById, schoolsPath } from "./schools.mjs";
import { membersChange, membersPath, membersView } from "./members.mjs";
import { allLocations, locationById, readLocation, saveLocation } from "./locations.mjs";
import { eventLink, linkImage, linksPage, linksPath } from "./links.mjs";
import { guides, keySettings } from "./mcp-apps.mjs";
import { answerConnection, connectPath, connections, createKey, disconnect, readConnection } from "./mcp-auth.mjs";
import { pagesChange, pagesPath, pagesView } from "./pages-admin.mjs";
import { pagesOn, saveUpload } from "./pages.mjs";
import { teamChange, teamPath, teamView } from "./team-admin.mjs";
import { allow, escapeHtml, json, readBytes, readForm, respond, text } from "./http.mjs";
import { reportCsv, reportPage, reportsPath, submitted } from "./reports.mjs";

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

// The area of each address, by its first part. An address that is not here does not exist, so a new page has to be added.
// "all" is for everybody in the admin.
const areaOf = {
  events: "events", locations: "events", groups: "events", links: "events", schools: "events", pages: "pages", team: "team",
  reports: "family", interest: "family", updates: "family", parents: "family", teachers: "family",
  connections: "ai", connect: "ai", members: "people", help: "all", search: "all",
};
function requiredArea(route) {
  if (/^\/admin\/events\/[^/]+\/registrations(\/|$)/.test(route)) return "family";
  const name = route === "/admin" ? "events" : route.match(/^\/admin\/([a-z]+)(?:[/.]|$)/)?.[1] ?? "";
  return Object.hasOwn(areaOf, name) ? areaOf[name] : null;
}

// A menu item with its group. The group's name shows above its first item.
const menuItems = (env, user, route) => {
  let last;
  return sectionsFor(env, user).map(({ path, name, icon: symbol, group }) => {
    const heading = group === last ? "" : `<span class="menu-group">${group}</span>`;
    last = group;
    return `${heading}<a href="${path}"${path === route ? ' aria-current="page"' : ""}>${icon(symbol)}${name}</a>`;
  }).join("");
};

// The page of an area that the person may only look at. admin.css and admin.js turn its forms off, and the server refuses them anyway.
const viewOnly = (user, route) => {
  const area = route && requiredArea(route);
  return Boolean(area) && area !== "all" && !can(user, area, "edit");
};

const frame = (env, user, route, content) => `<div class="app"><aside class="side">
<a class="brand" href="/admin"><img src="/school-logo.webp" width="32" height="32" alt=""><span>ניהול האתר</span></a>
${searchButton}<nav class="menu" aria-label="ניהול">${menuItems(env, user, route)}</nav>
<div class="foot"><a class="to-site" href="/" aria-label="לאתר">${icon("site")}<span>לאתר</span></a>
<form class="account" method="post" action="/admin/sign-out"><span class="avatar" aria-hidden="true">${escapeHtml(user.email.slice(0, 2).toUpperCase())}</span>
<div class="who"><bdi title="${escapeHtml(user.email)}">${escapeHtml(user.email)}</bdi><span>${user.access.owner ? "אחראי האתר" : user.access.full ? "מנהל מלא" : "גישה לפי הרשאות"}</span></div>
<button class="btn ghost square" aria-label="יציאה" title="יציאה">${icon("out")}</button></form></div>
</aside><main class="page${viewOnly(user, route) ? " view-only" : ""}" id="main">${viewOnly(user, route) ? '<p class="notice view-note">צפייה בלבד. כדי לערוך כאן צריך הרשאה מאחראי האתר.</p>' : ""}${content}</main>${searchDialog}</div>`;

// An approved admin gets the menu around the page. Everybody else gets the narrow page from before sign-in.
function page(env, title, content, { status = 200, user, route, returnsTo = "" } = {}) {
  const connect = env.AUTH_URL ? "'self' " + env.AUTH_URL : "'self'";
  return respond(`<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} | ניהול האתר</title><meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light dark">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/favicon-96.png" type="image/png" sizes="96x96"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="stylesheet" href="/admin.css">
<script type="module" src="/admin.js"></script></head><body>${user?.access ? frame(env, user, route, content)
    : `<main class="signed-out" id="main"><div><img class="logo" src="/school-logo.webp" width="56" height="56" alt="">${content}</div></main>`}</body></html>`, "text/html", status, {
    "x-robots-tag": "noindex, nofollow",
    "content-security-policy": `default-src 'self'; connect-src ${connect}; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'${returnsTo && " " + returnsTo}`,
  });
}

const redirect = location => respond(null, "text/plain", 303, { location });
const message = (env, title, body, status, user) => {
  const back = '<a class="btn" href="/admin">חזרה לניהול</a>';
  const content = user?.access ? pageHeader(escapeHtml(title), { description: escapeHtml(body) }) + back
    : `<h1>${escapeHtml(title)}</h1><p class="intro">${escapeHtml(body)}</p><p class="center">${back}</p>`;
  return page(env, title, content, { status, user });
};

const passwordRule = "8 עד 72 תווים, עם אות לטינית קטנה, אות לטינית גדולה וספרה.";

function signInPage(env) {
  return page(env, "כניסה", `<h1>כניסה לניהול</h1><p class="intro">מפגשים, הרשמות וטפסים של בית הספר.</p>
<form id="sign-in" data-auth="${escapeHtml(authBase(env))}">
<label class="field">דוא״ל<input type="email" name="email" dir="ltr" autocomplete="username" required></label>
<label class="field" id="password-field">סיסמה<input type="password" name="password" dir="ltr" autocomplete="current-password" maxlength="72" required></label>
<button class="btn primary full" type="submit">כניסה</button><p id="form-result" role="status" tabindex="-1"></p></form>
<p class="center"><button class="btn ghost small" type="button" data-mode="forgot">שכחתי סיסמה</button>
<button class="btn ghost small" type="button" data-mode="login" hidden>חזרה לכניסה</button>
<a class="btn ghost small" href="/">לאתר</a></p>
<noscript><p class="intro">הכניסה דורשת JavaScript.</p></noscript>`, { status: 401 });
}

function accountPage(env, route) {
  const form = route === "/reset-password" ? `<form id="new-password"><label class="field">סיסמה חדשה
<input type="password" name="password" dir="ltr" autocomplete="new-password" minlength="8" maxlength="72" required>
<small>${passwordRule}</small></label><button class="btn primary full" type="submit">שמירה</button></form>` : "";
  return page(env, accountPages[route], `<div id="account" data-auth="${escapeHtml(authBase(env))}">
<h1>${accountPages[route]}</h1>${form}<p id="form-result" role="status" tabindex="-1"></p>
<p class="center"><a class="btn ghost small" href="/admin">לכניסה לניהול</a></p></div>`);
}

const day = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", dateStyle: "medium" });
const when = event => day.format(new Date(event.event_date)) + (event.event_time ? ", " + event.event_time : "");
const publishedBadge = event => event.published ? badge("ok", "מפורסם") : badge("", "טיוטה");
const openBadge = event => event.registration_open ? badge("ok", "הרשמה פתוחה") : badge("", "הרשמה סגורה");
const seats = event => event.registered + (event.capacity === null ? "" : " מתוך " + event.capacity);

function eventTable(events) {
  return `<table><thead><tr><th>מפגש</th><th>מועד</th><th>באתר</th><th>הרשמה</th><th>משתתפים</th></tr></thead><tbody>${
    events.map(event => `<tr><td><a href="/admin/events/${event.id}">${escapeHtml(event.title)}</a><div class="place">${escapeHtml(placeName(event))}</div></td>
<td class="nowrap">${when(event)}</td><td>${publishedBadge(event)}</td><td>${openBadge(event)}</td><td class="nowrap">${seats(event)}</td></tr>`).join("")
  }</tbody></table>`;
}

async function dashboard(env, user) {
  const events = await allEvents(env);
  const upcoming = events.filter(event => !isOver(event));
  const past = events.filter(event => isOver(event)).reverse();
  return page(env, "מפגשים", `${pageHeader("מפגשים", { description: "המפגשים שבאתר וההרשמה אליהם.",
    actions: `<a class="btn primary" href="/admin/events/new">${icon("plus")}מפגש חדש</a>` })}
${quickActions(env, user)}
${card("", upcoming.length ? eventTable(upcoming) : emptyState("events", "אין מפגשים קרובים", "מפגש חדש יופיע כאן אחרי השמירה."), { flush: true })}
${past.length ? card("מפגשים שעברו", eventTable(past), { flush: true }) : ""}
${card("מצגות", templateCard("h3"), { action: '<a class="btn small" href="/slides">לכל המצגות</a>' })}`, { user, route: "/admin" });
}

const googleFields = value => `<label class="field wide">מיקום בגוגל (רשות)<input name="google_address" maxlength="200" value="${value("google_address")}">
<small>השם או הכתובת כפי שהם מופיעים ב־Google. לפיהם ייפתח הניווט כשאין קישור.</small></label>
<label class="field wide">קישור ל־Google Maps (רשות)<input type="url" name="map_url" dir="ltr" maxlength="1000" placeholder="https://maps.app.goo.gl/…" value="${value("map_url")}">
<small>ב־Google Maps: שיתוף, ואז העתקת הקישור. כפתור הניווט באתר יוביל אליו.</small></label>`;

// admin.js shows the list of saved places and copies the chosen one into the fields below it, which show only for another place.
const savedPlaces = locations => locations.length ? `<label class="field wide" id="saved-place" hidden>מקום<select>
<option value="">מקום אחר…</option>${locations.map(place => `<option value="${place.id}" data-location="${escapeHtml(place.name)}" data-google_address="${
    escapeHtml(place.google_address)}" data-map_url="${escapeHtml(place.map_url)}">${escapeHtml(place.name)}</option>`).join("")}</select></label>` : "";

const mainGroup = "קבוצת החטיבה (הקבוצה הראשית)";

const groupFields = (group = {}, prefix = "") => `<label class="field wide">שם הקבוצה<input name="${prefix}name" maxlength="80" value="${escapeHtml(group.name || "")}">
<small>מופיע רק בניהול.</small></label>
<label class="field wide">קישור הזמנה<input name="${prefix}url" dir="ltr" maxlength="1000" placeholder="https://chat.whatsapp.com/…" value="${escapeHtml(group.url || "")}">
<small>אפשר להדביק את כל ההודעה שוואטסאפ מציע לשתף. יישמר רק הקישור.</small></label>`;

// admin.js shows the fields of a new group only when it is chosen.
const groupChoice = (event, groups) => {
  const chosen = event.new_group ? "new" : String(event.whatsapp_group_id ?? "");
  const option = (value, name) => `<option value="${value}"${value === chosen ? " selected" : ""}>${name}</option>`;
  return `<label class="field wide">קבוצת וואטסאפ<select name="whatsapp_group_id" id="group">${option("", mainGroup)}${
    groups.map(group => option(String(group.id), escapeHtml(group.name))).join("")}${option("new", "קבוצה חדשה…")}</select>
<small>לשם מוביל כפתור הוואטסאפ בעמוד המפגש.</small></label>
<div class="fields wide" id="new-group">${groupFields(event.new_group, "group_")}</div>`;
};

// The colour of the brochure follows it. A new event starts without a choice, so that nobody skips it.
const audienceChoice = event => {
  const chosen = event.audience || (event.id ? audienceOf(event) : "");
  return `<label class="field wide">למי המפגש?<select name="audience" required>${chosen ? "" : '<option value="">בחירה…</option>'}${
    Object.entries(audiences).map(([value, { choice }]) => `<option value="${value}"${value === chosen ? " selected" : ""}>${choice}</option>`).join("")}</select>
<small>לפי הבחירה נקבע צבע העלון: ירוק עד כיתה ו׳, כחול מכיתה ז׳.</small></label>`;
};

const questionPair = ({ question = "", answer = "" } = {}, prefix = "") => `<div class="pair">
<label class="field">שאלה<input name="${prefix}question" maxlength="200" value="${escapeHtml(question)}"></label>
<label class="field">תשובה<textarea name="${prefix}answer" maxlength="2000">${escapeHtml(answer)}</textarea></label>
<button class="btn small ghost danger" type="button" data-remove>הסרת השאלה</button></div>`;

// admin.js adds and removes pairs. Nothing changes on the site until the form is saved.
const questionFields = (questions = [], prefix = "") => `<fieldset class="questions" id="${prefix}questions" data-max="${maxQuestions}" aria-label="שאלות ותשובות${prefix ? " בסיכום" : ""}">
${questions.map(pair => questionPair(pair, prefix)).join("")}<button class="btn small" type="button" data-add>${icon("plus")}הוספת שאלה</button>
<template>${questionPair({}, prefix)}</template></fieldset>`;

// An optional part of the event form. It stays closed, and says what is in it.
const fold = (title, hint, state, content, open) => `<details class="fold"${open ? " open" : ""}><summary><span>${title}<small>${hint}</small></span>
${state ? badge("ok", state) : badge("", "ריק")}${icon("open")}</summary><div class="fold-body">${content}</div></details>`;
const questionCount = (questions = []) => questions.length === 1 ? "שאלה אחת" : questions.length ? questions.length + " שאלות" : "";

function eventForm(event, action, { locations, groups }, error) {
  const value = name => escapeHtml(String(event[name] ?? ""));
  const toggle = (name, label, hint) => `<label class="toggle"><span>${label}<small>${hint}</small></span>
<input type="checkbox" role="switch" name="${name}" value="1"${event[name] ? " checked" : ""}></label>`;
  const recap = recapOf(event);
  const recapFilled = Boolean(recap.title || recap.intro || recap.watch || recap.pdf || recap.questions?.length);
  const field = key => escapeHtml(recap[key] || "");
  return card("פרטי המפגש", `<form id="event" method="post" action="${action}">
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
<div class="fields"><label class="field wide">שם המפגש<input name="title" maxlength="120" required value="${value("title")}"></label>
<label class="field">תאריך<input type="date" name="event_date" required value="${value("event_date")}"></label>
<label class="field">שעה (רשות)<input type="time" name="event_time" value="${value("event_time")}"></label>
${audienceChoice(event)}
<label class="field wide">קישור לזום (רשות)<input name="zoom_url" id="zoom" dir="ltr" placeholder="https://zoom.us/j/…" value="${value("zoom_url")}">
<small>למפגש מקוון. הקישור יופיע בעמוד המפגש, גלוי לכולם, במקום הכתובת והניווט.</small></label>
<div class="fields wide" id="place">${savedPlaces(locations)}
<div class="fields wide" id="other-place"><label class="field wide">שם וכתובת<input name="location" maxlength="200" required value="${value("location")}"><small>כך המקום מופיע באתר</small></label>
${googleFields(value)}</div></div>
<label class="field wide">פרטים (רשות)<textarea name="details" maxlength="2000">${value("details")}</textarea></label>
${groupChoice(event, groups)}</div>
<div class="folds">${fold("שאלות ותשובות", "יופיעו בעמוד המפגש.", questionCount(event.questions), questionFields(event.questions), error && event.questions?.length)}
${fold("סיכום המפגש", "יחליף את עמוד המפגש מהיום שאחריו.", recapFilled && (questionCount(recap.questions) || "יש סיכום"), `<label class="field">כותרת הסיכום<input name="recap_title" maxlength="120" value="${field("title")}"></label>
<label class="field">סיכום<textarea name="recap_intro" maxlength="2000">${field("intro")}</textarea></label>
<label class="field">קישור לצפייה במצגת<input dir="ltr" name="recap_watch" maxlength="1000" value="${field("watch")}"></label>
<label class="field">קישור להורדת PDF<input dir="ltr" name="recap_pdf" maxlength="1000" value="${field("pdf")}"></label>
<p class="field">שאלות ותשובות בסיכום</p>${questionFields(recap.questions, "recap_")}`, error && recapFilled)}</div>
${toggle("published", "להציג באתר", "מפגש שאינו מוצג נשמר כטיוטה")}
${toggle("registration_open", "לפתוח הרשמה", "טופס ההרשמה יופיע בעמוד המפגש")}
<label class="field" id="capacity">מספר מקומות<input type="number" name="capacity" min="1" max="5000" value="${value("capacity")}"><small>שדה ריק: ללא הגבלה</small></label>
<div class="form-end"><button class="btn primary" type="submit">שמירה</button></div></form>`);
}


// admin.js shrinks the chosen image and sends it. A background is a JPEG, and a logo is a PNG that stays transparent.
const imageSizes = { background: { type: "image/jpeg", side: 1920 }, logo: { type: "image/png", side: 600 } };
const imageHints = {
  background: "ברוחב מלא בראש העמוד, עם מעבר לכהה בחלק התחתון מאחורי הכותרת. כדאי תמונה לרוחב.",
  logo: "מעל הכותרת בעמוד המפגש. כדאי PNG עם רקע שקוף.",
};
const imageForms = event => card("תמונות", Object.entries(imageKinds).map(([kind, name]) => `<div class="image">
<label class="field">${name} (רשות)${event[kind] ? `<img src="${event[kind].url}" alt="">` : ""}
<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="/admin/events/${event.id}/images/${kind}" data-type="${
  imageSizes[kind].type}" data-side="${imageSizes[kind].side}" data-limit="${maxImageBytes}"><small>${imageHints[kind]}</small></label>
<p role="status"></p>${event[kind] ? confirmForm(`/admin/events/${event.id}/images/${kind}/delete`, "לצמיתות", "הסרת התמונה") : ""}</div>`).join(""),
{ hint: "תמונה נשמרת מיד עם הבחירה. בשיתוף הקישור תופיע תמונת הרקע, ובלעדיה הלוגו. שינויים בטופס יש לשמור לפני כן." });

const choices = async env => {
  const [locations, groups] = await Promise.all([allLocations(env), allGroups(env)]);
  return { locations, groups };
};

const newEventPage = async (env, user, values = {}, error) => page(env, "מפגש חדש",
  pageHeader("מפגש חדש", { actions: '<a class="btn" href="/admin">ביטול</a>' }) + eventForm(values, "/admin/events", await choices(env), error) +
    '<p class="muted">תמונת רקע ולוגו אפשר להוסיף אחרי השמירה.</p>',
  { user, route: "/admin", status: error ? 400 : 200 });

async function registrationsOf(env, id) {
  const { results } = await env.DB.prepare(`SELECT id, parent, phone, email, guests, note, submitted_at
    FROM event_registrations WHERE event_id = ? ORDER BY id`).bind(id).all();
  return results;
}

function locationForm(place, action, error) {
  const value = name => escapeHtml(String(place[name] ?? ""));
  return card("פרטי המקום", `<form id="location" method="post" action="${action}">
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
<div class="fields"><label class="field wide">שם וכתובת<input name="name" maxlength="200" required value="${value("name")}"><small>כך המקום מופיע באתר</small></label>
${googleFields(value)}</div><div class="form-end"><button class="btn primary" type="submit">שמירה</button></div></form>`);
}

const mapLink = (place, label) => `<a href="${escapeHtml(mapUrl({ ...place, location: place.location ?? place.name }))}" target="_blank" rel="noopener">${label}</a>`;

async function locationsPage(env, user) {
  const locations = await allLocations(env);
  const list = locations.length ? `<table><thead><tr><th>מקום</th><th>ניווט</th></tr></thead><tbody>${locations.map(place =>
    `<tr><td><a href="/admin/locations/${place.id}">${escapeHtml(place.name)}</a><div class="place">${escapeHtml(place.google_address)}</div></td>
<td class="nowrap">${mapLink(place, "פתיחה במפה")}</td></tr>`).join("")}</tbody></table>` : emptyState("locations", "אין מקומות שמורים", "מקום שמור אפשר לבחור בטופס של כל מפגש.");
  return page(env, "מקומות", `${pageHeader("מקומות", { description: "מקומות שאפשר לבחור בטופס המפגש.",
    actions: `<a class="btn primary" href="/admin/locations/new">${icon("plus")}מקום חדש</a>` })}${card("", list, { flush: true })}`, { user, route: "/admin/locations" });
}

const newLocationPage = (env, user, values = {}, error) => page(env, "מקום חדש",
  pageHeader("מקום חדש", { actions: '<a class="btn" href="/admin/locations">ביטול</a>' }) + locationForm(values, "/admin/locations", error),
  { user, route: "/admin/locations", status: error ? 400 : 200 });

const locationPage = (env, user, place, { error, values, saved } = {}) => page(env, place.name, `${pageHeader(escapeHtml(place.name), {
  actions: '<a class="btn" href="/admin/locations">לכל המקומות</a>' })}
${saved ? '<p class="notice" role="status">השינויים נשמרו.</p>' : ""}
<div class="split">${locationForm(values || place, "/admin/locations/" + place.id, error)}
<div class="stack">${card("ניווט", `<p>${mapLink(place, "בדיקה ב־Google Maps")}</p>`)}
${card("מחיקת המקום", confirmForm(`/admin/locations/${place.id}/delete`, "לצמיתות", "מחיקת המקום"), { hint: "מפגשים שכבר נשמרו עם המקום לא ישתנו." })}</div></div>`,
  { user, route: "/admin/locations", status: error ? 400 : 200 });

async function changeLocation(env, user, data, id, rest) {
  if (rest === "/delete") {
    if (data.get("confirm") !== "yes") return message(env, "הפעולה לא בוצעה", "יש לסמן את תיבת האישור לפני מחיקה.", 400, user);
    await env.DB.batch([env.DB.prepare("DELETE FROM locations WHERE id = ?").bind(+id), audit(env, user, "location.delete", +id)]);
    return redirect("/admin/locations");
  }
  const place = id ? await locationById(env, +id) : null;
  if (rest || (id && !place)) return message(env, "לא נמצא", "המקום לא נמצא.", 404, user);
  const { values, error } = readLocation(data);
  if (error) return place ? locationPage(env, user, place, { error, values }) : newLocationPage(env, user, values, error);
  return redirect(`/admin/locations/${await saveLocation(env, user, values, place?.id)}?saved=1`);
}

const groupForm = (group, action, error) => card("פרטי הקבוצה", `<form id="group-form" method="post" action="${action}">
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
<div class="fields">${groupFields(group)}</div><div class="form-end"><button class="btn primary" type="submit">שמירה</button></div></form>`);

const inviteTo = (url, label) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${label}</a>`;

async function groupsPage(env, user) {
  const row = (name, place, url) => `<tr><td>${name}<div class="place">${place}</div></td><td class="nowrap">${inviteTo(url, "פתיחת ההזמנה")}</td></tr>`;
  const groups = await allGroups(env);
  return page(env, "קבוצות וואטסאפ", `${pageHeader("קבוצות וואטסאפ", { description: "קבוצות שאפשר לבחור בטופס המפגש.",
    actions: `<a class="btn primary" href="/admin/groups/new">${icon("plus")}קבוצה חדשה</a>` })}
${card("", `<table><thead><tr><th>קבוצה</th><th>הזמנה</th></tr></thead><tbody>${
    row(mainGroup, "קבועה באתר: בדף הבית, בלוח המפגשים ובכל מפגש שלא נבחרה לו קבוצה אחרת", community.whatsapp)}${
    groups.map(group => row(`<a href="/admin/groups/${group.id}">${escapeHtml(group.name)}</a>`, `<bdi dir="ltr">${escapeHtml(group.url)}</bdi>`, group.url)).join("")
  }</tbody></table>`, { flush: true })}`, { user, route: "/admin/groups" });
}

const newGroupPage = (env, user, values = {}, error) => page(env, "קבוצה חדשה",
  pageHeader("קבוצה חדשה", { actions: '<a class="btn" href="/admin/groups">ביטול</a>' }) + groupForm(values, "/admin/groups", error),
  { user, route: "/admin/groups", status: error ? 400 : 200 });

const groupPage = (env, user, group, { error, values, saved } = {}) => page(env, group.name, `${pageHeader(escapeHtml(group.name), {
  actions: '<a class="btn" href="/admin/groups">לכל הקבוצות</a>' })}
${saved ? '<p class="notice" role="status">השינויים נשמרו.</p>' : ""}
<div class="split">${groupForm(values || group, "/admin/groups/" + group.id, error)}
<div class="stack">${card("הזמנה", `<p>${inviteTo(group.url, "בדיקת הקישור בוואטסאפ")}</p>`, { hint: "קישור חדש יתעדכן מיד בכל המפגשים של הקבוצה." })}
${card("מחיקת הקבוצה", confirmForm(`/admin/groups/${group.id}/delete`, "לצמיתות", "מחיקת הקבוצה"), { hint: "רק מהרשימה כאן. הקבוצה בוואטסאפ לא תשתנה." })}</div></div>`,
  { user, route: "/admin/groups", status: error ? 400 : 200 });

async function changeGroup(env, user, data, id, rest) {
  const group = id ? await groupById(env, +id) : null;
  if (id && !group) return message(env, "לא נמצא", "הקבוצה לא נמצאה.", 404, user);
  if (rest) {
    if (data.get("confirm") !== "yes") return message(env, "הפעולה לא בוצעה", "יש לסמן את תיבת האישור לפני מחיקה.", 400, user);
    if (!await deleteGroup(env, user, group.id)) return message(env, "הקבוצה לא נמחקה", "יש מפגש שמוביל לקבוצה הזו. צריך לבחור לו קודם קבוצה אחרת.", 409, user);
    return redirect("/admin/groups");
  }
  const { values, error } = readGroup(data);
  if (error) return group ? groupPage(env, user, group, { error, values }) : newGroupPage(env, user, values, error);
  return redirect(`/admin/groups/${await saveGroup(env, user, values, group?.id)}?saved=1`);
}

// The schools that the interest form offers. A family whose school is not here chooses "אחר" and types it.
const schoolForm = (school, action, error) => card("פרטי בית הספר", `<form method="post" action="${action}">
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
<div class="fields"><label class="field wide">שם בית הספר<input name="name" maxlength="100" required value="${escapeHtml(school.name || "")}"></label></div>
<div class="form-end"><button class="btn primary" type="submit">שמירה</button></div></form>`);

async function schoolsPage(env, user) {
  const schools = await allSchools(env);
  return page(env, "בתי ספר", `${pageHeader("בתי ספר", { description: "הרשימה שמוצגת בשאלה ״מוסד חינוכי נוכחי״ בטופס הבעת העניין. משפחה שבית הספר שלה לא ברשימה בוחרת ״אחר״ וכותבת את השם.",
    actions: `<a class="btn primary" href="${schoolsPath}/new">${icon("plus")}בית ספר חדש</a>` })}
${card(schools.length ? `${schools.length} בתי ספר` : "", schools.length ? `<table><thead><tr><th>בית ספר</th></tr></thead><tbody>${
    schools.map(school => `<tr><td><a href="${schoolsPath}/${school.id}">${escapeHtml(school.name)}</a></td></tr>`).join("")}</tbody></table>`
    : emptyState("teachers", "אין בתי ספר ברשימה. בטופס תופיע שאלה פתוחה."), { flush: true })}`, { user, route: schoolsPath });
}

const newSchoolPage = (env, user, values = {}, error) => page(env, "בית ספר חדש",
  pageHeader("בית ספר חדש", { actions: `<a class="btn" href="${schoolsPath}">ביטול</a>` }) + schoolForm(values, schoolsPath, error),
  { user, route: schoolsPath, status: error ? 400 : 200 });

const schoolPage = (env, user, school, { error, values, saved } = {}) => page(env, school.name, `${pageHeader(escapeHtml(school.name), {
  actions: `<a class="btn" href="${schoolsPath}">לכל בתי הספר</a>` })}
${saved ? '<p class="notice" role="status">השינויים נשמרו.</p>' : ""}
<div class="split">${schoolForm(values || school, `${schoolsPath}/${school.id}`, error)}
<div class="stack">${card("הסרה מהרשימה", confirmForm(`${schoolsPath}/${school.id}/delete`, "מהרשימה", "הסרת בית הספר"), { hint: "טפסים שכבר נשלחו שומרים את השם שנבחר בהם." })}</div></div>`,
  { user, route: schoolsPath, status: error ? 400 : 200 });

async function changeSchool(env, user, data, id, rest) {
  const school = id ? await schoolById(env, +id) : null;
  if (id && !school) return message(env, "לא נמצא", "בית הספר לא נמצא.", 404, user);
  if (rest) {
    if (data.get("confirm") !== "yes") return message(env, "הפעולה לא בוצעה", "יש לסמן את תיבת האישור לפני הסרה.", 400, user);
    await deleteSchool(env, user, school.id);
    return redirect(schoolsPath);
  }
  const { values, error } = readSchool(data);
  if (error) return school ? schoolPage(env, user, school, { error, values }) : newSchoolPage(env, user, values, error);
  return redirect(`${schoolsPath}/${await saveSchool(env, user, values, school?.id)}?saved=1`);
}

async function eventPage(env, user, url, event, { error, values, saved } = {}) {
  const family = can(user, "family"); // Without it the registrations are not even read.
  const [rows, options, pictured] = await Promise.all([family ? registrationsOf(env, event.id) : [], choices(env), withImages(env, event)]);
  const list = rows.length ? `<table><thead><tr><th>שם</th><th>טלפון</th><th>דוא״ל</th><th>משתתפים</th><th>הערה</th><th>נשלח</th><th>מחיקה</th></tr></thead><tbody>${
    rows.map(row => `<tr><td>${escapeHtml(row.parent)}</td><td class="nowrap"><bdi dir="ltr">${escapeHtml(row.phone || "")}</bdi></td>
<td><bdi>${escapeHtml(row.email || "")}</bdi></td><td>${row.guests}</td><td>${escapeHtml(row.note)}</td><td class="nowrap">${submitted(row)}</td>
<td>${confirmForm(`/admin/events/${event.id}/registrations/${row.id}/delete`, "לצמיתות", "מחיקה", " ghost")}</td></tr>`).join("")
  }</tbody></table>` : emptyState("parents", "עדיין אין הרשמות", event.registration_open ? "" : "ההרשמה למפגש הזה סגורה.");
  return page(env, event.title, `${pageHeader(escapeHtml(event.title), {
    badges: publishedBadge(event) + openBadge(event), description: when(event) + " · " + escapeHtml(placeName(event)),
    actions: event.published ? `${isOver(event) ? "" : `<a class="btn" href="${escapeHtml(brochureUrl(event))}" target="_blank" rel="noopener">${icon("download")}עלון PDF</a>`}<a class="btn" href="${escapeHtml(event.url)}">${icon("site")}לעמוד באתר</a>` : "",
  })}
${saved ? '<p class="notice" role="status">השינויים נשמרו.</p>' : ""}
<div class="split">${eventForm(values || event, "/admin/events/" + event.id, options, error)}
<div class="stack">${card("הרשמה", `<dl class="facts">${family ? `<div><dt>הרשמות</dt><dd>${rows.length}</dd></div>` : ""}<div><dt>משתתפים</dt><dd>${seats(event)}</dd></div></dl>`)}
${eventLink(env, url, event)}
${imageForms(pictured)}
${event.zoom_url ? card("זום", `<p><a href="${escapeHtml(event.zoom_url)}" target="_blank" rel="noopener">בדיקת הקישור לזום</a></p>`, { hint: "לשם מוביל הכפתור בעמוד המפגש." })
    : card("ניווט", `<p>${mapLink(event, "בדיקה ב־Google Maps")}</p>`, { hint: "לשם מוביל כפתור הניווט באתר." })}
${event.path ? card("עמוד קבוע", '<p class="muted">לעמוד של המפגש הזה יש כותרת וטקסט פתיחה קבועים. כל השאר מתעדכן מכאן, גם הכותרת והתיאור בחיפוש ובשיתוף.</p>') : ""}
${event.registered ? "" : card("מחיקת המפגש", confirmForm(`/admin/events/${event.id}/delete`, "לצמיתות", "מחיקת המפגש"))}</div></div>
${!family ? "" : card("הרשמות", list, { flush: true, action: rows.length ? `<div class="actions"><a class="btn" href="${reportsPath}/events/${event.id}">${icon("reports")}לדוח</a>${downloadLink(`${reportsPath}/events/${event.id}.csv`)}</div>` : "" })}`,
    { user, route: "/admin", status: error ? 400 : 200 });
}

// The browser sends the image itself, already small, and gets a short answer.
async function uploadImage(request, env, user, id, kind) {
  const event = await withImages(env, await eventById(env, +id));
  if (!event) return json({ message: "המפגש לא נמצא." }, 404);
  if (!env.IMAGES) return json({ message: "שמירת תמונות אינה מוגדרת בסביבה הזו." }, 503);
  const bytes = await readBytes(request, maxImageBytes);
  const image = bytes && readImage(bytes);
  if (!image) return json({ message: "התמונה לא נשמרה. אפשר לשמור תמונת JPG או PNG עד 600KB." }, 400);
  await env.DB.batch([await saveImage(env, event.id, kind, bytes, image), audit(env, user, `event.${kind}.update`, event.id)]);
  await removeUnusedImages(env, event);
  return json({ message: "" });
}

async function uploadPageImage(request, env, user, action) {
  if (!env.IMAGES) return json({ message: "שמירת תמונות אינה מוגדרת בסביבה הזו." }, 503);
  const bytes = await readBytes(request, maxImageBytes);
  const image = bytes && readImage(bytes);
  if (!image) return json({ message: "התמונה לא נשמרה. אפשר לשמור תמונת JPG או PNG עד 600KB." }, 400);
  return json({ url: await saveUpload(env, user, bytes, image, action) });
}

// An app asks to connect. Only an approved admin gets here, and nothing happens before the button.
function connectPage(env, user, asked) {
  if (!asked) return message(env, "אי אפשר לחבר", "הבקשה אינה מאפליקציה מוכרת, או שחסרים בה פרטים. אפשר להתחיל שוב מתוך האפליקציה, או להשתמש במפתח אישי מעמוד ״אפליקציות AI״.", 400, user);
  const { client, fields, redirect } = asked;
  return page(env, "חיבור אפליקציה", pageHeader(client.name + ": לחבר לאתר?", { description: "האפליקציה תפעל בשם החשבון " + `<bdi>${escapeHtml(user.email)}</bdi>, ורק במה שמותר לו.` }) +
    card("מה יתאפשר", `<ul>${appAbilities(user).map(line => `<li>${line}</li>`).join("")}</ul><p>אין גישה להרשמות, לטפסים ולפרטי משפחות, ואי אפשר למחוק. כל שינוי נרשם. אם ההרשאות של החשבון ישתנו, גם אלה של האפליקציה ישתנו.</p>
<p>אחרי האישור חוזרים אל <bdi class="mono" dir="ltr">${escapeHtml(redirect.host)}</bdi>. יש לאשר רק אם התחלת את החיבור בעצמך.</p>
<form method="post" action="${connectPath}">${Object.entries(fields).map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`).join("")}
<div class="form-end"><button class="btn" name="answer" value="no">ביטול</button><button class="btn primary" name="answer" value="yes">חיבור</button></div></form>`),
  { user, route: "/admin/connections", returnsTo: redirect.origin });
}

const moment = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", dateStyle: "short", timeStyle: "short" });

const ways = { "sign-in": "כניסה ואישור", key: "עם מפתח אישי", away: "רק בארצות הברית", none: "לא נתמך" };

// One app is a tile. Opening it takes the whole row and closes the one that was open.
const appTile = address => ({ name, logo, way, link, note, steps, code }) => `<details class="app-tile" name="app"><summary>${appLogo(name, logo)}
<span class="app-name"><strong>${name}</strong><span>${ways[way]}</span></span>${icon("open")}</summary><div class="app-steps">
${note ? `<p class="app-note">${note}</p>` : ""}${steps ? `<ol>${steps.map(step => `<li><span>${step}</span></li>`).join("")}</ol>` : ""}${code ? copyText(escapeHtml(code)) : ""}
${way === "none" ? "" : `<div class="actions">${link ? `<a class="btn primary" href="${escapeHtml(link)}" target="_blank" rel="noopener">פתיחת ${name}${icon("site")}</a>` : ""}
${way === "key" ? '<a class="btn" href="#key">יצירת מפתח</a>' : copyButton(escapeHtml(address), "העתקת הכתובת")}</div>`}</div></details>`;

const connectionRow = (row, mine = false) => `<li>${appLogo(row.name)}<div class="app-name"><strong>${escapeHtml(row.name)}</strong>
<span>${mine ? "" : `<bdi>${escapeHtml(row.admin_email)}</bdi> · `}${row.key ? "מפתח עד " + day.format(row.refresh_expires * 1000) : "פעילות אחרונה " + moment.format(row.refreshed_at * 1000)}</span></div>
${confirmForm(`${connectionsPath}/${row.id}/delete`, "לנתק", "ניתוק", " ghost")}</li>`;

// The common apps come first. The rest, and the keys, wait in closed parts.
async function connectionsPage(env, user, origin, { created, error } = {}) {
  const address = origin + "/mcp";
  const [mine, others] = [[], []];
  for (const row of await connections(env, user)) (row.admin_id === user.id ? mine : others).push(row);
  const apps = guides(address);
  const common = ["Claude", "ChatGPT"];
  const grid = chosen => `<div class="app-grid">${chosen.map(appTile(address)).join("")}</div>`;
  const part = (title, hint, content, { open = false, id = "" } = {}) => `<details class="fold"${id && ` id="${id}"`}${open ? " open" : ""}><summary><span>${title}<small>${hint}</small></span>${icon("open")}</summary><div class="fold-body">${content}</div></details>`;
  const list = (title, rows, own) => rows.length ? card(title, `<ul class="app-list">${rows.map(row => connectionRow(row, own)).join("")}</ul>`, { action: badge("ok", String(rows.length)), flush: true }) : "";
  const shown = created ? card(`המפתח של ${escapeHtml(created.name)} מוכן`, `<p>המפתח מוצג רק עכשיו. מי שמחזיק בו יכול לפעול באתר בשמך, ולכן אין לשלוח אותו לאיש.</p>
<p class="field">מפתח</p>${copyText(created.key)}
<p class="field">הגדרות JSON, למשל ל־MiniMax</p>${copyText(escapeHtml(keySettings(address, created.key)))}`) : "";
  const asks = examples(user);
  return page(env, "אפליקציות AI", `${pageHeader("אפליקציות AI", { description: "מבקשים מ־Claude או מאפליקציה אחרת לעדכן את האתר, במקום למלא טפסים. האפליקציה יכולה לעשות רק מה שמותר לך.",
    actions: `<a class="btn" href="${helpPath}#claude">${icon("help")}איך זה עובד?</a>` })}
${accessTabs(user, connectionsPath)}
${shown}${list("מחובר עכשיו", mine, true)}
${skillCard()}
<section class="app-address"><h2>חיבור אפליקציה בשלושה צעדים</h2><ol class="three"><li>בוחרים אפליקציה ופותחים אותה.</li><li>אם היא מבקשת כתובת, מדביקים את זו:</li><li>נכנסים לניהול ולוחצים ״חיבור״.</li></ol>${copyText(escapeHtml(address))}</section>
${grid(apps.filter(app => common.includes(app.name)))}
<section class="card"><div class="card-body more">${part("אפליקציות נוספות", "Gemini CLI, Grok, Mistral, Perplexity, Cursor", grid(apps.filter(app => app.way === "sign-in" && !common.includes(app.name))))}
${part("חיבור עם מפתח אישי", "לאפליקציה שאין בה כניסה מהדפדפן, כמו MiniMax ו־Manus", `${grid(apps.filter(app => app.way === "key"))}
<form class="key-form" method="post" action="${connectionsPath}">${error ? '<p class="notice error" role="alert">יש למלא שם עד 60 תווים.</p>' : ""}
<label class="field">לאיזו אפליקציה המפתח?<input name="name" maxlength="60" required placeholder="MiniMax"></label>
<button class="btn primary" type="submit">יצירת מפתח</button></form><p class="muted">המפתח תקף לשנה, ואפשר לנתק אותו בכל רגע.</p>`, { open: error, id: "key" })}
${part("לא זמין כרגע", "המגבלה היא של האפליקציה עצמה", grid(apps.filter(app => ["away", "none"].includes(app.way))))}</div></section>
${asks ? card("מה אפשר לבקש?", `<ul class="examples">${asks}</ul>`, { hint: "אחרי החיבור כותבים לאפליקציה בעברית, כמו לאדם." }) : ""}
${list("אפליקציות של אנשים אחרים", others)}`, { user, route: connectionsPath, status: error ? 400 : 200 });
}

const forbidden = (env, user) => message(env, "אין הרשאה", "האזור הזה או הפעולה הזו אינם פתוחים לחשבון שלך. אחראי האתר יכולים לשנות את זה.", 403, user);

async function change(request, env, user, route) {
  const upload = route.match(/^\/admin\/events\/([0-9]{1,9})\/images\/(background|logo)$/);
  if (upload) return uploadImage(request, env, user, upload[1], upload[2]);
  if (route === pagesPath + "/images" && pagesOn(env)) return uploadPageImage(request, env, user, "page.image");
  if (route === teamPath + "/images") return uploadPageImage(request, env, user, "team.image");
  if (!request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")) return message(env, "הבקשה לא התקבלה", "יש לשלוח את הטופס מתוך האתר.", 403, user);
  const data = await readForm(request, 512 * 1024); // Hebrew takes six bytes a letter in a form.
  if (!data) return message(env, "הבקשה לא התקבלה", "הטופס ריק או ארוך מדי.", 400, user);

  if (pagesOn(env) && (route + "/").startsWith(pagesPath + "/")) {
    const answer = await pagesChange(env, user, route, data);
    if (!answer) return message(env, "לא נמצא", "העמוד לא נמצא.", 404, user);
    return answer.location ? redirect(answer.location) : page(env, answer.title, answer.content, { user, route: pagesPath, status: answer.status });
  }

  if ((route + "/").startsWith(teamPath + "/")) {
    const answer = await teamChange(env, user, route, data);
    if (!answer) return message(env, "לא נמצא", "לא נמצא בצוות.", 404, user);
    return answer.location ? redirect(answer.location) : page(env, answer.title, answer.content, { user, route: teamPath, status: answer.status });
  }

  if ((route + "/").startsWith(membersPath + "/")) {
    const answer = await membersChange(env, user, route, data);
    if (!answer) return message(env, "לא נמצא", "החשבון לא נמצא.", 404, user);
    return answer.location ? redirect(answer.location) : page(env, answer.title, answer.content, { user, route: membersPath, status: answer.status });
  }

  if (route === "/admin/events") {
    const { values, error } = await checkEvent(env, data);
    if (error) return newEventPage(env, user, values, error);
    return redirect(`/admin/events/${await saveEvent(env, user, values)}?saved=1`);
  }

  if (route === connectPath) {
    const origin = new URL(request.url).origin;
    const asked = readConnection(data, origin);
    return asked ? redirect(await answerConnection(env, user, asked, origin, data.get("answer") === "yes")) : connectPage(env, user, null);
  }
  if (route === "/admin/connections") {
    const created = await createKey(env, user, data);
    return connectionsPage(env, user, new URL(request.url).origin, created ? { created } : { error: true });
  }
  const connection = route.match(/^\/admin\/connections\/([0-9]{1,9})\/delete$/)?.[1];
  if (connection) {
    if (data.get("confirm") !== "yes") return message(env, "הפעולה לא בוצעה", "יש לסמן את תיבת האישור לפני הניתוק.", 400, user);
    if (!await disconnect(env, user, +connection)) return message(env, "לא נמצא", "האפליקציה כבר אינה מחוברת.", 404, user);
    return redirect(connectionsPath);
  }

  const place = route.match(/^\/admin\/locations(?:\/([0-9]{1,9})(\/delete)?)?$/);
  if (place) return changeLocation(env, user, data, place[1], place[2]);

  const group = route.match(/^\/admin\/groups(?:\/([0-9]{1,9})(\/delete)?)?$/);
  if (group) return changeGroup(env, user, data, group[1], group[2]);

  const school = route.match(/^\/admin\/schools(?:\/([0-9]{1,9})(\/delete)?)?$/);
  if (school) return changeSchool(env, user, data, school[1], school[2]);

  const [, id, rest] = route.match(/^\/admin\/events\/([0-9]{1,9})(\/.*)?$/) || [];
  const event = id && await eventById(env, +id);
  if (!event) return message(env, "לא נמצא", "המפגש לא נמצא.", 404, user);

  if (!rest) {
    const { values, error } = await checkEvent(env, data, event.recap);
    if (error) return eventPage(env, user, new URL(request.url), event, { error, values });
    return redirect(`/admin/events/${await saveEvent(env, user, values, event.id)}?saved=1`);
  }

  if (data.get("confirm") !== "yes") return message(env, "הפעולה לא בוצעה", "יש לסמן את תיבת האישור לפני מחיקה.", 400, user);
  const pictured = await withImages(env, event);
  if (rest === "/delete") {
    const [deleted] = await env.DB.batch([
      env.DB.prepare("DELETE FROM events WHERE id = ? AND NOT EXISTS (SELECT 1 FROM event_registrations WHERE event_id = events.id)").bind(event.id),
      env.DB.prepare("DELETE FROM event_images WHERE event_id = ? AND NOT EXISTS (SELECT 1 FROM events WHERE id = event_id)").bind(event.id),
      audit(env, user, "event.delete", event.id),
    ]);
    if (!deleted.meta.changes) return message(env, "המפגש לא נמחק", "יש למפגש הרשמות. אפשר להסיר אותו מהאתר במקום למחוק.", 409, user);
    await removeUnusedImages(env, pictured);
    await removeBrochures(env, event.id);
    return redirect("/admin");
  }
  const kind = rest.match(/^\/images\/(background|logo)\/delete$/)?.[1];
  if (kind) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM event_images WHERE event_id = ? AND kind = ?").bind(event.id, kind),
      audit(env, user, `event.${kind}.delete`, event.id),
    ]);
    await removeUnusedImages(env, pictured);
    return redirect(`/admin/events/${event.id}?saved=1`);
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
  if (route === helpPath || route === searchPath) {
    const shown = route === helpPath ? helpPage(env, user) : await searchPage(env, user);
    return page(env, shown.title, shown.content, { user, route });
  }
  if (route === "/admin") return dashboard(env, user);
  if (route === "/admin/events/new") return newEventPage(env, user);
  if (pagesOn(env) && (route + "/").startsWith(pagesPath + "/")) {
    const answer = await pagesView(env, url);
    if (!answer) return message(env, "לא נמצא", "העמוד לא נמצא.", 404, user);
    return answer.html ? respond(answer.html, "text/html", 200, { "x-robots-tag": "noindex, nofollow" }) : page(env, answer.title, answer.content, { user, route: pagesPath, status: answer.status });
  }
  if ((route + "/").startsWith(teamPath + "/")) {
    const answer = await teamView(env, url);
    return answer ? page(env, answer.title, answer.content, { user, route: teamPath }) : message(env, "לא נמצא", "לא נמצא בצוות.", 404, user);
  }
  if ((route + "/").startsWith(membersPath + "/")) {
    const answer = await membersView(env, user, url);
    return answer ? page(env, answer.title, answer.content, { user, route: membersPath, status: answer.status }) : message(env, "לא נמצא", "העמוד לא נמצא.", 404, user);
  }
  if (route === connectPath) return connectPage(env, user, readConnection(url.searchParams, url.origin));
  if (route === "/admin/connections") return connectionsPage(env, user, url.origin);
  if (route === "/admin/locations") return locationsPage(env, user);
  if (route === "/admin/locations/new") return newLocationPage(env, user);
  const placeId = route.match(/^\/admin\/locations\/([0-9]{1,9})$/)?.[1];
  if (placeId) {
    const place = await locationById(env, +placeId);
    return place ? locationPage(env, user, place, { saved: url.searchParams.has("saved") }) : message(env, "לא נמצא", "המקום לא נמצא.", 404, user);
  }
  if (route === schoolsPath) return schoolsPage(env, user);
  if (route === schoolsPath + "/new") return newSchoolPage(env, user);
  const schoolId = route.match(/^\/admin\/schools\/([0-9]{1,9})$/)?.[1];
  if (schoolId) {
    const school = await schoolById(env, +schoolId);
    return school ? schoolPage(env, user, school, { saved: url.searchParams.has("saved") }) : message(env, "לא נמצא", "בית הספר לא נמצא.", 404, user);
  }
  if (route === "/admin/groups") return groupsPage(env, user);
  if (route === "/admin/groups/new") return newGroupPage(env, user);
  const groupId = route.match(/^\/admin\/groups\/([0-9]{1,9})$/)?.[1];
  if (groupId) {
    const group = await groupById(env, +groupId);
    return group ? groupPage(env, user, group, { saved: url.searchParams.has("saved") }) : message(env, "לא נמצא", "הקבוצה לא נמצאה.", 404, user);
  }
  if (route === linksPath) {
    const links = await linksPage(env, url);
    return links ? page(env, links.title, links.content, { user, route, status: links.status }) : message(env, "לא נמצא", "הטופס או המפגש לא נמצאו.", 404, user);
  }
  if (route === linksPath + "/qr.png") return await linkImage(env, url) || message(env, "לא נמצא", "הטופס או המפגש לא נמצאו.", 404, user);
  const report = await reportPage(env, route, url.searchParams);
  if (report) return page(env, report.title, report.content, { user, route: reportsPath });
  const download = await reportCsv(env, route, url.searchParams);
  if (download) {
    await audit(env, user, download.action, download.target).run();
    return download.response;
  }
  const id = route.match(/^\/admin\/events\/([0-9]{1,9})$/)?.[1];
  const event = id && await eventById(env, +id);
  if (!event) return message(env, "לא נמצא", "העמוד לא נמצא.", 404, user);
  return eventPage(env, user, url, event, { saved: url.searchParams.has("saved") });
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
  const response = await answerAdmin(request, url, env);
  // Claude opens the approval in a small window and must be able to close it.
  if (url.pathname === connectPath) response.headers.set("cross-origin-opener-policy", "unsafe-none");
  return response;
}

async function answerAdmin(request, url, env) {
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
    user.access = await accessOf(user, env);
    if (!user.access) {
      return withCookies(page(env, "אין הרשאה", `<h1>החשבון עדיין לא אושר לניהול</h1>
<p class="intro">כדי לקבל גישה, שלחו לאחראי האתר את מזהה החשבון:</p><p class="account-id mono"><bdi dir="ltr">${escapeHtml(user.id)}</bdi></p>
<div class="center"><form method="post" action="/admin/sign-out"><button class="btn ghost small">יציאה</button></form><a class="btn ghost small" href="/">לאתר</a></div>`, { status: 403, user }), cookies);
    }
    const area = requiredArea(route);
    if (!area) return withCookies(message(env, "לא נמצא", "העמוד לא נמצא.", 404, user), cookies);
    // Who may not see the events starts at the first page that is open to them.
    if (read && route === "/admin" && !can(user, area)) return withCookies(redirect(sectionsFor(env, user)[0].path), cookies);
    // The one check of permissions, before anything is read or changed. A form for something new is for who may save it.
    if (area !== "all" && !can(user, area, read && !route.endsWith("/new") ? "view" : "edit")) return withCookies(forbidden(env, user), cookies);
    return withCookies(read ? await view(env, user, url) : await change(request, env, user, route), cookies);
  } catch (error) {
    console.error("Admin request failed:", error.message);
    return message(env, "הניהול אינו זמין כרגע", "אפשר לנסות שוב בעוד רגע.", 503);
  }
}
