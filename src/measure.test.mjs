// The counts of opened and completed forms. Run after `node src/build.mjs`.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "./worker.mjs";
import { isLabel } from "./measure.mjs";

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8"));
db.exec(`INSERT INTO events (title, event_date, event_time, location, published, registration_open) VALUES ('Open "<b>', '2099-01-12', '18:00', 'Here', 1, 1);
  INSERT INTO events (title, event_date, location, published) VALUES ('Draft', '2099-01-13', 'Here', 0);
  INSERT INTO events (title, event_date, location, published) VALUES ('Past', '2020-01-13', 'Here', 1);`);
const statement = sql => ({ bind: (...args) => ({
  run: () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }),
  all: () => ({ results: db.prepare(sql).all(...args) }),
  first: () => db.prepare(sql).get(...args) ?? null,
}) });
const origin = "https://hertzel.co.il";
const env = {
  PUBLIC_SITE_ORIGIN: origin, ACCEPT_SUBMISSIONS: "true", DATA_CONTROLLER: "Test", SCHOOL_CONTACT: "a@example.org",
  PUBLIC_RATE: { limit: () => ({ success: true }) },
  DB: { prepare: statement, batch: statements => statements.map(s => s.run()) },
};
let sent = [];
globalThis.fetch = async (address, init) => {
  assert.equal(String(address), "https://eu.i.posthog.com/i/v0/e/");
  sent.push({ headers: init.headers, ...JSON.parse(init.body) });
  return new Response("{}");
};
async function visit(path, { headers = {}, method = "GET", body, host = origin } = {}) {
  sent = [];
  const waiting = [];
  const response = await worker.fetch(new Request(host + path, { method, body, headers }), env, { waitUntil: work => waiting.push(work) });
  await Promise.all(waiting);
  return response;
}
const person = { "Sec-Fetch-Dest": "document", "Sec-Fetch-Mode": "navigate" };
const label = "meeting-2026-12-27";

// Opening a form is counted once, with its label. This address is printed on slides, so it must keep working.
for (const path of ["/interest", "/community", "/teachers", "/events/2099-01-12", "/events/2026-12-27"]) {
  const response = await visit(`${path}?${path === "/events/2026-12-27" ? "view=event&" : ""}utm_source=${label}&email=a@example.org`, { headers: { ...person, "CF-Connecting-IP": "192.0.2.1", "User-Agent": "Phone" } });
  assert.equal(response.status, 200, path);
  assert.equal(sent.length, 1, path);
  assert.equal(sent[0].event, "form_opened");
  assert.equal(sent[0].properties.utm_source, label);
  assert.equal(sent[0].properties.$pathname, path);
  assert.equal(sent[0].properties.site, "democratic-school");
  assert.doesNotMatch(JSON.stringify(sent), /example\.org|192\.0\.2\.1|Phone/, "only the page and the label are sent");
}
await visit("/interest", { headers: person });
assert.equal("utm_source" in sent[0].properties, false);
await visit("/interest?utm_source=a@example.org", { headers: person });
assert.equal("utm_source" in sent[0].properties, false, "an email is not a label");
await visit("/interest", { headers: { ...person, Referer: origin + "/?utm_source=WhatsApp" } });
assert.equal(sent[0].properties.utm_source, "whatsapp", "a label on the page before counts too");
await visit("/interest", { headers: { ...person, Referer: "https://evil.example/?utm_source=x" } });
assert.equal("utm_source" in sent[0].properties, false);

// Not counted: robots and link previews, prefetching, people who ask not to be, other pages, and test sites.
for (const [path, options] of [["/interest", {}], ["/interest", { method: "HEAD", headers: person }], ["/interest", { headers: { ...person, "Sec-Purpose": "prefetch" } }],
  ["/interest", { headers: { ...person, "Sec-GPC": "1" } }], ["/interest", { headers: { ...person, DNT: "1" } }],
  ["/", { headers: person }], ["/faculty", { headers: person }], ["/events/2026-12-27?view=summary", { headers: person }], ["/events/99", { headers: person }], ["/interest", { headers: person, host: "https://school-landing-dev.example.workers.dev" }]]) {
  await visit(path, options);
  assert.equal(sent.length, 0, path + JSON.stringify(options));
}

// A saved form is counted with the label of its page, and nothing that the family wrote is sent.
const family = { parent: "Secret", name: "Secret", school: "any", subjects: "Secret", about: "Secret", email: "secret@example.org", phone: "0500000001", student: "Secret", grade: "ז׳", city: "Secret", street: "Secret",
  house: "1", parent_id: "123456789", event: "2", guests: "1", familiarity: "אחר", consent: "yes" };
// The interest form takes a school from its list, or a typed one after "אחר".
const interestFamily = { ...family, school: "אחר", school_other: "Secret" };
const submit = (api, page, body = family, headers = {}) => visit(api, { method: "POST", body: new URLSearchParams(body),
  headers: { Origin: origin, Referer: `${origin}${page}?utm_source=${label}`, ...headers } });
for (const [api, page] of [["/api/interest", "/interest"], ["/api/parents", "/community"], ["/api/teachers", "/teachers"], ["/api/teachers", "/faculty"], ["/api/event-registration", "/events/2099-01-12"]]) {
  assert.equal((await submit(api, page, api === "/api/interest" ? interestFamily : family)).status, 200, api);
  assert.deepEqual(sent.map(({ event, properties }) => [event, properties.$pathname, properties.utm_source]), [["form_completed", page, label]]);
  assert.doesNotMatch(JSON.stringify(sent), /secret|0500000001|123456789/i);
  assert.deepEqual(Object.keys(sent[0].properties).sort(), ["$current_url", "$geoip_disable", "$host", "$pathname", "$process_person_profile", "distinct_id", "site", "utm_source"]);
}
assert.equal((await submit("/api/interest", "/interest", interestFamily, { "Sec-Fetch-Mode": "navigate" })).status, 303);
assert.equal(sent.length, 1, "a form sent without JavaScript counts too");
await submit("/api/interest", "/interest", { ...interestFamily, consent: "" });
assert.equal(sent.length, 0, "a refused form is not counted");

// The counts are extra: a form is saved also when PostHog does not answer.
const working = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("down"); };
assert.equal((await submit("/api/parents", "/community")).status, 200);
globalThis.fetch = working;

// Both counters use the same project and the same rule for labels.
const analytics = readFileSync("public/analytics.js", "utf8");
const measure = readFileSync("src/measure.mjs", "utf8");
for (const shared of [/phc_\w+/, /\/\^\[a-z\].*?\$\//, /const hosts = .*/]) assert.equal(measure.match(shared)[0], analytics.match(shared)[0]);
for (const bad of ["", "a@b.c", "0501234567", "two words", "a".repeat(41), "שם"]) assert.equal(isLabel(bad), false, bad);

console.log("Form count checks passed");
