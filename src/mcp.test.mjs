// The MCP server and its sign-in, with the real MCP client against an in-memory database and a stand-in auth service.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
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
  SITE_ORIGIN: origin, AUTH_URL: auth, AUTH_PROJECT_ID: "school", ADMIN_USERS: "admin-1",
  PUBLIC_RATE: { limit: () => ({ success: true }) },
  DB: { prepare: statement, batch: statements => statements.map(s => s.run()) },
};
const users = { good: { id: "admin-1", email: "admin@example.org" }, stranger: { id: "someone", email: "s@example.org" } };
globalThis.fetch = async (address, init) => {
  assert.equal(String(address), auth + "/api/auth/school/me", "the Worker fetches nothing else");
  const user = users[init.headers.authorization.slice(7)];
  return user ? Response.json({ success: true, data: user }) : Response.json({ success: false }, { status: 401 });
};
const count = table => db.prepare(`SELECT count(*) n FROM ${table}`).get().n;
const send = (path, init = {}, environment = env) => worker.fetch(new Request(origin + path, init), environment, {});
const cookie = token => ({ Cookie: "__Host-admin_access=" + token });
const post = (path, body, headers = cookie("good")) => send(path, { method: "POST", headers: { Origin: origin, ...headers }, body: new URLSearchParams(body) });

// Without a token, the answer tells Claude where to sign in.
const ping = { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' };
const closed = await send("/mcp", ping);
assert.equal(closed.status, 401);
const metadata = closed.headers.get("www-authenticate").match(/resource_metadata="([^"]+)"/)[1];
const resource = await (await send(new URL(metadata).pathname)).json();
assert.equal(resource.resource, origin + "/mcp");
const server = await (await send("/.well-known/oauth-authorization-server")).json();
assert.equal(server.issuer, resource.authorization_servers[0]);
assert.equal(server.client_id_metadata_document_supported, true);
assert.deepEqual(server.token_endpoint_auth_methods_supported, ["none"]);
assert.equal((await send("/mcp", { ...ping, headers: { ...ping.headers, Origin: "https://evil.example" } })).status, 403);

// Only the known apps may ask, and only for the address that belongs to them.
const web = { client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", redirect_uri: "https://claude.ai/api/mcp/auth_callback" };
const terminal = { client_id: "https://claude.ai/oauth/claude-code-client-metadata", redirect_uri: "http://localhost:3118/callback" };
const verifier = randomBytes(32).toString("base64url");
const ask = { ...web, response_type: "code", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  code_challenge_method: "S256", state: 'a"b&<c>', resource: origin + "/mcp" };
const connectPage = (fields, headers = cookie("good")) => send("/admin/connect?" + new URLSearchParams(fields), { headers });
assert.equal((await connectPage(ask, {})).status, 401);
assert.equal((await connectPage(ask, cookie("stranger"))).status, 403);
for (const wrong of [{ client_id: "https://evil.example/client" }, { client_id: "toString" }, { redirect_uri: "https://evil.example/" },
  { redirect_uri: web.redirect_uri + "/x" }, { redirect_uri: "http://localhost:3118/callback" }, { ...terminal, redirect_uri: "http://localhost:80@evil.example/callback" },
  { response_type: "token" }, { code_challenge: "" }, { code_challenge_method: "plain" }, { resource: "https://evil.example/mcp" }]) {
  assert.equal((await connectPage({ ...ask, ...wrong })).status, 400, JSON.stringify(wrong));
  assert.equal((await post("/admin/connect", { ...ask, ...wrong, answer: "yes" })).status, 400);
}
const approval = await connectPage(ask);
assert.equal(approval.status, 200);
assert.match(approval.headers.get("content-security-policy"), /frame-ancestors 'none'.*form-action 'self' https:\/\/claude\.ai$/);
assert.equal(approval.headers.get("cross-origin-opener-policy"), "unsafe-none");
assert.match(await approval.text(), /value="a&quot;b&amp;&lt;c&gt;"/);
assert.equal((await post("/admin/connect", { ...ask, answer: "yes" }, { ...cookie("good"), Origin: "https://evil.example" })).status, 403);
assert.equal((await post("/admin/connect", { ...ask, answer: "yes" }, cookie("stranger"))).status, 403);
const denied = new URL((await post("/admin/connect", { ...ask, answer: "no" })).headers.get("location"));
assert.equal(denied.searchParams.get("error"), "access_denied");
assert.equal(count("mcp_connections"), 0);
assert.equal(count("admin_audit"), 0);

// A code works once, for the app that asked, with its proof.
const approve = async (app = web) => {
  const back = new URL((await post("/admin/connect", { ...ask, ...app, answer: "yes" })).headers.get("location"));
  assert.equal(back.origin + back.pathname, app.redirect_uri);
  assert.equal(back.searchParams.get("state"), ask.state);
  assert.equal(back.searchParams.get("iss"), origin);
  return back.searchParams.get("code");
};
const token = (fields, environment = env) => send("/oauth/token", { method: "POST", body: new URLSearchParams(fields) }, environment);
const trade = (code, fields = {}, environment) => token({ grant_type: "authorization_code", code, code_verifier: verifier, ...web, ...fields }, environment);
const renew = (refresh_token, fields = {}, environment) => token({ grant_type: "refresh_token", refresh_token, client_id: web.client_id, ...fields }, environment);
const code = await approve();
for (const wrong of [{ code_verifier: "x" }, { client_id: terminal.client_id }, { redirect_uri: "https://claude.ai/" }, { code: "x" }]) {
  const refusal = await trade(code, wrong);
  assert.equal(refusal.status, 400, JSON.stringify(wrong));
  assert.equal((await refusal.json()).error, "invalid_grant");
}
assert.equal((await trade(code, {}, { ...env, ADMIN_USERS: "" })).status, 400);
db.exec("UPDATE mcp_connections SET code_expires = 1");
assert.equal((await trade(code)).status, 400, "an old code is refused");
const terminalTokens = await (await trade(await approve(terminal), terminal)).json();
assert.equal(count("mcp_connections"), 1, "a code that expired is cleaned up");
const usedCode = await approve();
const tokens = await (await trade(usedCode)).json();
assert.equal(tokens.token_type, "Bearer");
const stored = JSON.stringify(db.prepare("SELECT * FROM mcp_connections").all());
for (const secret of [usedCode, tokens.access_token, tokens.refresh_token]) assert.ok(!stored.includes(secret), "only hashes are stored");

const open = (access, environment = env) => send("/mcp", { ...ping, headers: { ...ping.headers, Authorization: "Bearer " + access } }, environment);
assert.equal((await open(tokens.access_token)).status, 200);
assert.equal((await open(tokens.refresh_token)).status, 401);
assert.equal((await open("x".repeat(43))).status, 401);
assert.equal((await open(tokens.access_token, { ...env, ADMIN_USERS: "admin-2" })).status, 401, "removing an admin ends the access at once");
assert.equal((await send("/admin", { headers: { Authorization: "Bearer " + tokens.access_token } })).status, 401, "the token does not open the admin");
assert.equal((await send("/admin", { headers: cookie(tokens.access_token) })).status, 401);

// Refresh tokens change on every use. An old one that comes back later ends the connection.
assert.equal((await renew(tokens.refresh_token, { client_id: terminal.client_id })).status, 400);
assert.equal((await renew(tokens.refresh_token, {}, { ...env, ADMIN_USERS: "" })).status, 400);
const renewed = await (await renew(tokens.refresh_token)).json();
assert.equal((await open(tokens.access_token)).status, 401);
assert.equal((await open(renewed.access_token)).status, 200);
assert.equal((await renew(tokens.refresh_token)).status, 400);
assert.equal((await open(renewed.access_token)).status, 200, "two refreshes at the same moment do not end the connection");
db.exec("UPDATE mcp_connections SET refreshed_at = refreshed_at - 100");
await renew(tokens.refresh_token);
assert.equal((await open(renewed.access_token)).status, 401);
const again = await approve();
const second = await (await trade(again)).json();
assert.equal((await trade(again)).status, 400);
assert.equal((await open(second.access_token)).status, 401, "a code that is used twice ends its connection");
const { access_token } = await (await trade(await approve())).json();

// The tools, through the real client in the current protocol and in the one before it.
db.prepare("INSERT INTO event_registrations (event_id, contact_key, parent, phone, guests, notice_version) VALUES (1, 'k', 'Secret Family', '0500000001', 2, 'v')").run();
db.prepare("INSERT INTO interest (fingerprint, student, grade, city, street, house, apartment, parent, notice_version) VALUES ('f', 'Secret Child', 'ז׳', 'C', 'S', '1', '', 'P', 'v')").run();
const answers = [];
async function connect(options) {
  const client = new Client({ name: "test", version: "1" }, options);
  await client.connect(new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
    fetch: (url, init) => worker.fetch(new Request(url, init), env, {}), requestInit: { headers: { Authorization: "Bearer " + access_token } },
  }));
  return client;
}
const current = await connect({ versionNegotiation: { mode: "auto" } });
const older = await connect();
assert.equal(current.getNegotiatedProtocolVersion(), "2026-07-28");
assert.match(older.getNegotiatedProtocolVersion(), /^2025-/);
const call = async (name, args = {}, client = current) => {
  const result = await client.callTool({ name, arguments: args });
  answers.push(result.content[0].text);
  return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
};
for (const client of [current, older]) {
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name),
    ["list_events", "get_event", "create_event", "update_event", "list_places", "create_place", "update_place", "list_whatsapp_groups",
      "create_whatsapp_group", "update_whatsapp_group", "list_team", "create_team_member", "update_team_member"]);
  assert.equal((await call("list_events", { include_past: true }, client))[0].id, 1);
}

const before = count("admin_audit");
for (const wrong of [{}, { location: "Here", event_date: "2099-02-30" }, { location: "Here", published: true }, { location: "Here", map_url: "https://evil.example" },
  { place_id: 99 }, { location: "Here", whatsapp_group_id: 99 }, { location: "Here", capacity: 0 }, { location: "Here", questions: [{ question: "Q", answer: "" }] }]) {
  assert.ok((await call("create_event", { title: "T", event_date: "2099-01-12", ...wrong })).error, JSON.stringify(wrong));
}
assert.equal(count("events"), 1);
assert.equal(count("admin_audit"), before, "a refused change leaves no trace");

const event = await call("create_event", { title: "מפגש <b>", event_date: "2099-01-12", event_time: "18:00", place_id: 1, details: "One\nTwo",
  capacity: 30, questions: [{ question: "Where?", answer: "Here" }], whatsapp_group_id: (await call("list_whatsapp_groups"))[0].id });
assert.equal(event.whatsapp_group_id, 1);
assert.equal(event.published, false, "a new event is a draft");
assert.equal(event.registration_open, false);
assert.match(event.google_address, /^Jabotinski/);
assert.equal(event.page, "/events/2099-01-12");
assert.equal((await send(event.page)).headers.get("location"), "/calendar", "a draft has no page");
const published = await call("update_event", { id: event.id, published: true });
assert.deepEqual(published, { ...event, published: true }, "only the field that was sent changes");
assert.match(await (await send(event.page)).text(), /מפגש &lt;b&gt;/);
const edited = await call("update_event", { id: event.id, capacity: null, event_time: "", questions: [], registration_open: true });
assert.deepEqual(edited, { ...published, capacity: null, event_time: null, questions: [], registration_open: true });
assert.equal((await call("update_event", { id: event.id, whatsapp_group_id: null })).whatsapp_group_id, null);
assert.equal((await call("update_event", { id: event.id, zoom_url: "https://zoom.us/j/1" })).zoom_url, "https://zoom.us/j/1");
assert.equal((await call("update_event", { id: event.id, title: "Z" })).zoom_url, "https://zoom.us/j/1", "the link stays with another change");
assert.ok((await call("update_event", { id: event.id, zoom_url: "https://evil.example/j/1" })).error);
assert.equal((await call("update_event", { id: event.id, zoom_url: "" })).zoom_url, "");
assert.ok((await call("update_event", { id: 99, title: "x" })).error);
assert.ok((await call("get_event", { id: 99 })).error);
const hall = await call("create_place", { name: "Hall" });
assert.equal((await call("update_place", { id: hall.id, map_url: "https://maps.app.goo.gl/hall" })).name, "Hall");
assert.ok((await call("update_place", { id: hall.id, map_url: "https://evil.example" })).error);
assert.equal((await call("list_places")).length, 2);
await call("get_event", { id: 1 });
assert.doesNotMatch(answers.join(), /Secret|0500000001|registered/, "no family data in any answer");
const log = db.prepare("SELECT action, target_id, admin_id FROM admin_audit WHERE id > ?").all(before);
assert.deepEqual(log.map(row => [row.action, row.target_id]), [["mcp.event.create", 2], ["mcp.event.update", 2], ["mcp.event.update", 2], ["mcp.event.update", 2], ["mcp.event.update", 2], ["mcp.event.update", 2], ["mcp.event.update", 2], ["mcp.location.create", 2], ["mcp.location.update", 2]]);
assert.ok(log.every(row => row.admin_id === "admin-1"));
assert.equal((await send("/mcp", { ...ping, headers: { ...ping.headers, Authorization: "Bearer " + access_token }, body: " ".repeat(513 * 1024) })).status, 413);

// The other apps register first. An app is only what its addresses say, and an unknown one is refused.
const register = redirect_uris => send("/oauth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_name: "Trust me", redirect_uris }) });
const google = "https://oauth-redirect.googleusercontent.com/r/";
for (const [id, address, extra] of [
  ["chatgpt", "https://chatgpt.com/connector/oauth/abc_1"], ["gemini", google + "user_bound_custom-mcp-1", google + "another-service"],
  ["grok", "https://grok.com/connectors-oauth-exchange-code/"], ["mistral", "https://callback.mistral.ai/v1/oauth"],
  ["perplexity", "https://www.perplexity.ai/rest/connections/oauth_callback"], ["cursor", "https://www.cursor.com/agents/mcp/oauth/callback", "cursor://anysphere.cursor-mcp/oauth/callback"],
  ["vscode", "https://vscode.dev/redirect"], ["computer", "http://localhost:7777/oauth/callback"], ["computer", "http://127.0.0.1:5000/callback"],
]) {
  const answer = await register([address, extra].filter(Boolean));
  assert.equal(answer.status, 201, address);
  const app = await answer.json();
  assert.equal(app.client_id, id);
  assert.notEqual(app.client_name, "Trust me");
  assert.deepEqual(app.redirect_uris, [address], "only known addresses are accepted");
  const connected = { client_id: id, redirect_uri: address };
  const got = await (await trade(await approve(connected), connected)).json();
  assert.equal((await open(got.access_token)).status, 200, id);
  const next = await (await renew(got.refresh_token, { client_id: id })).json();
  assert.equal(next.refresh_token === got.refresh_token, id === "gemini", "only Gemini keeps its refresh token");
  assert.equal((await open(got.access_token)).status, 401);
  assert.equal((await open(next.access_token)).status, 200);
}
for (const bad of [["https://evil.example/callback"], ["https://chatgpt.com.evil.example/connector/oauth/a"], [google + "another-service"], ["https://claude.ai@evil.example/api/mcp/auth_callback"],
  ["http://localhost.evil.example/callback"], ["http://localhost:80@evil.example/callback"], ["javascript:alert(1)"], [], [1], "x"]) assert.equal((await register(bad)).status, 400, String(bad));
assert.equal((await send("/oauth/register", { method: "POST", body: "{" })).status, 400);
assert.equal((await send("/oauth/register")).status, 405);
assert.equal((await connectPage({ ...ask, client_id: "gemini" })).status, 400, "an app cannot use the address of another");
assert.equal((await connectPage({ ...ask, client_id: "https://chatgpt.com/oauth/client.json", redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" })).status, 200);

// A personal key: shown once, stored as a hash, for the same tools, and it stops with its admin or its row.
assert.equal((await post("/admin/connections", { name: "MiniMax" }, {})).status, 401);
assert.equal((await post("/admin/connections", { name: "MiniMax" }, cookie("stranger"))).status, 403);
assert.equal((await post("/admin/connections", { name: "MiniMax" }, { ...cookie("good"), Origin: "https://evil.example" })).status, 403);
assert.equal((await post("/admin/connections", { name: " " })).status, 400);
const keyPage = await (await post("/admin/connections", { name: "MiniMax <b>" })).text();
const key = keyPage.match(/data-copy="(school_[\w-]{43})"/)[1];
assert.doesNotMatch(keyPage, /MiniMax <b>/);
assert.equal((await open(key)).status, 200);
assert.equal((await open(key, { ...env, ADMIN_USERS: "" })).status, 401);
assert.equal((await renew(key, { client_id: "key:MiniMax <b>" })).status, 400);
assert.ok(!JSON.stringify(db.prepare("SELECT * FROM mcp_connections").all()).includes(key.slice(7)));
assert.ok(!(await (await send("/admin/connections", { headers: cookie("good") })).text()).includes(key));
db.exec("UPDATE mcp_connections SET access_expires = 1, refresh_expires = 1 WHERE client_id LIKE 'key:%'");
assert.equal((await open(key)).status, 401, "a key ends after a year");
assert.equal(db.prepare("SELECT count(*) n FROM admin_audit WHERE action = 'mcp.key'").get().n, 1);

// The admin sees the connections and can end one.
const list = await (await send("/admin/connections", { headers: cookie("good") })).text();
assert.ok(list.includes(`data-copy="${origin}/mcp"`));
assert.match(list, /Claude Code/);
for (const app of ["ChatGPT", "Gemini", "MiniMax", "Grok", "Mistral", "Perplexity"]) assert.match(list, new RegExp(`<strong>${app}<`));
assert.doesNotMatch(list, / style=|undefined/);
const last = db.prepare("SELECT id FROM mcp_connections WHERE access_hash = ?").get(createHash("sha256").update(access_token).digest("base64url")).id;
assert.equal((await post(`/admin/connections/${last}/delete`, {})).status, 400);
assert.equal((await post(`/admin/connections/${last}/delete`, { confirm: "yes" })).status, 303);
assert.equal((await open(access_token)).status, 401);
assert.equal((await open(terminalTokens.access_token)).status, 200, "the other connection stays");

// Before the migration has run, the site works and only the connection is unavailable.
const early = { ...env, DB: { ...env.DB, prepare: sql => {
  if (sql.includes("mcp_connections")) throw new Error("no such table: mcp_connections");
  return statement(sql);
} } };
assert.equal((await send("/calendar", {}, early)).status, 200);
assert.equal((await send("/mcp", ping, early)).status, 401);
assert.equal((await open(access_token, early)).status, 503);
assert.equal((await trade("x".repeat(43), {}, early)).status, 503);
console.log("MCP checks passed");
