// Links and QR codes for the forms and the events. Run after `node src/build.mjs`.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import worker from "./worker.mjs";
import { qrCode, qrPng } from "./qr.mjs";

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8"));
db.exec(`INSERT INTO events (title, event_date, event_time, location, published, registration_open) VALUES ('Open "<b>', '2099-01-12', '18:00', 'Here', 1, 1);
  INSERT INTO events (title, event_date, location, published) VALUES ('Draft', '2099-01-13', 'Here', 0);
  INSERT INTO events (title, event_date, location, published) VALUES ('Past', '2020-01-13', 'Here', 1);
  UPDATE events SET event_date = '2099-01-11' WHERE id = 1;`); // The first event keeps its fixed address, and these checks outlive its real date.
const statement = sql => ({ bind: (...args) => ({
  run: () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }),
  all: () => ({ results: db.prepare(sql).all(...args) }),
  first: () => db.prepare(sql).get(...args) ?? null,
}) });
const origin = "https://hertzel.co.il";
const env = {
  PUBLIC_SITE_ORIGIN: origin,
  AUTH_URL: "https://auth.example.org", AUTH_PROJECT_ID: "school", ADMIN_USERS: "admin-1",
  DB: { prepare: statement },
};
globalThis.fetch = async (address, init) => {
  assert.ok(String(address).startsWith(env.AUTH_URL), "unexpected request to " + address);
  return init.headers.authorization === "Bearer good" ? Response.json({ success: true, data: { id: "admin-1", email: "a@example.org" } }) : Response.json({}, { status: 401 });
};
const visit = (path, { headers = {} } = {}) => worker.fetch(new Request(origin + path, { headers }), env, {});
const label = "meeting-2026-12-27";

// The admin page: every form is there, also a new event, and only an admin sees it.
const admin = { Cookie: "__Host-admin_access=good" };
for (const path of ["/admin/links", "/admin/links/qr.png"]) assert.equal((await visit(path)).status, 401);
const page = async query => (await visit("/admin/links" + query, { headers: admin })).text();
const first = await page("");
assert.match(first, /data-copy="https:\/\/hertzel\.co\.il\/interest\?utm_source=qr"/);
for (const id of ["interest", "parents", "teachers", "event-1", "event-2", "event-3"]) assert.ok(first.includes(`<option value="${id}"`), id);
assert.doesNotMatch(first, /event-4|<b>/, "no past events, and titles are escaped");
assert.match(await page("?form=event-1&label=" + label), new RegExp(`/events/2026-12-27\\?utm_source=${label}"`));
assert.match(await page("?form=event-2&label=Flyer"), /\/events\/2099-01-12\?utm_source=flyer"/);
assert.match(await page("?form=event-3"), /טיוטה/);
assert.doesNotMatch(await page("?form=event-2"), /notice warn/);
assert.doesNotMatch(await page("?form=event-1"), /notice warn/, "an event without registration has its link too");
assert.equal((await visit("/admin/links?form=other", { headers: admin })).status, 404);
const refused = await visit("/admin/links?label=" + encodeURIComponent('"><script>'), { headers: admin });
assert.equal(refused.status, 400);
assert.doesNotMatch(await refused.text(), /"><script>/);

// An event's own admin page shows its code, with registration open or closed. A past event has none.
const eventPage = async id => (await visit("/admin/events/" + id, { headers: admin })).text();
for (const [id, path] of [[1, "/events/2026-12-27"], [2, "/events/2099-01-12"], [3, "/events/2099-01-13"]]) {
  const html = await eventPage(id);
  assert.ok(html.includes(`data-copy="${origin}${path}?utm_source=qr"`), path);
  assert.ok(html.includes(`src="/admin/links/qr.png?form=event-${id}&amp;label=qr"`), path);
  assert.ok(html.includes(`href="/admin/links?form=event-${id}"`), path);
}
assert.match(await eventPage(3), /טיוטה\. הקישור/);

// The address holds the event's date. Links from before that, and links to an event that moved, keep leading somewhere useful.
const target = async path => (await visit(path)).headers.get("location");
assert.equal((await visit("/events/2099-01-12?utm_source=qr")).status, 200);
assert.equal(await target("/events/2?utm_source=qr"), "/events/2099-01-12?utm_source=qr", "a code printed with the number keeps its label");
assert.equal(await target("/events/2099-01-12-2"), "/events/2099-01-12");
assert.equal(await target("/events/2099-01-13"), "/calendar", "a draft does not show");
assert.equal((await visit("/events/2099-01-12-3")).status, 404);
for (const path of ["/events/99", "/events/3", "/events/x", "/events/undefined"]) assert.equal((await visit(path)).status, 404, path);
db.exec("UPDATE events SET event_date = '2099-01-12', published = 1 WHERE id = 3");
assert.equal((await visit("/events/2099-01-12")).status, 200);
assert.match(await (await visit("/events/2099-01-12")).text(), /Open &quot;/, "the first event of the day keeps the short address");
assert.equal((await visit("/events/2099-01-12-3")).status, 200);
assert.equal(await target("/events/3"), "/events/2099-01-12-3");
assert.ok((await eventPage(3)).includes(`data-copy="${origin}/events/2099-01-12-3?utm_source=qr"`));
db.exec("UPDATE events SET event_date = '2099-01-20' WHERE id = 2");
assert.equal(await target("/events/2"), "/events/2099-01-20");
assert.equal(await target("/events/2099-01-12-3"), "/events/2099-01-12", "an event that is now alone on its day");
db.exec("UPDATE events SET event_date = '2026-12-27' WHERE id = 3");
assert.equal(await target("/events/3"), "/events/2026-12-27-3", "the fixed page keeps its address");
assert.equal(await target("/events/2099-01-12"), "/calendar");
db.exec("UPDATE events SET event_date = '2099-01-12' WHERE id = 2; UPDATE events SET event_date = '2099-01-13', published = 0 WHERE id = 3");
assert.doesNotMatch(await eventPage(4), /qr\.png/);
const image = await visit(`/admin/links/qr.png?form=interest&label=${label}`, { headers: admin });
assert.equal(image.headers.get("content-type"), "image/png");
assert.match(image.headers.get("content-disposition"), /qr-interest-meeting-2026-12-27\.png/);
const address = `${origin}/interest?utm_source=${label}`;
const png = Buffer.from(await image.arrayBuffer());
assert.deepEqual(png, Buffer.from(await qrPng(address)));

// The picture holds the code. A phone reader (jsQR) read this exact code, and every length from 1 to 180, when it was written.
const rows = qrCode(address);
const side = png.readUInt32BE(16);
const scale = side / (rows.length + 8);
assert.ok(Number.isInteger(scale) && side >= 1000);
const pixels = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
rows.forEach((row, y) => row.forEach((dark, x) =>
  assert.equal(pixels[(y + 4) * scale * (side + 1) + 1 + (x + 4) * scale], dark ? 0 : 255)));
assert.equal(createHash("sha256").update(rows.map(row => row.map(Number).join("")).join("\n")).digest("hex").slice(0, 16), "ec6fab8b886ed225");
assert.equal(qrCode("a".repeat(180)).length, 53);
assert.throws(() => qrCode("a".repeat(181)));
console.log("Link checks passed");
