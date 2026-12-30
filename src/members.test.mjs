// Members of the admin, against an in-memory database and a stand-in for both sides of the auth service.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "./worker.mjs";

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
  SITE_ORIGIN: origin, AUTH_URL: auth, AUTH_PROJECT_ID: "school", ADMIN_USERS: "owner-1", AUTH_ADMIN_TOKEN: "aat_test",
  PUBLIC_RATE: { limit: () => ({ success: true }) },
  DB: { prepare: statement, batch: statements => statements.map(s => s.run()) },
};
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const account = (id, email, more) => ({ id, email, displayName: null, status: "active", lastLoginAt: null, createdAt: "2026-01-01 10:00:00", ...more });
const accounts = [account("owner-1", "owner@example.org", { lastLoginAt: "2026-12-01 10:00:00" }), account("self-1", "self@example.org", { displayName: "<b>Self" })];
const deleted = [account("old-1", "old@example.org")];
const mails = [];
const created = [];
let refuse = false, mailDown = false, calls = 0;

// An access token in this test is the id of its account.
globalThis.fetch = async (address, init = {}) => {
  const { pathname, searchParams } = new URL(address);
  const answer = (data, status = 200, more) => Response.json({ success: status === 200, data, ...more }, { status });
  if (pathname === "/api/auth/school/me") {
    const found = accounts.find(({ id }) => id === init.headers.authorization.slice(7));
    return found ? answer({ id: found.id, email: found.email }) : answer(null, 401);
  }
  const base = "/api/admin/projects/school/users";
  assert.ok(pathname.startsWith(base), "unexpected request to " + address);
  assert.equal(init.headers.authorization, "Bearer aat_test");
  calls++;
  if (refuse) return answer(null, 401);
  const [id, action] = pathname.slice(base.length + 1).split("/");
  if (!id && init.method === "POST") {
    const body = JSON.parse(init.body);
    created.push(body);
    if (accounts.some(({ email }) => email === body.email)) return answer(null, 409);
    const back = deleted.find(({ email }) => email === body.email);
    const made = back ?? account("new-" + accounts.length, body.email, { displayName: body.displayName || null, createdAt: now() });
    accounts.push(made);
    return answer(made);
  }
  if (!id) {
    const found = accounts.filter(({ email }) => email.includes(searchParams.get("search") ?? ""));
    return answer(found, 200, { total: found.length });
  }
  const found = accounts.find(account => account.id === id);
  if (!found) return answer(null, 404);
  if (action === "reset-password") {
    if (mailDown) return answer(null, 500);
    mails.push(found.email);
  }
  return answer(found);
};
const cookie = id => ({ Cookie: "__Host-admin_access=" + id });
const get = (path, id = "owner-1", environment = env) => worker.fetch(new Request(origin + path, { headers: cookie(id) }), environment, {});
const post = (path, body = {}, id = "owner-1", environment = env, from = origin) => worker.fetch(new Request(origin + path, {
  method: "POST", headers: { Origin: from, ...cookie(id) }, body: new URLSearchParams(body) }), environment, {});
const members = () => db.prepare("SELECT account_id FROM admin_members ORDER BY account_id").all().map(row => row.account_id);
const actions = () => db.prepare("SELECT action, target_id FROM admin_audit").all().map(row => row.action + " " + row.target_id);
const page = "/admin/members";
const some = { events: "edit", ai: "1" };

// An account is not access, and a stranger reaches neither the page nor the service behind it.
for (const id of ["nobody", "self-1"]) {
  assert.ok((await get(page, id)).status >= 401);
  for (const path of [page, page + "/self-1/add", page + "/self-1/link"]) {
    assert.ok((await post(path, { email: "x@example.org", confirm: "yes" }, id)).status >= 401);
  }
}
assert.equal((await post(page, { email: "x@example.org" }, "owner-1", env, "https://evil.example")).status, 403);
assert.equal(calls, 0);

const first = await get(page);
assert.equal(first.status, 200);
const html = await first.text();
assert.match(html, /&lt;b&gt;Self/);
assert.doesNotMatch(html, /<b>Self|aat_test|members\/owner-1/);

// An invitation makes a new account with access and sends the link.
for (const email of ["", "x", "x@y", "a b@example.org", "x@example.org\nbcc@example.org"]) assert.equal((await post(page, { ...some, email })).status, 400, email);
assert.equal((await post(page, { email: "new@example.org" })).status, 400, "an invitation says what is allowed");
assert.equal((await post(page, { email: "new@example.org", events: "all" })).status, 400);
assert.equal(created.length, 0);
const invited = await post(page, { ...some, email: " New@Example.org ", name: "New" });
assert.equal(invited.headers.get("location"), page + "?done=invited");
assert.deepEqual(members(), ["new-2"]);
assert.deepEqual(mails, ["new@example.org"]);
assert.match(created[0].password, /^[0-9a-f]{48}$/);
assert.deepEqual(actions(), ["member.invite new-2"]);

// A member uses the admin, but does not see or change who else may.
const inside = await get("/admin", "new-2");
assert.equal(inside.status, 200);
assert.doesNotMatch(await inside.text(), /admin\/members/);
assert.equal((await get(page, "new-2")).status, 403);
assert.equal((await post(page, { email: "friend@example.org" }, "new-2")).status, 403);
assert.equal((await post(page + "/self-1/add", { confirm: "yes" }, "new-2")).status, 403);

// An address with an account, or with a deleted one that comes back, may be somebody else's: no access and no mail.
for (const email of ["self@example.org", "old@example.org"]) {
  const answer = await post(page, { ...some, email });
  assert.equal(answer.status, 409, email);
  assert.match(await answer.text(), new RegExp(`/admin/members/${email === "self@example.org" ? "self-1" : "old-1"}/add`));
}
assert.deepEqual(members(), ["new-2"]);
assert.equal(mails.length, 1);

// The owner gives access after a check, and takes it away together with the AI apps.
assert.equal((await post(page + "/self-1/add")).status, 400);
assert.equal((await post(page + "/self-1/add", { confirm: "yes" })).status, 400);
assert.equal((await post(page + "/missing/add", { ...some, confirm: "yes" })).status, 404);
assert.equal((await post(page + "/self-1/link")).status, 404, "a link goes to members only");
assert.equal((await post(page + "/self-1/add", { ...some, confirm: "yes" })).status, 303);
assert.equal((await get("/admin", "self-1")).status, 200);
assert.equal((await post(page + "/self-1/link")).status, 303);
assert.equal(mails.at(-1), "self@example.org");
const { key } = { key: (await (await post("/admin/connections", { name: "App" }, "self-1")).text()).match(/data-copy="(school_[\w-]{43})"/)[1] };
const mcp = () => worker.fetch(new Request(origin + "/mcp", { method: "POST", headers: { authorization: "Bearer " + key,
  "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }), env, {});
assert.notEqual((await mcp()).status, 401);
assert.equal((await post(page + "/self-1/remove")).status, 400);
assert.equal((await post(page + "/self-1/remove", { confirm: "yes" })).status, 303);
assert.equal((await get("/admin", "self-1")).status, 403);
assert.equal((await mcp()).status, 401);
assert.equal(db.prepare("SELECT count(*) n FROM mcp_connections").get().n, 0);
assert.equal((await post(page + "/owner-1/remove", { confirm: "yes" })).status, 404, "an owner cannot be removed here");

// A mail that fails leaves the access, and says so.
mailDown = true;
assert.equal((await post(page, { ...some, email: "late@example.org" })).headers.get("location"), page + "?done=unsent");
mailDown = false;

// What is missing is explained, and the rest of the admin keeps working.
refuse = true;
const refusedPage = await (await get(page)).text();
assert.match(refusedPage, /AUTH_ADMIN_TOKEN/);
assert.match(refusedPage, /members\/new-2\/permissions/, "permissions can be changed without the auth service");
assert.equal((await post(page + "/new-2/permissions", { team: "view" })).status, 303);
refuse = false;
const without = { ...env, AUTH_ADMIN_TOKEN: undefined };
assert.match(await (await get(page, "owner-1", without)).text(), /AUTH_ADMIN_TOKEN/);
assert.equal((await post(page, { ...some, email: "x@example.org" }, "owner-1", without)).status, 503);
db.exec("DROP TABLE admin_members");
assert.equal((await get(page)).status, 503);
assert.equal((await get("/admin")).status, 200, "owners get in before the migration has run");
assert.equal((await get("/admin", "new-2")).status, 403);
console.log("Member checks passed");
