// The PDF brochure of an event, with a stand-in for Cloudflare's browser and an in-memory database and bucket.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "./worker.mjs";
import { audienceOf, brochureHtml, removeBrochures, shortDate } from "./brochure.mjs";
import { eventById, checkEvent, saveEvent } from "./events.mjs";

for (const [title, audience] of [
  ["מפגש חשיפה לילדים שעולים לכיתה א׳", "elementary"], ["יום פתוח לגני הילדים", "elementary"], ["הורי בית הספר היסודי", "elementary"],
  ["כיתות ז׳–ט׳ נפגשות", "middle"], ["מכיתה ו׳ אל החטיבה", "middle"], ["מפגש חשיפה למשפחות", "middle"], ["פיקניק בגן סאקר", "middle"],
]) assert.equal(audienceOf({ title }), audience, title);
assert.equal(audienceOf({ title: "כיתה א׳", audience: "middle" }), "middle", "the choice of the admin comes first");

assert.equal(shortDate({ start: "2027-01-08T12:00:00+02:00", event_time: "12:00" }), "יום ו׳ ה-8.1.2027 • 12:00");
assert.equal(shortDate({ start: "2027-02-06" }), "יום שבת ה-6.2.2027");

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8"));
const statement = sql => ({ bind: (...args) => ({
  run: () => ({ meta: { last_row_id: db.prepare(sql).run(...args).lastInsertRowid } }),
  all: () => ({ results: db.prepare(sql).all(...args) }),
  first: () => db.prepare(sql).get(...args) ?? null,
}) });
const files = new Map();
const printed = [];
let broken = false;
let allowed = true;
const env = {
  BROCHURE_WAIT: 0,
  DB: { prepare: statement, batch: statements => statements.map(s => s.run()) },
  PUBLIC_RATE: { limit: () => ({ success: allowed }) },
  IMAGES: {
    get: async key => files.has(key) ? { body: files.get(key) } : null,
    put: async (key, bytes) => { files.set(key, bytes); },
    list: async ({ prefix }) => ({ objects: [...files.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
    delete: async keys => { for (const key of keys) files.delete(key); },
  },
  BROWSER: { quickAction: async (action, options) => {
    printed.push({ action, ...options });
    return broken ? new Response("busy", { status: 429 }) : new Response("%PDF-1.7 " + printed.length);
  } },
};
const waiting = [];
const get = (path, method = "GET") => worker.fetch(new Request("https://example.org" + path, { method }), env, { waitUntil: task => waiting.push(task) });
const user = { id: "admin-1", email: "admin@example.org" };
const save = async (fields, id) => {
  const { values, error } = await checkEvent(env, new URLSearchParams({ location: "School, Street 1", published: "1", ...fields }));
  assert.equal(error, undefined);
  return saveEvent(env, user, values, id);
};
const meeting = { title: "מפגש <b>", event_date: "2099-01-12", event_time: "18:00", audience: "elementary",
  details: "Hello & welcome\n18:00 - Start\n18:20 Games\nhttps://example.com/x" };
const id = await save(meeting);
const address = "/events/2099-01-12/brochure.pdf";

// The choice is kept beside the questions, and a made-up one is refused.
assert.equal((await eventById(env, id)).audience, "elementary");
assert.ok((await checkEvent(env, new URLSearchParams({ ...meeting, location: "x", audience: "toString" }))).error);

// The page of the event leads to its brochure.
const page = await (await get("/events/2099-01-12")).text();
assert.ok(page.includes(`href="${address}"`));
// The page has the colours of the brochure, and the first line of the text moves under the title.
assert.match(page, /data-audience="elementary"/);
assert.equal(page.match(/<p[^>]*>Hello &amp; welcome<\/p>/g).length, 1);

// The first request prints it, and the next one gets the same file.
const first = await get(address);
assert.equal(first.headers.get("content-type"), "application/pdf");
assert.equal(first.headers.get("x-content-type-options"), "nosniff");
assert.equal(await first.text(), "%PDF-1.7 1");
assert.equal(await (await get(address)).text(), "%PDF-1.7 1");
assert.equal((await get(address, "HEAD")).status, 200);
assert.equal(printed.length, 1);
assert.equal(printed[0].setJavaScriptEnabled, false);
assert.match(printed[0].html, /<body class="elementary">/);
assert.match(printed[0].html, /מפגש &lt;b&gt;/);
assert.match(printed[0].html, /<time>18:00<\/time><span>Start/);
assert.match(printed[0].html, /<time>18:20<\/time><span>Games/);
assert.doesNotMatch(printed[0].html, /{{|<b>|<script|example\.com|https?:\/\/(?!example\.org\/events\/2099-01-12\?utm_source=brochure")/i, "nothing is loaded from elsewhere");
assert.doesNotMatch(printed[0].html, /משרד החינוך/);

// A change to the event prints a new one and removes the earlier file. The blue one has the note on the approval.
await save({ ...meeting, audience: "middle" }, id);
assert.equal(await (await get(address)).text(), "%PDF-1.7 2");
await Promise.all(waiting);
assert.equal(files.size, 1);
assert.match(printed[1].html, /<body class="middle">[^]*פתיחת החטיבה כפופה לאישור משרד החינוך/);

// Nothing is kept when the browser is busy or a visitor asks too often.
await save({ ...meeting, title: "Other" }, id);
broken = true;
const busy = await get(address);
assert.equal(busy.status, 503);
assert.equal(busy.headers.get("retry-after"), "60");
allowed = broken = false;
assert.equal((await get(address)).status, 503);
assert.equal(printed.length, 3);
allowed = true;
assert.equal((await get(address)).status, 200);

// Other addresses of the event lead to the same one. A draft, a past event and an unknown one have no brochure.
assert.equal((await get(`/events/${id}/brochure.pdf`)).headers.get("location"), address);
await save({ ...meeting, published: "" }, id);
assert.equal((await get(address)).status, 404);
assert.equal((await get("/events/999/brochure.pdf")).status, 404);
const past = await save({ ...meeting, event_date: "2020-01-12" });
assert.equal((await get("/events/2020-01-12/brochure.pdf")).headers.get("location"), "/events/2020-01-12");
assert.doesNotMatch(await (await get("/events/2020-01-12")).text(), /brochure\.pdf/);
assert.ok(past);
await removeBrochures(env, id);
assert.equal(files.size, 0);

// An event with nothing but a title still has a brochure, of one page.
const bare = brochureHtml({ title: "A", start: "2099-01-12", location: "Zoom", url: "/events/9" }, "https://example.org");
assert.equal(bare.match(/<section/g).length, 1);
console.log("Brochure checks passed");
