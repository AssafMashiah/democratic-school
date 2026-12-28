// The public calendar: the list, the month view and the file that calendar apps follow.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "./worker.mjs";
import { calendarFile } from "./calendar.mjs";

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8"));
const add = db.prepare("INSERT INTO events (title, event_date, event_time, location, details, published, updated_at) VALUES (?, ?, ?, ?, ?, ?, '2026-12-28 10:00:00')");
add.run("Winter <b>", "2027-01-08", "12:00", "School, Herzliya; gate 2", "Line one\nBring \\ water", 1);
add.run("Summer", "2027-07-08", "18:00", "School", "", 1);
add.run("Secret draft", "2027-01-09", "10:00", "School", "", 0);
db.exec("INSERT INTO event_registrations (event_id, contact_key, parent, phone, guests, notice_version) VALUES (2, 'k', 'Private Parent', '0500000000', 1, 'v')");
const origin = "https://example.org";
const env = { SITE_ORIGIN: origin, DB: { prepare: sql => ({ bind: (...args) => ({
  all: () => ({ results: db.prepare(sql).all(...args) }), first: () => db.prepare(sql).get(...args) ?? null }) }) } };
Date.now = () => Date.parse("2026-12-31T22:30:00Z"); // Already 1 January in Israel.
const load = (path, init, settings = env) => worker.fetch(new Request(origin + path, init), settings, {});
const read = async path => (await load(path)).text();

// The list opens first, and every upcoming event can be shared.
const list = await read("/calendar");
assert.match(list, /href="\/calendar" aria-current="page">רשימה/);
assert.match(list, /agenda"/);
assert.doesNotMatch(list, /Secret draft|{{[A-Z_]+}}/);
assert.match(list, /agenda"[^]*<h2>ינואר 2027<\/h2>[^]*<table/, "the month stands beside the list");
assert.match(list, /href="\/calendar\?month=2027-02"/, "another month keeps the list open");
assert.match(await read("/calendar?month=2027-07"), /aria-current="page">רשימה[^]*<h2>יולי 2027/);
assert.ok(list.includes(encodeURIComponent(origin + "/events/2027-01-08")));

assert.match(list, /class="split"><a class="button" href="https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal%3A%2F%2Fexample\.org%2Fcalendar\.ics"/, "Google comes first");
assert.match(list, /<summary[^]*href="webcal:\/\/example\.org\/calendar\.ics"[^]*outlook\.live\.com[^]*<\/details>/, "the others are behind the arrow");

// The month view: the current month in Israel, weeks from Sunday, and no drafts.
const january = await read("/calendar?view=month");
assert.match(january, /<h2>ינואר 2027<\/h2>/);
assert.match(january, /<tbody><tr>(?:<td><\/td>){5}<td aria-current="date"><span>1<\/span>/, "1 January 2027 is a Friday");
assert.match(january, /<span>8<\/span><a href="\/events\/2027-01-08"><b>12:00 Winter &lt;b&gt;<\/b>/);
assert.doesNotMatch(january, /Secret draft|<b>12:00 Winter <b>/);
assert.equal(january.match(/<td/g).length % 7, 0);
assert.match(january, /month=2026-12"/);
const december = await read("/calendar?view=month&month=2026-12");
assert.match(december, /<span>27<\/span><a class="over" href="\/events\/2026-12-27"/);
assert.doesNotMatch(december, /month=2026-11"/, "nothing before the first event");
for (const month of ["2027-13", "<script>", ""]) assert.match(await read("/calendar?view=month&month=" + encodeURIComponent(month)), /<h2>ינואר 2027/);
assert.match(await read("/calendar?view=month&month=2099-01"), /<h2>דצמבר 2027/, "a far month stops at the last one");

// The file for calendar apps.
const response = await load("/calendar.ics");
assert.equal(response.headers.get("content-type"), "text/calendar; charset=utf-8");
const file = await response.text();
assert.ok(file.endsWith("END:VCALENDAR\r\n"));
for (const line of file.split("\r\n")) {
  assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.doesNotMatch(line, /\n/);
}
const flat = file.replaceAll("\r\n ", "");
assert.equal(flat.match(/BEGIN:VEVENT/g).length, 3);
assert.match(flat, /DTSTART;VALUE=DATE:20261227\r\nDTEND;VALUE=DATE:20261228/);
assert.match(flat, /DTSTART:20270108T100000Z/, "winter time");
assert.match(flat, /DTSTART:20270708T150000Z/, "summer time");
assert.match(flat, /UID:event-2@hertzel\.co\.il\r\nDTSTAMP:20261228T100000Z/);
assert.ok(flat.includes("LOCATION:School\\, Herzliya\\; gate 2"));
assert.ok(flat.includes("DESCRIPTION:Line one\\nBring \\\\ water\\n\\n" + origin + "/events/2027-01-08"));
assert.doesNotMatch(flat, /Secret draft|Private Parent|0500000000/);
const head = await load("/calendar.ics", { method: "HEAD" });
assert.equal(head.status, 200);
assert.equal(await head.text(), "");
assert.doesNotMatch(calendarFile([{ id: 1, title: "A\r\nBEGIN:VEVENT", start: "2027-01-01", location: "", url: "/x" }], origin), /\r\nBEGIN:VEVENT[^]*\r\nBEGIN:VEVENT/, "text cannot add an event");

// An outage must not empty the calendars of the people who follow it.
const broken = { ...env, DB: { prepare: () => { throw new Error("down"); } } };
assert.equal((await load("/calendar.ics", {}, broken)).status, 503);
assert.equal((await load("/calendar?view=month", {}, broken)).status, 200);
console.log("Calendar checks passed");
