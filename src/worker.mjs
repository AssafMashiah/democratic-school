import { community, isOver, renderCommunity } from "./community.mjs";
import { calendarFeed, calendarPage, feedPath } from "./calendar.mjs";
import { committees } from "./committees.mjs";
import { findEvent, hasRecap, loadEvents, recapOf, recapsOf, register, registrationForm, validMaterial } from "./events.mjs";
import { audienceOf, audiences, brochureLink, brochureRoute, brochureUrl, serveBrochure, shortDate } from "./brochure.mjs";
import { serveImage, withBackground } from "./event-images.mjs";
import { handleAdmin, isAdminRoute } from "./admin.mjs";
import { handleMcp } from "./mcp.mjs";
import { discovery, registerApp, token } from "./mcp-auth.mjs";
import { countCompleted, countOpened, isLabel } from "./measure.mjs";
import { googleTag } from "./google-tag.mjs";
import { allow, escapeHtml, json, readForm, respond, securityHeaders, text } from "./http.mjs";
import { applyTeacher, teacherForm } from "./teachers.mjs";
import { allSchools, schoolAnswer, schoolField } from "./schools.mjs";
import { splitIntro, withLinks } from "./rich-text.mjs";
import { teamPage } from "./team.mjs";
import { communityPage, educationPart, fill, menuPages, pageLinks, pagePath, servePage } from "./pages.mjs";
import assets, { versions } from "./assets.mjs";

const dataset = "9ad3862c-8391-4b2f-84a4-2d4c68625f4b";
const noticeVersion = "community-contact-v1";
const interestNoticeVersion = "interest-per-child-v2";
// The answers of "היכרות עם החינוך הדמוקרטי" on the interest form.
export const familiarities = ["קראתי בנושא", "ניסיון אישי או היכרות", "מכיר/ה בערך", "לא מכיר/ה", "אחר"];
const types = {
  "/slides": "text/html",
  "/slides.js": "text/javascript",
  "/events/2026-12-27": "text/html",
  "/menu.js": "text/javascript",
  "/admin.js": "text/javascript",
  "/admin.css": "text/css",
  "/community": "text/html",
  "/team.js": "text/javascript",
  "/faculty": "text/html",
  "/teachers": "text/html",
  "/calendar": "text/html",
  "/analytics.js": "text/javascript",
  "/google-tag.js": "text/javascript",
  "/": "text/html",
  "/pedagogy": "text/html",
  "/interest": "text/html",
  "/school-style-v14.css": "text/css",
  "/interest-form-v3.js": "text/javascript",
  "/school-style-v15.css": "text/css",
  "/school-pages.css": "text/css",
  "/interest-form-v4.js": "text/javascript",
  "/thanks": "text/html",
  "/thanks-v2.js": "text/javascript",
  "/llms.txt": "text/plain",
  "/learning-motion.js": "text/javascript",
  "/pedagogy.js": "text/javascript",
  "/form-growth.js": "text/javascript",
  "/vendor/gsap-3.15.1.min.js": "text/javascript",
};

// Images moved from the Worker to static/images/. Shared links and older pages still ask for these addresses.
const movedImages = /^\/(?:presentation|sapling|families|lab|mentor|neighbors|meadow|school-garden|school-round-table|learning-icons|og-school)\.(?:webp|jpg)$/;

// Pages that joined another page. Their addresses are shared and printed, so they keep leading to the same content.
const movedPages = {
  "/parents": ["/community", "#join"],
  "/school/community": ["/community"], "/community.html": ["/community"],
  "/school/democratic-education": ["/pedagogy", "#democratic-education"], "/democratic-education.html": ["/pedagogy", "#democratic-education"],
  "/school/team": ["/faculty", "#pre"], "/team.html": ["/faculty", "#pre"],
};

function identity(value) {
  return text(value).toLowerCase().replace(/[\p{P}\p{M}\s]/gu, "");
}

// Forms with the same parent ID are for the same child when one name holds every word of the other,
// so "נועה" and "נועה כהן" match, and "נועה כהן" and "דן כהן" do not.
function sameChild(a, b) {
  const [short, long] = [a, b].map(name => new Set(text(name).split(/[\s\p{Pd}]+/u).map(identity).filter(Boolean)))
    .sort((x, y) => x.size - y.size);
  return short.size > 0 && [...short].every(word => long.has(word));
}

async function cityStreets(request, url, env, context) {
  const city = text(url.searchParams.get("city"));
  if (city.length < 2 || city.length > 80 || !/^[\p{Script=Hebrew}\p{M}\s'’"״׳-]+$/u.test(city)) {
    return json({ streets: [] });
  }

  const key = new URL("/api/streets", url);
  key.searchParams.set("city", city);
  const cache = globalThis.caches?.default;
  const cached = await cache?.match(key.href);
  if (cached) return cached;
  if (!await allow(env, request, "street")) return json({ streets: [] }, 429);

  const dataUrl = new URL("https://data.gov.il/api/3/action/datastore_search");
  dataUrl.search = new URLSearchParams({
    resource_id: dataset,
    filters: JSON.stringify({ "שם_ישוב": city }),
    fields: "שם_רחוב",
    limit: "5000",
  });
  try {
    const response = await fetch(dataUrl, { signal: AbortSignal.timeout(4500) });
    if (!response.ok) return json({ streets: [] }, 503);
    const data = await response.json();
    if (!data.success || !Array.isArray(data.result?.records)) return json({ streets: [] }, 503);
    const streets = [...new Set(data.result.records.map(row => text(row["שם_רחוב"])).filter(Boolean))];
    streets.sort((a, b) => a.localeCompare(b, "he"));
    const result = json({ streets }, 200, { "cache-control": "public, max-age=3600" });
    if (cache) context.waitUntil(cache.put(key.href, result.clone()).catch(() => {}));
    return result;
  } catch {
    return json({ streets: [] }, 503);
  }
}

const siteOrigins = env => [env.SITE_ORIGIN, env.PUBLIC_SITE_ORIGIN, ...(env.ALTERNATE_SITE_ORIGINS || "").split(",")].filter(Boolean);

function acceptsSubmissions(origin, env) {
  return siteOrigins(env).includes(origin) &&
    env.ACCEPT_SUBMISSIONS === "true" && env.DATA_CONTROLLER && env.DB && env.PUBLIC_RATE &&
    /^[^\s<>"'@]+@[^\s<>"'@]+\.[^\s<>"'@]+$/u.test(env.SCHOOL_CONTACT || "");
}

async function submit(request, url, env) {
  if (request.method !== "POST") return json({ message: "יש לשלוח את הטופס מתוך האתר." }, 405, { allow: "POST" });
  if (!acceptsSubmissions(url.origin, env)) {
    return json({ message: "הטופס יוצג לשליחה לאחר פרסומו." }, 503);
  }
  if (request.headers.get("Origin") !== url.origin || !request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")) {
    return json({ message: "יש לשלוח את הטופס מתוך האתר." }, 403);
  }
  if (!await allow(env, request, "submit")) return json({ message: "ניסיונות שליחה רבים. אפשר לנסות שוב בעוד דקה." }, 429);
  const data = await readForm(request);
  if (!data || data.get("website")) return json({ message: "הטופס לא התקבל." }, 400);
  const phone = text(data.get("phone")).replace(/[ ()-]/g, "");
  const email = text(data.get("email"));
  if ((!phone && !email) || (phone && !/^\+?[0-9]{9,15}$/.test(phone)) ||
      (email && (email.length > 254 || !/^[^\s<>"'@]+@[^\s<>"'@]+\.[^\s<>"'@]+$/u.test(email)))) {
    return json({ message: "יש להזין טלפון או דוא״ל ולוודא שכל הפרטים שהוזנו תקינים." }, 400);
  }
  if (url.pathname === "/api/event-registration") return register(env, data, { phone, email });
  if (url.pathname === "/api/teachers") return applyTeacher(env, data, { phone, email });
  if (url.pathname === "/api/parents") {
    const parent = text(data.get("parent"));
    const selected = new Set(data.getAll("committee"));
    const names = committees.filter(([id]) => selected.has(id)).map(([, name]) => name);
    if (names.length !== selected.size) return json({ message: "יש לבחור ועדה מהרשימה." }, 400);
    const help = text(data.get("help"));
    if (!parent || parent.length > 100 || help.length > 300 || data.get("consent") !== "yes")
      return json({ message: "יש למלא שם ולאשר יצירת קשר." }, 400);
    try {
      await env.DB.prepare("INSERT INTO parent_group (parent, phone, email, help, notice_version) VALUES (?, ?, ?, ?, ?)")
        .bind(parent, phone || null, email || null, [...names, help].filter(Boolean).join("\n"), noticeVersion).run();
      return json({ message: "תודה! הבקשה להצטרפות התקבלה." });
    } catch {
      return json({ message: "הבקשה לא נשמרה. אפשר לנסות שוב." }, 503);
    }
  }
  const limits = { student: 100, grade: 5, city: 80, street: 100, house: 20, apartment: 20, parent: 100 };
  const values = Object.fromEntries(Object.keys(limits).map(name => [name, text(data.get(name))]));
  if (Object.entries(limits).some(([name, max]) => values[name].length > max || (name !== "apartment" && !values[name])) ||
      !/^(?:[אבגדהוזחט]׳|אחר)$/u.test(values.grade) || data.get("consent") !== "yes") {
    return json({ message: "יש למלא את כל שדות החובה ולאשר את ההצהרה." }, 400);
  }
  const school = schoolAnswer(data, await allSchools(env));
  const familiarity = text(data.get("familiarity"));
  if (!school || !familiarities.includes(familiarity)) {
    return json({ message: "יש למלא את המוסד החינוכי הנוכחי ולבחור את ההיכרות עם החינוך הדמוקרטי." }, 400);
  }
  const parentId = text(data.get("parent_id"));
  if (parentId && !/^[0-9]{9}$/u.test(parentId)) {
    return json({ message: "מספר תעודת הזהות של ההורה צריך לכלול 9 ספרות." }, 400);
  }
  const fingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(
    JSON.stringify([values.student, values.city, values.street, values.house, values.apartment, values.grade].map(identity)),
  ));
  const key = Array.from(new Uint8Array(fingerprint), byte => byte.toString(16).padStart(2, "0")).join("");
  try {
    const { results: family } = parentId ? await env.DB.prepare(
      "SELECT fingerprint, student FROM interest WHERE parent_id = ? OR sibling_parent_id = ?").bind(parentId, parentId).all() : { results: [] };
    const known = family.find(row => row.fingerprint === key) || family.find(row => sameChild(row.student, values.student));
    const child = [key, ...Object.values(values), interestNoticeVersion];
    // Record proposals before inserting, atomically. Never disclose matches or change signed records here.
    // `answers` is false until 0016_interest_school.sql has run: the form is then saved without the two answers.
    const statements = answers => {
      const [columns, marks, extra] = answers ? [", current_school, familiarity", ", ?, ?", [school, familiarity]] : ["", "", []];
      const list = [env.DB.prepare(`INSERT INTO interest_updates
        (original_fingerprint, proposed_fingerprint, student, grade, city, street, house, apartment, parent, notice_version, parent_id, phone, email${columns})
        SELECT fingerprint, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${marks} FROM interest WHERE fingerprint = ?`)
        .bind(...child, parentId || null, phone || null, email || null, ...extra, known?.fingerprint || key)];
      // The database picks the ID column, so brothers and sisters sent at the same moment are both kept.
      if (!known) list.push(env.DB.prepare(`INSERT INTO interest
        (fingerprint, student, grade, city, street, house, apartment, parent, notice_version, parent_id, sibling_parent_id, phone, email${columns})
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN taken THEN NULL ELSE id END, CASE WHEN taken THEN id END, ?, ?${marks}
        FROM (SELECT id, EXISTS (SELECT 1 FROM interest WHERE parent_id = id) AS taken FROM (SELECT ? AS id))
        WHERE true ON CONFLICT DO NOTHING`)
        .bind(...child, phone || null, email || null, ...extra, parentId || null));
      return list;
    };
    try {
      await env.DB.batch(statements(true));
    } catch (error) {
      if (!/no (?:such )?column|has no column/i.test(String(error?.message))) throw error;
      console.error("Interest saved without the school answers: 0016_interest_school.sql has not run");
      await env.DB.batch(statements(false));
    }
    if (request.headers.get("Sec-Fetch-Mode") === "navigate") {
      return respond(null, "text/html", 303, { location: "/thanks" });
    }
    return json({ message: "תודה. הבעת העניין התקבלה." });
  } catch {
    console.error("Interest submission could not be saved");
    return json({ message: "לא הצלחנו לשמור את הטופס. אפשר לנסות שוב." }, 503);
  }
}

function eventButtons(recap, recapped, summary, route, whatsapp) {
  const watch = validMaterial(recap.watch);
  const pdf = validMaterial(recap.pdf);
  if (summary) return (watch ? `<a class="button" data-presentation="watch" href="${escapeHtml(recap.watch)}">לצפייה במצגת</a>` : "") +
    (pdf ? `<a class="button pdf-button" data-presentation="pdf" href="${escapeHtml(recap.pdf)}" download>להורדת PDF</a>` : "") +
    '<span class="secondary"><a href="/interest">להבעת עניין בחטיבה</a></span>';
  if (recapped) return `<a class="button" href="?view=summary">לסיכום המפגש${watch || pdf ? " ולמצגת" : ""}</a>`;
  return (route === "/events/2026-12-27" ? '<a class="button" href="/interest">להבעת עניין בחטיבה</a>' : "") +
    '<span class="secondary">' + whatsapp + '</span>';
}

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const route = url.pathname;
    // Forms work only on https, so an address typed without it must not stay on http.
    if (url.protocol === "http:" && siteOrigins(env).includes("https://" + url.host)) {
      return respond(null, "text/plain", 301, { location: "https://" + url.host + route + url.search });
    }
    if (route === "/mcp") return handleMcp(request, url, env);
    if (route === "/oauth/token") return token(request, env);
    if (route === "/oauth/register") return registerApp(request, env);
    if (isAdminRoute(route)) return handleAdmin(request, url, env);
    if (["/api/interest", "/api/parents", "/api/teachers", "/api/event-registration"].includes(route)) {
      const answer = await submit(request, url, env);
      if (answer.status === 200 || answer.status === 303) countCompleted(request, url, context);
      return answer;
    }
    if (route === "/api/streets" && request.method === "GET") return cityStreets(request, url, env, context);

    if (!["GET", "HEAD"].includes(request.method)) return respond("Method not allowed", "text/plain", 405, { allow: "GET, HEAD" });
    const connecting = discovery(route, url.origin);
    if (connecting) return connecting;
    if (route.startsWith("/deck/") && Object.hasOwn(assets, route) && !route.endsWith(".webp")) {
      const body = request.method === "HEAD" ? null : assets[route];
      if (route === "/deck/" || route === "/deck/meeting/") {
        return respond(body, "text/html", 200, {
          "x-frame-options": "SAMEORIGIN",
          "x-robots-tag": "noindex",
          "content-security-policy": "default-src 'self'; style-src-elem 'self' 'sha256-skqujXORqzxt1aE0NNXxujEanPTX6raoqSscTV/Ww/Y=' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; img-src 'self' data:; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
        });
      }
      return respond(body, route.endsWith(".css") ? "text/css" : "text/javascript");
    }
    if (/^\/(?:event|page)-images\//.test(route)) return await serveImage(request, url, env, context) || respond("Not found", "text/plain", 404);
    if (movedImages.test(route)) return respond(null, "text/plain", 301, { location: "/images" + route, "cache-control": "public, max-age=86400" });
    if (route.startsWith("/deck/") && route.endsWith(".webp") && Object.hasOwn(assets, route)) {
      const picture = request.method === "HEAD" ? null : Uint8Array.from(atob(assets[route]), char => char.charCodeAt(0));
      return new Response(picture, { headers: { ...securityHeaders, "content-type": "image/webp", "cache-control": "public, max-age=86400" } });
    }
    const configuredOrigin = env.PUBLIC_SITE_ORIGIN || env.SITE_ORIGIN;
    const origin = configuredOrigin || url.origin;
    const live = Boolean(configuredOrigin && url.origin === configuredOrigin);
    const accepting = acceptsSubmissions(url.origin, env);
    const headers = live ? {} : { "x-robots-tag": "noindex, nofollow" };
    const controller = accepting ? escapeHtml(env.DATA_CONTROLLER) : "";
    if (route === feedPath) return calendarFeed(request, env, origin, headers);
    const listed = ["/", "/calendar", "/sitemap.xml"].includes(route) ? await loadEvents(env) : undefined;
    if (route.length > 1 && route.endsWith("/") && !route.startsWith("//")) {
      const page = route.slice(0, -1);
      if (types[page] === "text/html") return respond(null, "text/plain", 301, { ...headers, location: page + url.search });
    }
    const notFound = async () => respond(request.method === "HEAD" ? null
      : fill(assets["/not-found"], pageLinks(await menuPages(env), route)), "text/html", 404, headers);
    const moved = route.replace(/\/$/, "");
    if (Object.hasOwn(movedPages, moved)) {
      const [page, hash = ""] = movedPages[moved];
      return respond(null, "text/plain", 301, { ...headers, location: page + url.search + hash, "cache-control": "public, max-age=300" });
    }
    const schoolPage = await servePage(request, env, route, { origin, live, headers });
    if (schoolPage) return schoolPage;
    const brochurePage = route.match(brochureRoute)?.[1];
    if (brochurePage) {
      const found = await findEvent(env, brochurePage);
      if (!found?.id) return notFound();
      // After the event its brochure has nothing to announce, so the link leads to the page.
      const target = isOver(found) ? found.url : brochureUrl(found);
      if (target !== route) return respond(null, "text/plain", 302, { ...headers, location: target, "cache-control": "no-store" });
      return serveBrochure(request, env, context, found, origin, headers);
    }
    let page = route;
    let event;
    if (route.startsWith("/events/")) {
      event = await findEvent(env, route);
      // The event may have moved to another day after its link was shared. The calendar shows the new date.
      if (!event && /^\/events\/20\d\d-\d\d-\d\d$/.test(route)) {
        return respond(null, "text/plain", 302, { ...headers, location: "/calendar", "cache-control": "no-store" });
      }
      if (!event) return notFound();
      if (!Object.hasOwn(types, route)) page = "/event-template";
    }
    const now = Date.now();
    const recapped = event && isOver(event, now) && hasRecap(event);
    const view = url.searchParams.get("view");
    const summary = recapped && view !== "event";
    if (event && (event.url !== route || (summary && view !== "summary"))) {
      const query = new URLSearchParams();
      if (summary) query.set("view", "summary");
      else if (view === "event") query.set("view", "event");
      const label = url.searchParams.get("utm_source")?.toLowerCase();
      if (label && isLabel(label)) query.set("utm_source", label);
      return respond(null, "text/plain", 302, {
        ...headers, location: event.url + (query.size ? "?" + query : ""), "cache-control": "no-store",
      });
    }
    const recap = event && recapOf(event);
    const audience = event && audienceOf(event);
    if (summary) {
      page = "/event-template";
      event = { ...event, title: recap.title || "סיכום המפגש · " + event.title, note: recap.intro || "",
        questions: recap.questions?.length ? recap.questions : event.questions, url: event.url + "?view=summary" };
    }
    // The fixed page public/families.html has an introduction of its own.
    const { intro, rest } = page === "/event-template" ? splitIntro(event?.note) : {};
    const registration = event && !summary ? registrationForm(event, accepting) : "";
    const isPage = page === "/event-template" || types[route] === "text/html";
    const content = isPage ? renderCommunity(escapeHtml, { ...community, whatsapp: event?.whatsapp || community.whatsapp, events: event ? [event] : listed ?? community.events, recaps: listed && recapsOf(listed, now) }, now, event && { ...event, rest }, origin) : {};
    const pages = isPage || route === "/sitemap.xml" ? await menuPages(env) : [];
    const team = route === "/faculty" ? await teamPage(env, pages) : undefined;
    const replacements = {
      ...pageLinks(pages, route),
      ...team,
      ...(route === "/community" ? await communityPage(env, pages) : {}),
      ...(route === "/pedagogy" ? await educationPart(env, pages) : {}),
      ...content,
      ...(event ? {
        EVENT_TABS: `<nav class="event-tabs" aria-label="תצוגת המפגש">
          <a href="?view=event"${summary ? "" : ' aria-current="page"'}>פרטי המפגש</a>
          ${recapped ? `<a href="?view=summary"${summary ? ' aria-current="page"' : ""}>סיכום המפגש</a>` : '<span aria-disabled="true">סיכום המפגש</span>'}
        </nav>`,
        EVENT_BROCHURE: event.id && !isOver(event, now) ? brochureLink(event) : "",
        EVENT_HEADING: content.EVENT_TITLE,
        EVENT_AUDIENCE: audience,
        EVENT_LEVEL: audiences[audience].level,
        EVENT_INTRO: summary ? recap.intro ? '<p class="recap-text">' + withLinks(recap.intro, escapeHtml) + '</p>' : "" :
          intro ? '<p class="lead">' + withLinks(intro, escapeHtml) + '</p>' : "",
        EVENT_SHORT_DATE: `<time datetime="${escapeHtml(event.start)}">${escapeHtml(shortDate(event))}</time>`,
        EVENT_BUTTONS: eventButtons(recap, recapped, summary, route, content.WHATSAPP),
        EVENT_SLIDES: isOver(event, now) ? "" : '<p><a href="/slides">לצפייה במצגת החטיבה</a></p>',
        ...(summary ? { EVENT_NOTE: "" } : {}),
        REGISTRATION: registration,
        EVENT_JOIN: registration.includes('id="event-form"') ? '<a class="button" href="#event-form">להרשמה למפגש</a>' : "" } : {}),
      CALENDAR: route === "/calendar" ? calendarPage({ events: listed, url, origin, now, content }) : "",
      COMMITTEES: route === "/community" ? committees.map(([id, name, description]) =>
        '<label><input type="checkbox" name="committee" value="' + escapeHtml(id) +
        '"><span><strong>' + escapeHtml(name) + '</strong>' + escapeHtml(description) + '</span></label>').join("") : "",
      SCHOOL_FIELD: route === "/interest" ? schoolField(await allSchools(env)) : "",
      TEACHER_FORM: route === "/teachers" ? teacherForm(accepting) : team ? teacherForm(accepting, team.shown) : "",
      ORIGIN: escapeHtml(origin),
      ROBOTS: live ? "index, follow" : "noindex, nofollow",
      PREVIEW_HIDDEN: accepting ? "hidden" : "",
      PRIVACY_HIDDEN: accepting ? "open" : "hidden",
      SUBMIT_DISABLED: accepting ? "" : "disabled",
      CONTROLLER: controller.replace(
        "אסף משיח",
        '<a class="collector-link" href="https://wa.me/972549319574" aria-label="אסף משיח בוואטסאפ">אסף משיח</a>',
      ),
      CONTACT_HIDDEN: accepting ? "" : "hidden",
      CONTACT: accepting ? escapeHtml(env.SCHOOL_CONTACT) : "",
    };
    if (route === "/robots.txt") {
      const robots = "User-agent: *\nDisallow: /api/\nDisallow: /admin\n" + (live ? "Sitemap: " + origin + "/sitemap.xml\n" : "");
      return respond(request.method === "HEAD" ? null : robots, "text/plain", 200, headers);
    }
    if (route === "/sitemap.xml" && live) {
      const sitemap = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' + escapeHtml(origin) + '/</loc></url><url><loc>' + escapeHtml(origin) + '/pedagogy</loc></url>' +
        ["/slides", "/community", "/calendar", "/faculty", "/teachers", ...listed.map(e => escapeHtml(e.url)), ...pages.map(e => pagePath(e.slug)).filter(path => !["/community", "/pedagogy"].includes(path))].map(path => "<url><loc>" + escapeHtml(origin) + path + "</loc></url>").join("") + "</urlset>";
      return respond(request.method === "HEAD" ? null : sitemap, "application/xml", 200);
    }
    if (!event && !Object.hasOwn(types, route)) return notFound();
    // A recap has no form, so reading it is not counted.
    if ((event && !summary) || ["/interest", "/community", "/teachers"].includes(route)) countOpened(request, url, context);
    const source = fill(withBackground(assets[page], event), replacements);
    const tag = googleTag(route, env, versions["/google-tag.js"]);
    if (tag) Object.assign(headers, tag.headers);
    if (versions[route]) {
      headers["cache-control"] = url.searchParams.get("v") === versions[route] ? "public, max-age=31536000, immutable" : "public, max-age=300";
    } else if (isPage && !["/interest", "/thanks"].includes(route)) {
      // Pages without a visitor's own details may come back instantly with the Back button.
      headers["cache-control"] = "no-cache";
    }
    return respond(request.method === "HEAD" ? null : tag ? source.replace("</head>", tag.script + "\n</head>") : source, isPage ? "text/html" : types[route], 200, headers);
  },
};
