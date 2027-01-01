// What each person may do, in the admin and through the MCP server: every address and every tool, at every level.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { guides } from "./mcp-apps.mjs";
import worker from "./worker.mjs";

const db = new DatabaseSync(":memory:");
const files = readdirSync("migrations").sort();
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
const env = {
  SITE_ORIGIN: origin, AUTH_URL: "https://auth.example.org", AUTH_PROJECT_ID: "school", ADMIN_USERS: "owner", SCHOOL_PAGES: "on",
  PUBLIC_RATE: { limit: () => ({ success: true }) },
  DB: { prepare: statement, batch: statements => statements.map(s => s.run()) },
};
// An access token in this test is the id of its account.
globalThis.fetch = async (address, init) => Response.json({ success: true, data: { id: init.headers.authorization.slice(7), email: "p@example.org" } });

const get = (path, id) => worker.fetch(new Request(origin + path, { headers: { Cookie: "__Host-admin_access=" + id } }), env, {});
const post = (path, body = {}, id = "owner") => worker.fetch(new Request(origin + path, {
  method: "POST", headers: { Origin: origin, Cookie: "__Host-admin_access=" + id }, body: new URLSearchParams(body) }), env, {});
const count = table => db.prepare(`SELECT count(*) n FROM ${table}`).get().n;

// A member from before the permissions keeps everything, before and after the migration.
for (const file of files.filter(name => name < "0015")) db.exec(readFileSync("migrations/" + file, "utf8"));
db.exec("INSERT INTO admin_members (account_id, email, added_by) VALUES ('early', 'early@example.org', 'owner')");
assert.equal((await get("/admin/interest", "early")).status, 200);
for (const file of files.filter(name => name >= "0015")) db.exec(readFileSync("migrations/" + file, "utf8"));
for (const path of ["/admin", "/admin/interest", "/admin/pages", "/admin/team", "/admin/connections"]) assert.equal((await get(path, "early")).status, 200, path);
assert.equal((await get("/admin/members", "early")).status, 403, "only owners manage people");

db.exec(`INSERT INTO team_members (id, name, role, about, images, part, published, position) VALUES (90, 'Dana', '', '', '[]', 'middle', 0, 90)`);
db.exec("INSERT INTO event_registrations (event_id, contact_key, parent, phone, guests, notice_version) VALUES (1, 'k', 'Secret Family', '0500000001', 2, 'v')");
const add = (id, permissions) => db.prepare("INSERT INTO admin_members (account_id, email, added_by, permissions) VALUES (?, ?, 'owner', ?)").run(id, id + "@example.org", permissions);
const names = ["events", "pages", "team"];
for (const area of names) for (const level of ["view", "edit"]) add(`${area}-${level}`, JSON.stringify({ [area]: level, ai: true }));
add("broken", "{");
add("odd", JSON.stringify({ events: "owner", family: "edit", people: "edit", full: "yes", ai: 1 }));

// Every address of the admin with the area it belongs to.
const page = db.prepare("SELECT id FROM pages WHERE slug = 'community'").get().id;
const reads = {
  events: ["/admin", "/admin/events/1", "/admin/locations", "/admin/locations/1", "/admin/groups", "/admin/groups/1", "/admin/schools", "/admin/schools/1", "/admin/links", "/admin/links/qr.png"],
  pages: ["/admin/pages", "/admin/pages/" + page, `/admin/pages/${page}/preview`],
  team: ["/admin/team", "/admin/team/90"],
  family: ["/admin/reports", "/admin/reports/events/1", "/admin/reports/events/1.csv", ...["interest", "updates", "parents", "teachers"].flatMap(name => [`/admin/${name}`, `/admin/${name}.csv`])],
  people: ["/admin/members"],
};
const forms = { events: ["/admin/events/new", "/admin/locations/new", "/admin/groups/new", "/admin/schools/new"], pages: ["/admin/pages/new"], team: ["/admin/team/new"] };
const writes = {
  events: ["/admin/events", "/admin/events/1", "/admin/events/1/delete", "/admin/events/1/images/logo", "/admin/events/1/images/logo/delete", "/admin/locations", "/admin/locations/1",
    "/admin/locations/1/delete", "/admin/groups", "/admin/groups/1", "/admin/groups/1/delete", "/admin/schools", "/admin/schools/2", "/admin/schools/2/delete"],
  pages: ["/admin/pages", "/admin/pages/images", `/admin/pages/${page}`, `/admin/pages/${page}/move`, `/admin/pages/${page}/delete`],
  team: ["/admin/team", "/admin/team/images", "/admin/team/90", "/admin/team/90/move", "/admin/team/90/delete"],
  family: ["/admin/events/1/registrations/1/delete"],
  people: ["/admin/members", "/admin/members/early/permissions", "/admin/members/early/remove", "/admin/members/early/add", "/admin/members/early/link"],
};
const before = count("admin_audit");
for (const mine of names) for (const level of ["view", "edit"]) {
  const id = `${mine}-${level}`;
  for (const [area, paths] of Object.entries(reads)) for (const path of paths) {
    const { status, headers } = await get(path, id);
    if (path === "/admin" && area !== mine) assert.match(headers.get("location"), new RegExp("^/admin/" + mine), "the admin starts at an open page");
    else assert.equal(status, area === mine ? 200 : 403, `${id} reads ${path}`);
  }
  for (const [area, paths] of Object.entries(forms)) for (const path of paths) assert.equal((await get(path, id)).status, area === mine && level === "edit" ? 200 : 403, `${id} opens ${path}`);
  // What is allowed is only counted as not refused here. The other tests check what it does.
  for (const [area, paths] of Object.entries(writes)) for (const path of paths) if (area !== mine || level === "view") assert.equal((await post(path, { confirm: "yes" }, id)).status, 403, `${id} writes ${path}`);
}
assert.equal(count("admin_audit"), before, "a refused change does nothing");
for (const mine of names) assert.notEqual((await post(writes[mine][0], {}, mine + "-edit")).status, 403);
for (const id of ["broken", "odd"]) {
  for (const path of [...Object.values(reads).flat().filter(path => path !== "/admin"), "/admin/connections"]) assert.equal((await get(path, id)).status, 403, `${id} ${path}`);
  assert.equal((await get("/admin", id)).headers.get("location"), "/admin/help");
}
for (const path of ["/admin/nothing", "/admin/constructor", "/admin/events-x", "/admin/__proto__"]) assert.equal((await get(path, "owner")).status, 404, path);

// Somebody who edits events sees no family, and somebody who only looks gets no working form.
const eventHtml = await (await get("/admin/events/1", "events-edit")).text();
assert.doesNotMatch(eventHtml, /Secret|0500000001|\/admin\/reports|registrations/);
assert.doesNotMatch(eventHtml, /class="page view-only"/);
assert.match(await (await get("/admin/events/1", "owner")).text(), /Secret Family/);
assert.match(await (await get("/admin/events/1", "events-view")).text(), /class="page view-only"/);

// The search and the guides hold only what is open to the person, and nothing about families.
const search = await (await get("/admin/search", "team-view")).text();
assert.match(search, /\/admin\/team\/90/);
assert.doesNotMatch(search, /\/admin\/(events|pages|reports|members|locations)|team\/new/);
const all = await (await get("/admin/search", "owner")).text();
for (const path of ["/admin/events/1", "/admin/events/new", "/admin/pages/" + page, "/admin/reports", "/admin/members", "/admin/help#invite"]) assert.ok(all.includes(`href="${path}"`), path);
assert.doesNotMatch(all, /Secret|0500000001/);
assert.doesNotMatch(await (await get("/admin/help", "team-edit")).text(), /id="(invite|event|report)"/);
const help = await (await get("/admin/help", "owner")).text();
for (const [, id] of all.matchAll(/href="\/admin\/help#([\w-]+)"/g)) assert.match(help, new RegExp(`id="${id}"`), "a guide in the search exists");
for (const { logo } of guides(origin)) assert.ok(existsSync(`static/images/app-${logo}.svg`), logo);

// An app gets the tools of its person, and a change of permissions reaches it at once.
const keyOf = async id => (await (await post("/admin/connections", { name: "App" }, id)).text()).match(/data-copy="(school_[\w-]{43})"/)?.[1];
const rpc = async (key, method, params = {}) => {
  const response = await worker.fetch(new Request(origin + "/mcp", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), env, {});
  if (response.status !== 200) return response.status;
  const text = await response.text();
  return JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text);
};
const tools = async key => (await rpc(key, "tools/list")).result.tools.map(tool => tool.name);
const call = async (key, name, args = {}) => {
  const answer = await rpc(key, "tools/call", { name, arguments: args });
  return answer.error || answer.result.isError ? null : JSON.parse(answer.result.content[0].text);
};
const views = { events: ["list_events", "get_event", "list_places", "list_whatsapp_groups"], pages: ["list_pages", "get_page"], team: ["list_team"] };
const edits = { events: ["create_event", "update_event", "create_place", "update_place", "create_whatsapp_group", "update_whatsapp_group"], pages: ["update_page"], team: ["create_team_member", "update_team_member"] };
const keys = {};
for (const area of names) for (const level of ["view", "edit"]) {
  const id = `${area}-${level}`;
  keys[id] = await keyOf(id);
  assert.deepEqual((await tools(keys[id])).sort(), [...views[area], ...(level === "edit" ? edits[area] : [])].sort(), id);
}
const ownerKey = await keyOf("owner");
assert.deepEqual((await tools(ownerKey)).sort(), [...Object.values(views), ...Object.values(edits)].flat().sort(), "no tool about families, also for an owner");
assert.equal(await call(keys["team-view"], "update_team_member", { id: 90, name: "X" }), null);
assert.equal(await call(keys["team-edit"], "list_events"), null);
assert.equal(await keyOf("broken"), undefined);

// The new tools: text changes, and photos, order and the rest stay.
const saved = () => db.prepare("SELECT * FROM pages WHERE id = ?").get(page);
db.prepare("UPDATE pages SET images = ?, sections = ? WHERE id = ?").run(JSON.stringify([{ url: "/page-images/0123456789abcdef.jpg", alt: "Top" }]),
  JSON.stringify([{ title: "One", kind: "text", text: "First", images: [{ url: "/page-images/fedcba9876543210.jpg", alt: "a | b" }] }, { title: "Two", kind: "questions", text: "Q | A", images: [] }]), page);
const old = saved();
const changed = await call(keys["pages-edit"], "update_page", { id: page, intro: "New intro", sections: [{ number: 1, text: "Better" }] });
assert.equal(changed.intro, "New intro");
assert.deepEqual(changed.sections.map(({ title, text, images }) => [title, text, images]), [["One", "Better", 1], ["Two", "Q | A", 0]]);
const next = saved();
for (const field of ["slug", "menu", "title", "images", "published", "position"]) assert.equal(next[field], old[field], field);
assert.deepEqual(JSON.parse(next.sections)[0].images, [{ url: "/page-images/fedcba9876543210.jpg", alt: "a | b" }]);
assert.equal(await call(keys["pages-edit"], "update_page", { id: page, sections: [{ number: 3, text: "x" }] }), null);
assert.equal(await call(keys["pages-edit"], "update_page", { id: page, title: "" }), null);
assert.equal(await call(keys["pages-edit"], "update_page", { id: page, slug: "x" }), null);
const person = await call(keys["team-edit"], "create_team_member", { name: "נועה", part: "both" });
assert.equal(person.published, false, "a new person is a draft");
assert.deepEqual(await call(keys["team-edit"], "update_team_member", { id: person.id, role: "מורה", published: true }), { ...person, role: "מורה", published: true });
const invite = "https://chat.whatsapp.com/ABCDEFGHIJKLMNOP";
const group = await call(keys["events-edit"], "create_whatsapp_group", { name: "Group", url: invite });
assert.equal((await call(keys["events-edit"], "update_whatsapp_group", { id: group.id, name: "Other" })).url, invite);
assert.equal(await call(keys["events-edit"], "update_whatsapp_group", { id: group.id, url: "https://evil.example" }), null);
assert.deepEqual(db.prepare("SELECT action FROM admin_audit WHERE action LIKE 'mcp.%' AND action NOT LIKE 'mcp.key' ORDER BY id").all().map(row => row.action),
  ["mcp.page.update", "mcp.team.create", "mcp.team.update", "mcp.group.create", "mcp.group.update"]);

// People see and end only their own apps, and an owner those of everybody.
const connection = id => db.prepare("SELECT id FROM mcp_connections WHERE admin_id = ?").get(id)?.id;
assert.equal((await post(`/admin/connections/${connection("owner")}/delete`, { confirm: "yes" }, "team-edit")).status, 404);
assert.equal(await call(ownerKey, "list_team").then(Array.isArray), true);
assert.ok(!(await (await get("/admin/connections", "team-edit")).text()).includes(`/connections/${connection("owner")}/delete`));
assert.ok((await (await get("/admin/connections", "owner")).text()).includes(`/connections/${connection("team-edit")}/delete`));
assert.equal((await post(`/admin/connections/${connection("events-view")}/delete`, { confirm: "yes" })).status, 303);
assert.equal(await rpc(keys["events-view"], "tools/list"), 401);

// The owner changes permissions.
const change = (id, body) => post(`/admin/members/${id}/permissions`, body);
assert.equal((await change("team-edit", { team: "view", ai: "1" })).status, 303);
assert.deepEqual(await tools(keys["team-edit"]), ["list_team"], "a connected app has the new permissions at once");
assert.equal((await post("/admin/team/90", { name: "x", part: "both" }, "team-edit")).status, 403);
assert.equal((await change("team-edit", { ai: "1" })).status, 400, "somebody without any area has to be removed instead");
assert.equal((await change("team-edit", { team: "owner" })).status, 400);
assert.equal((await change("nobody", { team: "view" })).status, 404);
assert.equal((await change("owner", { team: "view" })).status, 404, "an owner cannot be limited here");
assert.equal((await change("team-edit", { team: "edit" })).status, 303);
assert.equal(await rpc(keys["team-edit"], "tools/list"), 401, "without AI the apps stop");
assert.equal(connection("team-edit"), undefined);
assert.equal((await get("/admin/team", "team-edit")).status, 200, "and the admin stays");
assert.equal((await get("/admin/connections", "team-edit")).status, 403);
assert.equal((await change("team-edit", { team: "edit", ai: "1" })).status, 303);
assert.equal(await rpc(keys["team-edit"], "tools/list"), 401, "an old key does not come back");
assert.equal((await change("team-edit", { full: "1" })).status, 303);
assert.equal((await get("/admin/interest", "team-edit")).status, 200);
assert.equal((await get("/admin/members", "team-edit")).status, 403, "a full admin does not manage people");
assert.equal(db.prepare("SELECT count(*) n FROM admin_audit WHERE action = 'member.permissions'").get().n, 4);

// The skill for AI apps: the zip holds the same file, it names only tools that exist, and both pages offer it.
const skill = readFileSync("static/downloads/hertzel-site/SKILL.md", "utf8");
assert.ok(readFileSync("static/downloads/hertzel-site.zip").includes(skill), "after a change: cd static/downloads && zip -0 -X hertzel-site.zip hertzel-site/SKILL.md");
assert.match(skill, /^---\nname: hertzel-site\ndescription: .{50,1024}\n---\n/);
for (const [, name] of skill.matchAll(/`((?:list|get|create|update)_\w+)`/g)) assert.ok([...Object.values(views), ...Object.values(edits)].flat().includes(name), name);
assert.match(await (await get("/admin/connections", "events-view")).text(), /downloads\/hertzel-site\.zip/);
assert.match(await (await get("/admin/help", "events-view")).text(), /id="skill"/);

// Managers: chosen by an owner only, and nobody but an owner changes them, not even themselves.
db.prepare("DELETE FROM admin_audit WHERE action = 'member.permissions'").run();
assert.equal((await change("early", { people: "1", ai: "1" })).status, 303);
assert.equal((await get("/admin/interest", "early")).status, 200, "a manager has full access");
const managed = await get("/admin/members", "early");
assert.equal(managed.status, 200);
const managedHtml = await managed.text();
assert.doesNotMatch(managedHtml, /name="people"|members\/early\//);
assert.match(await (await get("/admin/members", "owner")).text(), /name="people"/);
const saves = (id, body, by) => post(`/admin/members/${id}/permissions`, body, by);
const row = id => db.prepare("SELECT permissions FROM admin_members WHERE account_id = ?").get(id)?.permissions;
assert.equal((await saves("team-view", { events: "view" }, "early")).status, 303, "a manager changes others");
const kept = row("early");
assert.equal((await saves("team-view", { people: "1" }, "early")).status, 403);
assert.equal((await saves("early", { full: "1" }, "early")).status, 403);
assert.equal((await post("/admin/members/early/remove", { confirm: "yes" }, "early")).status, 403);
assert.equal((await change("pages-view", { people: "1" })).status, 303);
assert.equal((await saves("pages-view", { pages: "view" }, "early")).status, 403, "a manager does not change another one");
assert.equal((await post("/admin/members/pages-view/remove", { confirm: "yes" }, "early")).status, 403);
assert.equal((await post("/admin/members/stranger/add", { confirm: "yes", people: "1" }, "early")).status, 403);
assert.equal((await saves("owner", { team: "view" }, "early")).status, 404);
assert.equal(row("early"), kept);
assert.equal(JSON.parse(row("team-view")).people, false);
assert.deepEqual((await tools(await keyOf("early"))).sort(), [...Object.values(views), ...Object.values(edits)].flat().sort(), "no tool about people");
assert.equal((await change("early", { full: "1", ai: "1" })).status, 303);
assert.equal((await get("/admin/members", "early")).status, 403, "and the owner takes it back");
assert.doesNotMatch(await (await get("/admin/help", "pages-view")).text(), /id="manager"/);
assert.deepEqual(db.prepare("SELECT action FROM admin_audit WHERE action LIKE 'member.%' ORDER BY id").all().map(one => one.action),
  ["member.manager", "member.permissions", "member.manager", "member.permissions"]);
console.log("Permission checks passed");
