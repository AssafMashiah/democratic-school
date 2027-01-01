// Security regression checks for the Worker. Run after `node src/build.mjs`.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "./worker.mjs";
import { community } from "./community.mjs";

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8"));
const origin = "https://example.org";
const env = {
  SITE_ORIGIN: origin, ACCEPT_SUBMISSIONS: "true", DATA_CONTROLLER: "Test <b>", SCHOOL_CONTACT: "a@example.org",
  PUBLIC_RATE: { limit: () => ({ success: true }) },
  DB: {
    prepare: sql => ({ bind: (...args) => ({ run: () => db.prepare(sql).run(...args) }) }),
    batch: statements => statements.map(s => s.run()),
  },
};
const rows = () => db.prepare("SELECT (SELECT count(*) FROM interest) + (SELECT count(*) FROM parent_group) n").get().n;
const valid = { parent: "Test", consent: "yes", email: "t@example.org", student: "A", grade: "ז׳", school: "אלון", familiarity: "קראתי בנושא", city: "C", street: "S", house: "1" };
const post = (path, { headers = {}, body = new URLSearchParams(valid), environment = env } = {}) =>
  worker.fetch(new Request(origin + path, { method: "POST", headers: { Origin: origin, ...headers }, body }), environment);

// Every response carries the baseline security headers.
for (const path of ["/", "/interest", "/meadow.webp", "/missing", "/robots.txt"]) {
  const res = await worker.fetch(new Request(origin + path), env);
  for (const header of ["x-content-type-options", "strict-transport-security", "x-frame-options", "permissions-policy"]) {
    assert.ok(res.headers.get(header), `${path} is missing ${header}`);
  }
  if (res.headers.get("content-type")?.startsWith("text/html")) {
    assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.doesNotMatch(res.headers.get("content-security-policy"), /unsafe-inline|unsafe-eval/);
  }
}

// Configured values are HTML-escaped before they reach a page.
assert.doesNotMatch(await (await worker.fetch(new Request(origin + "/interest"), env)).text(), /Test <b>/);

// Cross-site, wrong content type, oversized, honeypot and wrong-method submissions are rejected without writes.
assert.equal((await post("/api/interest", { headers: { Origin: "https://evil.example" } })).status, 403);
assert.equal((await post("/api/parents", { headers: { Origin: "null" } })).status, 403);
assert.equal((await post("/api/interest", { body: JSON.stringify(valid), headers: { "Content-Type": "application/json" } })).status, 403);
assert.equal((await post("/api/interest", { body: new URLSearchParams({ ...valid, help: "x".repeat(9000) }) })).status, 400);
assert.equal((await post("/api/interest", { body: new URLSearchParams({ ...valid, website: "bot" }) })).status, 400);
assert.equal((await worker.fetch(new Request(origin + "/api/interest"), env)).status, 405);
assert.equal((await worker.fetch(new Request(origin + "/", { method: "DELETE" }), env)).status, 405);
// Without the production switches (e.g. local preview or a fresh dev Worker) nothing is stored.
assert.equal((await post("/api/interest", { environment: { ...env, ACCEPT_SUBMISSIONS: undefined } })).status, 503);
assert.equal((await post("/api/interest", { environment: { ...env, SITE_ORIGIN: "https://other.example" } })).status, 503);
// Rate limiting blocks before any write.
assert.equal((await post("/api/interest", { environment: { ...env, PUBLIC_RATE: { limit: () => ({ success: false }) } } })).status, 429);
assert.equal(rows(), 0, "a rejected submission was written to the database");

// SQL-looking input is stored as data, never executed.
assert.equal((await post("/api/parents", { body: new URLSearchParams({ ...valid, parent: "x'); DROP TABLE interest;--" }) })).status, 200);
assert.equal(db.prepare("SELECT parent FROM parent_group").get().parent, "x'); DROP TABLE interest;--");
assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='interest'").get());

// No endpoint reads back or exports submissions.
for (const path of ["/api/interest", "/api/parents", "/api/teachers", "/api/export", "/admin", "/.env", "/wrangler.jsonc"]) {
  const res = await worker.fetch(new Request(origin + path), env);
  assert.ok(res.status >= 400, `${path} must not be readable`);
}

// Street lookup refuses input that is not a Hebrew place name and never calls out for it.
const streets = await worker.fetch(new Request(origin + "/api/streets?city=" + encodeURIComponent("<script>")), env, {});
assert.deepEqual(await streets.json(), { streets: [] });

// Analytics stays off the interest form and the admin, and loads no third-party script.
for (const [path, counted] of [["/", true], ["/pedagogy", true], ["/slides", true], ["/community", true], ["/faculty", true],
  ["/calendar", true], ["/thanks", true], ["/interest", false], ["/teachers", false], ["/admin", false]]) {
  const page = await (await worker.fetch(new Request(origin + path), env)).text();
  assert.equal(page.includes("/analytics.js"), counted, `analytics on ${path}`);
  assert.doesNotMatch(page, /<script[^>]+src="(?!\/(?!\/))/, `third-party script on ${path}`);
}
const analytics = await (await worker.fetch(new Request(origin + "/analytics.js"), env)).text();
assert.doesNotMatch(analytics, /\.search\b|location\.href|\.value\b|FormData/, "analytics must not read whole query strings or form fields");
assert.deepEqual(analytics.match(/searchParams.*?\)/g), ['searchParams.get("utm_source")'], "analytics may read only the link label");

// Community links are HTTPS or site-relative only.
for (const url of [community.whatsapp, ...community.materials.map(m => m.url)].filter(Boolean)) {
  assert.match(url, /^(https:\/\/|\/(?!\/))/, `unsafe community link: ${url}`);
}
console.log("Security checks passed");

// Google Analytics reaches only pages without a form, and only when an ID is set.
{
  const tagged = { ...env, GOOGLE_TAG_ID: "G-TEST123" };
  const load = async (path, settings) => {
    const response = await worker.fetch(new Request(origin + path), settings);
    return { html: await response.text(), policy: response.headers.get("content-security-policy") };
  };
  for (const path of ["/", "/pedagogy", "/slides", "/calendar", "/thanks"]) {
    const { html, policy } = await load(path, tagged);
    assert.match(html, /google-tag\.js\?v=\w+" data-id="G-TEST123"/, path);
    assert.doesNotMatch(html, /<form/, `${path} has a form, so it must not load the Google tag`);
    assert.match(policy, /googletagmanager/);
    // Cloudflare Web Analytics loads from one host and reports to this site.
    assert.match(policy, /script-src 'self'[^;]* https:\/\/static\.cloudflareinsights\.com;/, path);
    assert.match(policy, /connect-src 'self'/, path);
    assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/);
  }
  for (const path of ["/interest", "/community", "/teachers", "/faculty", "/events/2026-12-27?view=summary", "/admin"]) {
    const { html, policy } = await load(path, tagged);
    assert.doesNotMatch(html, /google-tag/, path);
    assert.doesNotMatch(policy, /google|cloudflareinsights/, path);
  }
  for (const id of [undefined, "", 'G-"><script>', "AW-123"]) {
    const { html, policy } = await load("/", { ...env, GOOGLE_TAG_ID: id });
    assert.doesNotMatch(html + policy, /google-tag|googletagmanager/);
  }
}
