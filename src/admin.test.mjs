// Events, registration and the admin pages, against an in-memory database and a stand-in auth service.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "./worker.mjs";
import { community, renderCommunity } from "./community.mjs";
import { escapeHtml } from "./http.mjs";
import { israelStart } from "./events.mjs";
import { inviteLink } from "./groups.mjs";
import { isMapUrl } from "./locations.mjs";
import { timeline } from "./reports.mjs";

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8"));
const statement = sql => ({
  bind: (...args) => ({
    run: () => {
      const { changes, lastInsertRowid } = db.prepare(sql).run(...args);
      return { meta: { changes, last_row_id: lastInsertRowid } };
    },
    all: () => ({ results: db.prepare(sql).all(...args) }),
    first: () => db.prepare(sql).get(...args) ?? null,
  }),
});
const origin = "https://example.org";
const auth = "https://auth.example.org";
const env = {
  SITE_ORIGIN: origin, ACCEPT_SUBMISSIONS: "true", DATA_CONTROLLER: "Test", SCHOOL_CONTACT: "a@example.org",
  PUBLIC_RATE: { limit: () => ({ success: true }) },
  AUTH_URL: auth, AUTH_PROJECT_ID: "school", ADMIN_USERS: "admin-1, admin-2",
  DB: { prepare: statement, batch: statements => statements.map(s => s.run()) },
};
const files = new Map();
env.IMAGES = {
  put: async (key, bytes) => { files.set(key, Buffer.from(bytes)); },
  get: async key => files.has(key) ? { body: files.get(key), size: files.get(key).length } : null,
  delete: async keys => { for (const key of keys) files.delete(key); },
};
const count = table => db.prepare(`SELECT count(*) n FROM ${table}`).get().n;

let outage = false;
const users = { good: { id: "admin-1", email: "admin@example.org" }, stranger: { id: "someone", email: "s@example.org" } };
globalThis.fetch = async (address, init = {}) => {
  assert.ok(String(address).startsWith(auth + "/api/auth/school/"), "unexpected request to " + address);
  if (outage) return new Response("down", { status: 502 });
  const path = String(address).slice((auth + "/api/auth/school").length);
  const answer = data => data ? Response.json({ success: true, data }) : Response.json({ success: false }, { status: 401 });
  if (path === "/me") return answer(users[init.headers.authorization.slice(7)]);
  if (path === "/refresh") return answer(JSON.parse(init.body).refreshToken === "refresh-1" && { accessToken: "good", refreshToken: "refresh-2" });
  return answer(path === "/logout" && {});
};
const signedIn = token => ({ Cookie: "__Host-admin_access=" + token });
const get = (path, headers = signedIn("good"), environment = env) => worker.fetch(new Request(origin + path, { headers }), environment, {});
const post = (path, body, headers = signedIn("good"), environment = env) => worker.fetch(new Request(origin + path, {
  method: "POST", headers: { Origin: origin, ...headers }, body: new URLSearchParams(body),
}), environment, {});

// Israel's offset follows the date.
assert.equal(israelStart("2030-01-12", "18:00"), "2030-01-12T18:00:00+02:00");
assert.equal(israelStart("2030-07-12", "18:00"), "2030-07-12T18:00:00+03:00");
assert.equal(israelStart("2030-01-12", null), "2030-01-12");

// Nobody gets in without an approved account, and nothing is read or written on the way.
const meeting = { title: "מפגש <b>", event_date: "2099-01-12", event_time: "18:00", location: "Here", details: "One\nTwo", published: "1", registration_open: "1", capacity: "3" };
const guarded = ["/admin", "/admin/events/new", "/admin/events/1", "/admin/reports", "/admin/reports/events/1", "/admin/reports/events/1.csv",
  "/admin/interest", "/admin/interest.csv", "/admin/updates", "/admin/updates.csv", "/admin/parents", "/admin/parents.csv", "/admin/teachers", "/admin/teachers.csv"];
for (const path of guarded) {
  assert.equal((await get(path, {})).status, 401, path);
  assert.equal((await get(path, signedIn("forged"))).status, 401, path);
  assert.equal((await get(path, signedIn("stranger"))).status, 403, path);
  assert.equal((await get(path, signedIn("good"), { ...env, ADMIN_USERS: undefined })).status, 403, path);
  assert.equal((await get(path, signedIn("good"), { ...env, AUTH_URL: undefined })).status, 503, path);
}
for (const headers of [{}, signedIn("stranger"), { ...signedIn("good"), Origin: "https://evil.example" }, { ...signedIn("good"), Origin: "null" }]) {
  assert.ok((await post("/admin/events", meeting, headers)).status >= 401);
  assert.ok((await post("/admin/events/1/delete", { confirm: "yes" }, headers)).status >= 401);
}
outage = true;
const down = await get("/admin");
assert.equal(down.status, 503);
assert.equal(down.headers.get("set-cookie"), null, "an outage must not sign anybody out");
outage = false;
assert.equal(count("events"), 1);
assert.equal(count("admin_audit"), 0);

// The session is exchanged at the service and kept in cookies that scripts cannot read.
const session = (refreshToken, from = origin) => worker.fetch(new Request(origin + "/admin/session", {
  method: "POST", headers: { Origin: from, "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken }),
}), env, {});
assert.equal((await session("made-up")).status, 401);
assert.equal((await session("refresh-1", "https://evil.example")).status, 403);
const started = await session("refresh-1");
assert.equal(started.status, 200);
assert.equal(started.headers.getSetCookie().length, 2);
for (const line of started.headers.getSetCookie()) assert.match(line, /^__Host-.*; Path=\/; .*HttpOnly; Secure; SameSite=Lax$/);
const renewed = await get("/admin", { Cookie: "__Host-admin_access=old; __Host-admin_refresh=refresh-1" });
assert.equal(renewed.status, 200);
assert.match(renewed.headers.getSetCookie().join(), /refresh-2/);
assert.match((await post("/admin/sign-out", {})).headers.getSetCookie().join(), /admin_refresh=; Path=\/; Max-Age=0/);

// Admin pages: strict headers, and only the sign-in service is added to the policy.
const dashboard = await get("/admin");
assert.match(await dashboard.clone().text(), /href="\/downloads\/democratic-school-template\.potx" download/);
assert.equal(dashboard.headers.get("cache-control"), "no-store");
assert.match(dashboard.headers.get("x-robots-tag"), /noindex/);
assert.match(await dashboard.clone().text(), /href="\/admin" aria-current="page"/);
assert.doesNotMatch(await (await get("/admin", {})).text(), /class="menu"/, "only an approved admin sees the menu");
assert.doesNotMatch(await (await get("/admin", {})).text(), /data-mode="register"/, "the admin offers no sign-up");
assert.equal((await get("/admin.css", {})).headers.get("content-type").split(";")[0], "text/css");
assert.match(dashboard.headers.get("content-security-policy"), /connect-src 'self' https:\/\/auth\.example\.org;/);
assert.doesNotMatch(dashboard.headers.get("content-security-policy"), /unsafe-inline|unsafe-eval|posthog/);
for (const path of ["/confirm-email", "/reset-password"]) assert.equal((await get(path, {})).status, 200);

// Create an event. It shows up on the site, escaped, with its own page.
for (const wrong of [{ title: "" }, { event_date: "2099-02-30" }, { event_time: "25:00" }, { capacity: "0" }, { capacity: "x" },
  { map_url: "javascript:alert(1)" }, { map_url: "https://evil.example/maps/" }, { map_url: "http://maps.app.goo.gl/x" }]) {
  assert.equal((await post("/admin/events", { ...meeting, ...wrong })).status, 400, JSON.stringify(wrong));
}
const created = await post("/admin/events", meeting);
assert.equal(created.status, 303);
assert.equal(created.headers.get("location"), "/admin/events/2?saved=1");
assert.equal((await get("/admin/events/2")).status, 200);
const calendar = await (await get("/calendar", {})).text();
assert.match(calendar, /מפגש &lt;b&gt;/);
assert.match(calendar, /href="\/events\/2099-01-12"/);
const eventHtml = await (await get("/events/2099-01-12", {})).text();
assert.match(eventHtml, /id="event-form"/);
assert.doesNotMatch(eventHtml, /{{[A-Z_]+}}|<b>/);
assert.equal((await get("/events/1", {})).headers.get("location"), "/events/2026-12-27?view=summary");
assert.equal((await get("/events/99", {})).status, 404);

// Places: the navigation button uses the link, then the Google location, then the place itself.
const mapOf = async route => (await (await get(route, {})).text()).match(/href="([^"]*)">ניווט/)[1];
// The migration holds the earlier house number, and an applied migration is never edited.
db.prepare("UPDATE events SET location = ? WHERE id = 1").run(community.events[0].location);
assert.equal(await mapOf("/events/2026-12-27?view=summary"), "https://www.google.com/maps/search/?api=1&amp;query=Jabotinski%20St%2025%2C%20Herzliya%2C%204680001%2C%20Israel");
assert.ok((await mapOf("/events/2099-01-12")).endsWith("query=" + encodeURIComponent(meeting.location)));
await post("/admin/events/2", { ...meeting, google_address: "Town Hall" });
assert.match(await mapOf("/events/2099-01-12"), /query=Town%20Hall$/);
await post("/admin/events/2", { ...meeting, google_address: "Town Hall", map_url: "https://maps.app.goo.gl/abc" });
assert.equal(await mapOf("/events/2099-01-12"), "https://maps.app.goo.gl/abc");
assert.equal(isMapUrl("https://www.google.com/maps/place/X/@32.1,34.8,17z"), true);
for (const bad of ["https://www.google.com/url?q=https://evil.example", "https://maps.app.goo.gl@evil.example/x", "https://google.com.evil.example/maps/", "x"]) assert.equal(isMapUrl(bad), false, bad);

// Zoom: the link takes the place of the address and the map. A whole invitation can be pasted, and only Zoom is accepted.
const zoomUrl = "https://us02web.zoom.us/j/123?pwd=a.1&x=2";
for (const zoom_url of ["https://evil.example/j/1", "http://zoom.us/j/1", "https://zoom.us.evil.example/j/1", "https://evilzoom.us/j/1", "https://zoom.us@evil.example/j/1", "https://zoom.us/", "javascript:alert(1)"]) {
  assert.equal((await post("/admin/events/2", { ...meeting, zoom_url })).status, 400, zoom_url);
}
assert.equal((await post("/admin/events/2", { ...meeting, location: "", zoom_url: "Join Zoom Meeting " + zoomUrl + " Passcode: 1" })).status, 303);
const zoomPage = await (await get("/events/2099-01-12", {})).text();
assert.ok(zoomPage.includes('href="' + zoomUrl.replaceAll("&", "&amp;") + '">כניסה לזום'));
assert.match(zoomPage, /VirtualLocation/);
assert.doesNotMatch(zoomPage, /ניווט במפות|google\.com\/maps|{{[A-Z_]+}}/);
await post("/admin/events/2", { ...meeting, zoom_url: zoomUrl });
assert.ok(!(await (await get("/events/2099-01-12", {})).text()).includes(meeting.location), "a saved address stays hidden");
assert.ok((await (await get("/calendar.ics", {})).text()).replaceAll("\r\n ", "").includes("LOCATION:" + zoomUrl));
await post("/admin/events/2", meeting);
assert.ok((await (await get("/events/2099-01-12", {})).text()).includes("ניווט במפות"));
const place = { name: 'Hall "<b>', google_address: "Hall St 1", map_url: "https://maps.app.goo.gl/hall" };
assert.equal((await get("/admin/locations", {})).status, 401);
assert.equal((await post("/admin/locations", place, {})).status, 401);
assert.equal((await post("/admin/locations", { ...place, name: "" })).status, 400);
assert.equal((await post("/admin/locations", { ...place, map_url: "https://evil.example" })).status, 400);
assert.equal((await post("/admin/locations", place)).headers.get("location"), "/admin/locations/2?saved=1");
assert.match(await (await get("/admin/locations")).text(), /Hall &quot;&lt;b&gt;/);
assert.match(await (await get("/admin/events/new")).text(), /data-map_url="https:\/\/maps\.app\.goo\.gl\/hall"/);
assert.equal((await post("/admin/locations/2", { ...place, name: "Hall" })).status, 303);
assert.match(await (await get("/admin/locations/2")).text(), /<h1>Hall<\/h1>/);
assert.equal((await post("/admin/locations/2/delete", {})).status, 400);
assert.equal((await post("/admin/locations/2/delete", { confirm: "yes" })).status, 303);
assert.equal((await get("/admin/locations/2")).status, 404);
assert.equal(count("locations"), 1);

// WhatsApp groups: an event leads to the main group, a saved one or a new one, and only to WhatsApp.
const invite = "https://chat.whatsapp.com/";
const inviteOf = async route => (await (await get(route, {})).text()).match(/href="(https:\/\/chat\.whatsapp\.com[^"]*)"/)?.[1];
const shared = "להצטרפות לקבוצה שלי ב-WhatsApp, צריך לפתוח את הקישור הזה: " + invite + "AbcDef123456?mode=gi_t";
assert.equal(inviteLink(shared), invite + "AbcDef123456");
for (const bad of ["https://evil.example", "http://chat.whatsapp.com/AbcDef123456", "https://chat.whatsapp.com.evil.example/AbcDef123456",
  "https://evil.example/?https://chat.whatsapp.com/AbcDef123456", "https://chat.whatsapp.com@evil.example/AbcDef123456", "javascript:alert(1)", invite, ""]) {
  assert.equal(inviteLink(bad), undefined, bad);
  assert.equal((await post("/admin/groups", { name: "G", url: bad })).status, 400, bad);
}
assert.equal((await get("/admin/groups", {})).status, 401);
assert.equal((await post("/admin/groups", { name: "G", url: shared }, {})).status, 401);
assert.equal((await post("/admin/groups", { name: "", url: shared })).status, 400);
assert.equal(await inviteOf("/events/2099-01-12"), community.whatsapp);
assert.equal((await post("/admin/groups", { name: "G <b>", url: shared })).headers.get("location"), "/admin/groups/2?saved=1");
assert.match(await (await get("/admin/groups")).text(), /G &lt;b&gt;/);
assert.equal((await post("/admin/events/2", { ...meeting, whatsapp_group_id: "2" })).status, 303);
assert.match(await (await get("/admin/events/2")).text(), /<option value="2" selected>G &lt;b&gt;/);
assert.equal(await inviteOf("/events/2099-01-12"), invite + "AbcDef123456");
assert.equal(await inviteOf("/calendar"), community.whatsapp, "the rest of the site stays with the main group");
assert.equal((await post("/admin/groups/2", { name: "G", url: invite + "Changed12345" })).status, 303);
assert.equal(await inviteOf("/events/2099-01-12"), invite + "Changed12345", "a changed link reaches the event");
assert.equal((await post("/admin/groups/2/delete", {})).status, 400);
assert.equal((await post("/admin/groups/2/delete", { confirm: "yes" })).status, 409, "a group in use stays");
for (const whatsapp_group_id of ["99", "x", "0"]) assert.equal((await post("/admin/events/2", { ...meeting, whatsapp_group_id })).status, 400);
const refused = await post("/admin/events/2", { ...meeting, whatsapp_group_id: "new", group_name: "Typed", group_url: "x" });
assert.equal(refused.status, 400);
assert.match(await refused.text(), /<option value="new" selected>.*value="Typed"/s, "a refused form keeps what was typed");
assert.equal((await post("/admin/events/2", { ...meeting, whatsapp_group_id: "new", group_name: "New", group_url: invite + "Brandnew1234" })).status, 303);
assert.equal(await inviteOf("/events/2099-01-12"), invite + "Brandnew1234");
assert.equal((await post("/admin/groups/2/delete", { confirm: "yes" })).status, 303);
assert.equal((await get("/admin/groups/2")).status, 404);
assert.equal((await post("/admin/events/2", meeting)).status, 303);
assert.equal(await inviteOf("/events/2099-01-12"), community.whatsapp);

// Schools of the interest form: added, renamed and removed in the admin, and offered on the form at once.
assert.match(await (await get("/admin/schools")).text(), /נעמי שמר/);
assert.equal((await post("/admin/schools", { name: "" })).status, 400);
const added = (await post("/admin/schools", { name: "בית ספר <b>חדש</b>" })).headers.get("location");
assert.match(added, /^\/admin\/schools\/[0-9]+\?saved=1$/);
const schoolPath = added.split("?")[0];
assert.match(await (await worker.fetch(new Request(origin + "/interest"), env)).text(), /<option>בית ספר &lt;b&gt;חדש&lt;\/b&gt;<\/option>/);
assert.equal((await post(schoolPath, { name: "בית ספר חדש" })).status, 303);
assert.equal((await post(schoolPath + "/delete", {})).status, 400);
assert.equal((await post(schoolPath + "/delete", { confirm: "yes" })).status, 303);
assert.equal((await get(schoolPath)).status, 404);

// Registration: the shared checks, seat limits, and one registration per contact.
const family = { event: "2", parent: "=Family", phone: "050-0000001", guests: "2", consent: "yes", note: "hi" };
const register = (body, headers = {}, environment = env) => post("/api/event-registration", { ...family, ...body }, headers, environment);
const eventForm = await (await get("/events/2099-01-12", {})).text();
assert.match(eventForm, /שהנהגת ההורים תשמור/);
assert.match(eventForm, /href="mailto:support@buildingis\.art"/);
assert.doesNotMatch(eventForm, /a@example\.org/, "the event form does not use the contact of the other forms");
assert.equal((await register({}, { Origin: "https://evil.example" })).status, 403);
assert.equal((await register({ website: "bot" })).status, 400);
assert.equal((await register({}, {}, { ...env, ACCEPT_SUBMISSIONS: undefined })).status, 503);
for (const wrong of [{ consent: "" }, { guests: "0" }, { guests: "11" }, { phone: "" }, { parent: "" }, { event: "x" }]) {
  assert.equal((await register(wrong)).status, 400, JSON.stringify(wrong));
}
assert.equal((await register({ event: "1" })).status, 409, "registration is closed for the first event");
assert.equal(count("event_registrations"), 0);
const first = await register({});
assert.equal(first.status, 200);
const again = await register({ phone: "+972500000001", guests: "1" });
assert.deepEqual(await again.json(), await first.json(), "a repeated contact gets the same answer");
assert.equal(count("event_registrations"), 1);
assert.equal((await register({ phone: "0500000002", guests: "2" })).status, 409, "two people do not fit in one seat");
assert.equal((await register({ phone: "0500000002", guests: "1" })).status, 200);
assert.match(await (await get("/events/2099-01-12", {})).text(), /כל המקומות למפגש נתפסו/);
assert.equal((await register({ phone: "0500000003", guests: "1" })).status, 409);

// Registrations are visible to admins only. The export neutralises formulas and is logged.
assert.match(await (await get("/admin/events/2")).text(), /0500000001/);
const csv = await get("/admin/reports/events/2.csv");
assert.match(csv.headers.get("content-type"), /^text\/csv/);
assert.equal(csv.headers.get("cache-control"), "no-store");
assert.match(await csv.text(), /"'=Family"/);
assert.doesNotMatch(await (await get("/events/2099-01-12", {})).text(), /0500000001|Family/);
assert.equal(db.prepare("SELECT target_id FROM admin_audit WHERE action = 'registrations.export'").get().target_id, 2);

// Every form has a report: an event joins once its registration opens, and keeps to its own registrations.
const overview = await (await get("/admin/reports")).text();
for (const path of ["/admin/interest", "/admin/updates", "/admin/parents", "/admin/teachers", "/admin/reports/events/2"]) assert.ok(overview.includes(`href="${path}"`), path);
assert.doesNotMatch(overview, /reports\/events\/1"/, "registration for the first event never opened");
assert.doesNotMatch(overview, /<b>|0500000001/);
const eventReport = await (await get("/admin/reports/events/2")).text();
assert.match(eventReport, /<strong>3 מתוך 3<\/strong> משתתפים.*<strong>2<\/strong> הרשמות.*0500000001/s);
assert.match(eventReport, /href="\/admin\/reports\/events\/2" aria-current="page"/);
assert.doesNotMatch(eventReport, /<b>| style=/);
assert.doesNotMatch(await (await get("/admin/reports/events/1")).text(), /0500000001|<strong>\d+<\/strong>/);
for (const path of ["/admin/reports/events/99", "/admin/reports/events/99.csv", "/admin/reports/events/x"]) assert.equal((await get(path)).status, 404, path);

// Deleting needs a confirmation, and an event with registrations stays.
assert.equal((await post("/admin/events/2/registrations/1/delete", {})).status, 400);
assert.equal((await post("/admin/events/2/delete", { confirm: "yes" })).status, 409);
assert.equal((await post("/admin/events/1/registrations/1/delete", { confirm: "yes" })).status, 303);
assert.equal(count("event_registrations"), 2, "a registration is only deleted through its own event");
for (const id of [1, 2]) await post(`/admin/events/2/registrations/${id}/delete`, { confirm: "yes" });
assert.equal(count("event_registrations"), 0);

// Questions and answers: optional, in pairs, escaped, and also there for search engines.
const withQuestions = pairs => {
  const body = new URLSearchParams(meeting);
  for (const [question, answer] of pairs) {
    body.append("question", question);
    body.append("answer", answer);
  }
  return post("/admin/events/2", body);
};
const sharePage = async () => (await get("/events/2099-01-12", {})).text();
assert.doesNotMatch(await sharePage(), /שאלות ותשובות|FAQPage/, "no questions, no section");
for (const wrong of [[["Q", ""]], [["", "A"]], [["Q".repeat(201), "A"]], Array(21).fill(["Q", "A"])]) assert.equal((await withQuestions(wrong)).status, 400);
assert.match(await (await withQuestions([["Kept?", ""]])).text(), /value="Kept\?"/, "a refused form keeps what was typed");
assert.equal((await withQuestions([["Where <i>?", "One\r\nTwo </script>"], ["", ""]])).status, 303);
const answered = await sharePage();
assert.match(answered, /<summary>Where &lt;i&gt;\?<\/summary><div class="event-text"><p>One<br>Two &lt;\/script&gt;<\/p><\/div>/);
assert.equal(JSON.parse(answered.match(/ld\+json">([^<]*FAQPage[^<]*)</)[1]).mainEntity.length, 1);
assert.equal((await withQuestions(Array(20).fill(["ש".repeat(200), "ת".repeat(2000)]))).status, 303, "the longest form fits");
assert.equal((await withQuestions([])).status, 303);
assert.doesNotMatch(await sharePage(), /שאלות ותשובות/);

// The title and the description for search and sharing come from the event.
assert.match(answered, /<title>מפגש &lt;b&gt; \| /);
assert.match(answered, /og:title" content="מפגש &lt;b&gt; \| 12\.1\.2099"/);
assert.match(answered, /name="description" content="[^"]*2099[^"]*18:00, Here\. One · Two"/);
assert.match(answered, /og:image" content="https:\/\/example\.org\/images\/og-event\.jpg"/);

// Images: only a JPEG or a PNG by its bytes, only from an admin, and kept at an address that changes with the content.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 2, 0x76, 4, 0xb0, 1, 1, 0x11, 0, 0xff, 0xd9]);
const upload = (kind, body, headers = signedIn("good"), id = 2) => worker.fetch(new Request(`${origin}/admin/events/${id}/images/${kind}`, {
  method: "POST", headers: { Origin: origin, "Content-Type": "image/png", ...headers }, body,
}), env, {});
assert.equal((await upload("logo", png, {})).status, 401);
assert.equal((await upload("logo", png, signedIn("stranger"))).status, 403);
assert.equal((await upload("logo", png, { ...signedIn("good"), Origin: "https://evil.example" })).status, 403);
assert.equal((await upload("logo", png, signedIn("good"), 99)).status, 404);
assert.equal((await upload("cover", png)).status, 403);
for (const bad of ["<svg xmlns='http://www.w3.org/2000/svg'/>", Buffer.alloc(0), Buffer.from([0xff, 0xd8, 0xff]), png.subarray(0, 20), Buffer.concat([png, Buffer.alloc(600_000)])]) {
  assert.equal((await upload("logo", bad)).status, 400);
}
assert.equal(count("event_images"), 0);
assert.equal(files.size, 0);
const share = html => html.match(/og:image" content="https:\/\/example\.org([^"]*)"/)[1];
assert.equal((await upload("logo", png)).status, 200);
const logoOnly = await sharePage();
assert.match(share(logoOnly), /^\/event-images\/2-logo-[0-9a-f]{16}\.png$/);
assert.match(logoOnly, /twitter:card" content="summary"/);
assert.match(logoOnly, /class="scene"/, "the illustration stays until there is a background");
assert.equal((await upload("background", jpeg)).status, 200);
const pictured = await sharePage();
assert.match(share(pictured), /^\/event-images\/2-background-[0-9a-f]{16}\.jpg$/);
assert.match(pictured, /og:image:width" content="1200">\n<meta property="og:image:height" content="630"/);
assert.match(pictured, /<img class="event-background"/);
assert.match(pictured, /class="event-logo" src="\/event-images\/2-logo-/);
assert.doesNotMatch(pictured, /class="scene"|{{[A-Z_]+}}/);
const served = await get(share(pictured), {});
assert.equal(served.headers.get("content-type"), "image/jpeg");
assert.match(served.headers.get("cache-control"), /immutable/);
assert.deepEqual(Buffer.from(await served.arrayBuffer()), jpeg);
assert.equal((await get(share(pictured).replace(/-[0-9a-f]{16}/, "-0000000000000000"), {})).status, 404);
assert.equal((await get("/event-images/x", {})).status, 404);
assert.equal((await upload("background", png)).status, 200);
assert.equal(count("event_images"), 2, "a new image replaces the old one");
assert.equal(files.size, 2, "and its file is removed");
assert.equal((await upload("background", png)).status, 200);
assert.equal(files.size, 2, "the same image again keeps its file");
assert.equal((await get(share(pictured), {})).status, 404);
assert.equal((await post("/admin/events/2/images/background/delete", {})).status, 400);
assert.equal((await post("/admin/events/2/images/background/delete", { confirm: "yes" })).status, 303);
assert.match(share(await sharePage()), /2-logo-/);
assert.equal(files.size, 1);
assert.equal((await upload("logo", png, signedIn("good"), 1)).status, 200);
assert.match(share(await (await get("/events/2026-12-27?view=summary", {})).text()), /1-logo-/, "the fixed page follows its event too");

// Unpublishing hides the event and closes its registration.
assert.equal((await post("/admin/events/2", { ...meeting, published: "" })).status, 303);
assert.equal((await get("/events/2", {})).status, 404);
assert.equal((await get("/events/2099-01-12", {})).headers.get("location"), "/calendar");
assert.equal((await register({})).status, 409);
assert.equal((await post("/admin/events/2/delete", { confirm: "yes" })).status, 303);
assert.equal(count("events"), 1);
assert.equal(db.prepare("SELECT group_concat(event_id) ids FROM event_images").get().ids, "1", "images go with their event");
assert.deepEqual([...files.keys()].map(key => key.slice(0, 14)), ["events/1-logo-"]);
const log = db.prepare("SELECT DISTINCT action, admin_id FROM admin_audit ORDER BY action").all();
assert.deepEqual(log.map(row => row.action), ["event.background.delete", "event.background.update", "event.create", "event.delete", "event.logo.update", "event.update", "group.create", "group.delete", "group.update", "location.create", "location.delete", "location.update", "registration.delete", "registrations.export", "school.create", "school.delete", "school.update"]);
assert.ok(log.every(row => row.admin_id === "admin-1"));
assert.equal(db.prepare("SELECT target_id FROM admin_audit WHERE action = 'event.create'").get().target_id, 2);

// Reports on the forms: read-only, filtered, escaped, and national IDs masked in pages and downloads.
const child = { student: "<i>A", grade: "ז׳", school: "אלון", familiarity: "לא מכיר/ה", city: "הרצליה", street: "S", house: "1", parent: "=P", parent_id: "123456789", email: "p@example.org", consent: "yes" };
await post("/api/interest", child, {});
await post("/api/interest", { ...child, street: "B", house: "2" }, {}); // the same parent ID and child: a proposed correction
await post("/api/interest", { ...child, student: "Sister", grade: "ט׳" }, {});
for (let i = 0; i < 101; i++) await post("/api/interest", { ...child, student: "Kid " + i, grade: "ח׳", city: "רעננה", parent_id: "" }, {});
await post("/api/parents", { parent: "Helper", phone: "0500000009", help: "x", consent: "yes" }, {});
const interest = await (await get("/admin/interest")).text();
assert.match(interest, /<th>מוסד חינוכי נוכחי<\/th>.*<th>שכונה<\/th>/s);
assert.match(interest, /לפי שכונה בהרצליה/);
assert.match(interest, /<td>אלון<\/td><td>לא מכיר\/ה<\/td>/);
assert.match(interest, /<strong>103<\/strong> הבעות עניין/);
assert.match(interest, /עמוד 1 מתוך 2/);
assert.match(await (await get("/admin/interest?page=2")).text(), /&lt;i&gt;A/);
const filtered = await (await get("/admin/interest?" + new URLSearchParams({ grade: "ז׳", city: "הרצליה" }))).text();
assert.match(filtered, /&lt;i&gt;A/);
assert.match(filtered, /•••••6789/);
assert.doesNotMatch(filtered, /<i>|Kid 1|123456789/);
assert.match(await (await get("/admin/interest?city=" + encodeURIComponent("' OR 1=1 --"))).text(), /אין רשומות להצגה/);
const interestCsv = await (await get("/admin/interest.csv?" + new URLSearchParams({ grade: "ז׳" }))).text();
assert.equal(interestCsv.trim().split("\r\n").length, 2);
assert.match(interestCsv, /"'=P"/);
assert.doesNotMatch(interestCsv, /123456789/);
assert.equal((await (await get("/admin/interest.csv")).text()).trim().split("\r\n").length, 104);
assert.match(await (await get("/admin/updates")).text(), /<td>B 2<\/td>/);
const totals = await (await get("/admin/reports")).text();
for (const [path, n] of [["interest", 103], ["updates", 1], ["parents", 1]]) assert.match(totals, new RegExp(`href="/admin/${path}">[^<]+</a></td><td>${n}</td>`));
assert.match(await (await get("/admin/interest?" + new URLSearchParams({ grade: "ט׳" }))).text(), /Sister.*•••••6789/s);
assert.match(await (await get("/admin/parents")).text(), /Helper/);
// Teachers who want to join: their report, with the part of the school they chose.
for (const [name, school] of [["<i>Dana", "middle"], ["=Noa", "middle"], ["Gil", "elementary"]])
  await post("/api/teachers", { name, school, subjects: "Math", about: "One\nTwo", phone: "0500000008", consent: "yes" }, {});
const teachers = await (await get("/admin/teachers")).text();
assert.match(teachers, /<strong>3<\/strong> מורים/);
assert.match(teachers, /<th scope="row">חטיבה[^<]*<\/th>[^]*?<td>2 <small>\(67%\)/);
assert.match(teachers, /&lt;i&gt;Dana/);
assert.doesNotMatch(teachers, /<i>/);
assert.match(await (await get("/admin/teachers.csv")).text(), /"'=Noa"/);
assert.equal(db.prepare("SELECT count(*) n FROM admin_audit WHERE action = 'teachers.export'").get().n, 1);
assert.match(await (await get("/admin/reports")).text(), /href="\/admin\/teachers">[^<]+<\/a><\/td><td>3<\/td>/);
// Until the migration has run there is no such report, and the others work.
db.exec("ALTER TABLE teacher_applications RENAME TO later");
assert.equal((await get("/admin/teachers")).status, 404);
assert.equal((await get("/admin/teachers.csv")).status, 404);
const without = await get("/admin/reports");
assert.equal(without.status, 200);
assert.doesNotMatch(await without.text(), /admin\/teachers/);
db.exec("ALTER TABLE later RENAME TO teacher_applications");
assert.equal((await post("/admin/interest", {})).status, 404);
assert.equal(db.prepare("SELECT count(*) n FROM admin_audit WHERE action = 'interest.export'").get().n, 2);

// Missing contact details: counted, marked in the list and filtered.
db.prepare("INSERT INTO interest (fingerprint, student, grade, city, street, house, apartment, parent, notice_version) VALUES ('old', 'Old form', 'ט׳', 'C', 'S', '1', '', 'P', 'v')").run();
await post("/api/interest", { ...child, student: "Full", house: "9", parent_id: "", phone: "0500000010" }, {});
const none = await (await get("/admin/interest?contact=none")).text();
assert.match(none, /<strong>1<\/strong> בלי שום פרטי קשר/);
assert.match(none, /Old form.*(חסר.*){2}/s);
assert.doesNotMatch(none, /Kid|Full/);
assert.match(await (await get("/admin/interest?contact=both")).text(), /Full/);
assert.match(await (await get("/admin/interest")).text(), /<strong>104<\/strong> בלי טלפון/);
assert.equal((await (await get("/admin/interest.csv?contact=none")).text()).trim().split("\r\n").length, 2);
assert.doesNotMatch(await (await get("/admin/interest")).text(), / style=/);
const days = timeline([{ hour: "2030-01-01 21", n: 2 }, { hour: "2030-01-01 22", n: 3 }], Date.parse("2030-01-04T10:00:00Z"));
assert.deepEqual(days.points.map(point => point.n), [2, 3, 0, 0], "days start at midnight in Israel");
const weeks = timeline([{ hour: "2030-01-02 10", n: 2 }, { hour: "2030-03-03 10", n: 1 }], Date.parse("2030-03-04T10:00:00Z"));
assert.equal(weeks.weekly, true);
assert.equal(weeks.points.length, 10);
assert.equal(weeks.points.at(-1).n, 1);

// Before the migration has run, the site shows the built-in list.
const old = { ...env, DB: { prepare: () => { throw new Error("no such table: events"); } } };
assert.equal((await get("/events/2026-12-27?view=summary", {}, old)).status, 200);
assert.equal((await get("/calendar", {}, old)).status, 200);
assert.match(renderCommunity(escapeHtml, community, Date.parse("2026-12-01")).EVENTS, /\/events\/2026-12-27/); // The list drops an event once its day is over.
// Between the release and its migration, events come from the database and only the images are missing.
const between = { ...env, DB: { ...env.DB, prepare: sql => {
  if (sql.includes("event_images")) throw new Error("no such table: event_images");
  return statement(sql);
} } };
const early = await (await get("/events/2026-12-27?view=summary", {}, between)).text();
assert.match(early, /class="scene"/);
// Separate editable recap and invitation, including the legacy meeting defaults.
const editor = await (await get("/admin/events/1")).text();
assert.match(editor, /name="recap_watch"[^>]+value="\/deck\/meeting\/"/);
assert.equal(editor.match(/name="recap_question"/g).length, 14); // 13 plus the empty template
const edited = { ...meeting, event_date: "2020-01-01", recap_title: "Recap <b>", recap_intro: "After <em>",
  recap_question: "Recap question?", recap_answer: "Answer <script>", question: "Before?", answer: "Before",
  recap_watch: "/deck/", recap_pdf: "/downloads/file.pdf" };
for (const recap_pdf of ["javascript:alert(1)", "//example.org", "http://example.org", "/\\example.org"]) {
  assert.equal((await post("/admin/events/1", { ...edited, recap_pdf })).status, 400);
}
assert.equal((await post("/admin/events/1", edited)).status, 303);
// The events page and the homepage lead to the recap. A past event without one keeps its link on the details.
const recapLink = /href="\/events\/2026-12-27\?view=summary"/;
assert.match(await (await get("/calendar", {})).text(), recapLink);
assert.match(await (await get("/calendar", {})).text(), /Recap &lt;b&gt;/);
assert.equal((await post("/admin/events", { ...meeting, event_date: "2020-01-02", recap_title: "", recap_intro: "", recap_watch: "", recap_pdf: "" })).status, 303);
for (const query of ["", "?view=summary"]) {
  const response = await get("/events/2020-01-02" + query, {});
  assert.equal(response.status, 200);
  assert.match(await response.text(), /href="\?view=event" aria-current="page"[^]*<span aria-disabled="true">/);
}
assert.doesNotMatch(await (await get("/calendar", {})).text(), /\/events\/2020-01-02/);
const recapPage = await (await get("/events/2026-12-27?view=summary", {})).text();
assert.match(recapPage, /Recap &lt;b&gt;/);
assert.match(recapPage, /Answer &lt;script&gt;/);
assert.match(recapPage, /href="\/downloads\/file.pdf"/);
assert.doesNotMatch(recapPage, /Before\?/);
const detailsPage = await (await get("/events/2026-12-27?view=event", {})).text();
assert.match(detailsPage, /Before\?/);
assert.doesNotMatch(detailsPage, /Recap question/);
console.log("Admin checks passed");
