// The pages of the elementary school: on the site, in the admin, and absent where the switch is off.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import worker from "./worker.mjs";

const db = new DatabaseSync(":memory:");
for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8"));
const statement = sql => ({ bind: (...args) => ({
  run: () => { const { changes, lastInsertRowid } = db.prepare(sql).run(...args); return { meta: { changes, last_row_id: lastInsertRowid } }; },
  all: () => ({ results: db.prepare(sql).all(...args) }),
  first: () => db.prepare(sql).get(...args) ?? null,
}) });
const origin = "https://example.org";
const files = new Map();
const off = {
  SITE_ORIGIN: origin, AUTH_URL: "https://auth.example.org", AUTH_PROJECT_ID: "school", ADMIN_USERS: "admin-1",
  DB: { prepare: statement, batch: statements => statements.map(s => s.run()) },
  IMAGES: {
    put: async (key, bytes) => { files.set(key, Buffer.from(bytes)); },
    get: async key => files.has(key) ? { body: files.get(key), size: files.get(key).length } : null,
    delete: async keys => { for (const key of keys) files.delete(key); },
  },
};
const env = { ...off, SCHOOL_PAGES: "on" };
const users = { good: { id: "admin-1", email: "admin@example.org" }, stranger: { id: "other", email: "s@example.org" } };
globalThis.fetch = async (address, init = {}) => {
  const user = users[init.headers?.authorization?.slice(7)];
  return Response.json({ success: Boolean(user), data: user }, { status: user ? 200 : 401 });
};
const cookie = name => name ? { Cookie: "__Host-admin_access=" + name } : {};
const get = (path, name, environment = env) => worker.fetch(new Request(origin + path, { headers: cookie(name) }), environment, {});
const html = async (path, name, environment) => (await get(path, name, environment)).text();
const post = (path, body, { name = "good", from = origin, type, environment = env } = {}) => worker.fetch(new Request(origin + path, {
  method: "POST", headers: { Origin: from, ...cookie(name), ...(type && { "Content-Type": type }) }, body: type ? body : new URLSearchParams(body),
}), environment, {});

// Off: nothing of it shows, and not one request reads the table.
const blind = { ...off, DB: { ...off.DB, prepare: sql => { assert.doesNotMatch(sql, /\bpages\b/); return statement(sql); } } };
for (const path of ["/school", "/school/day", "/day.html", "/admin/pages", "/admin/pages/new"]) assert.equal((await get(path, "good", blind)).status, 404, path);
for (const path of ["/", "/faculty", "/calendar", "/missing", "/sitemap.xml", "/admin"]) assert.doesNotMatch(await html(path, "good", blind), /\/school["/<]|SCHOOL_|TEAM_|team-switch|admin\/pages/, path);
assert.equal((await post("/admin/pages", { title: "x", menu: "x", slug: "x" }, { environment: blind })).status, 404);

// On: every page of the earlier site opens, with its photos, and the earlier addresses lead to it.
const pages = db.prepare("SELECT slug, menu FROM pages ORDER BY position").all();
assert.equal(pages.length, 8);
for (const { slug } of pages.filter(({ slug }) => !["team", "community", "democratic-education"].includes(slug))) {
  const path = slug ? "/school/" + slug : "/school";
  const response = await get(path);
  assert.equal(response.status, 200, path);
  const body = await response.text();
  assert.doesNotMatch(body, /\{\{[A-Z_]+\}\}|ליבה|wixstatic|\]\(/, path);
  for (const tag of ["<title>", 'name="description"', 'property="og:title"', 'property="og:description"', 'property="og:url"']) assert.ok(body.includes(tag), path + tag);
  for (const [, file] of body.matchAll(/src="\/images\/([^"]+)"/g)) assert.ok(existsSync("static/images/" + file), file);
  for (const [, to] of body.matchAll(/href="(\/school[^"?.#]*)"/g)) assert.equal((await get(to)).status, ["/school/community", "/school/democratic-education"].includes(to) ? 301 : 200, to);
  // Their menu and the footer lead to all of them, and not to the two that joined other pages.
  assert.doesNotMatch(body, /\/school\/team|href="\/community">הקהילה הדמוקרטית/, path);
  const menu = body.match(/<nav class="page-menu"[^]*?<\/nav>/)[0];
  assert.deepEqual([...menu.matchAll(/href="([^"]+)"/g)].map(match => match[1]),
    ["/school", "/school/day", "/school/faq", "/school/join", "/school/contact"]);
  assert.ok(body.slice(body.indexOf("footer-school")).includes('href="/school/faq"'), path);
  assert.equal((await get(`/${slug || "index"}.html`)).headers.get("location"), path);
}
assert.equal((await get("/school/day/")).headers.get("location"), "/school/day");
for (const path of ["/school/none", "/school/day/x", "/none.html"]) assert.equal((await get(path)).status, 404, path);
const home = await html("/");
assert.ok(home.indexOf('href="/slides"') < home.indexOf('href="/school"'), "the pages of the חטיבה come first");
assert.match(home, /footer-school/);
assert.match(await html("/missing"), /href="\/school"/);
assert.match(await html("/sitemap.xml"), /\/school\/day</);

// One team page: everybody is in it once, marked with the part of the switch that shows them.
const faculty = await html("/faculty");
assert.match(faculty, /<a id="middle" href="#middle">חטיבה<\/a><a id="pre" href="#pre">יסודי<\/a>/);
assert.match(faculty, /<article data-part="both"><img[^>]+><h3>ארי נירון<\/h3><p>מנהל בית הספר<\/p>/);
assert.match(faculty, /<script src="\/team\.js\?v=\w+"><\/script>/);
assert.equal(faculty.split('id="teachers-form"').length, 2);
for (const part of ["middle", "elementary"]) assert.match(faculty, new RegExp(`<span data-part="${part}">רוצים ללמד`));
assert.doesNotMatch(await html("/school/day"), /team-switch|TEAM_SWITCH|teachers-form|TEACHER_FORM/);
// While the pages of the יסודי are off, only the team of the חטיבה shows.
db.exec("INSERT INTO team_members (name, part, published) VALUES ('Pre', 'elementary', 1), ('Hidden', 'both', 0)");
assert.match(await html("/faculty"), /<article data-part="elementary"><h3>Pre<\/h3><\/article>/);
assert.doesNotMatch(await html("/faculty"), /Hidden/);
assert.doesNotMatch(await html("/faculty", "", blind), /<h3>Pre|data-part="elementary"/);
assert.match(await html("/faculty", "", blind), /ארי נירון/);
db.exec("DELETE FROM team_members WHERE name IN ('Pre', 'Hidden')");
// Before the migration has run the page works without the people.
const early = { ...env, DB: { ...env.DB, prepare: sql => { if (/team_members/.test(sql)) throw new Error("no such table: team_members"); return statement(sql); } } };
assert.match(await html("/faculty", "", early), /הרכב הצוות עדיין לא נקבע/);

// The community page: the text from the admin, then the form for parents, which stays when the text is a draft.
const community = await html("/community");
assert.ok(community.indexOf("שלושה שותפים, קהילה אחת") < community.indexOf("החוקה שלנו") && community.indexOf("החוקה שלנו") < community.indexOf('id="parents-form"'));
assert.equal(community.split("<h1").length, 2);
db.exec("UPDATE pages SET published = 0 WHERE slug = 'community'");
assert.doesNotMatch(await html("/community"), /שלושה שותפים|\{\{/);
assert.match(await html("/community"), /<h1>הקהילה<\/h1>[^]*id="parents-form"/);
db.exec("UPDATE pages SET published = 1 WHERE slug = 'community'");
assert.equal((await html("/sitemap.xml")).split("/community<").length, 2);

// The pedagogy page ends with the page about democratic education, whose questions join its own.
assert.equal((await get("/school/democratic-education")).headers.get("location"), "/pedagogy#democratic-education");
assert.equal((await get("/democratic-education.html")).headers.get("location"), "/pedagogy#democratic-education");
db.prepare("UPDATE pages SET sections = ? WHERE slug = 'democratic-education'").run(JSON.stringify([
  { title: "Line", kind: "timeline", text: "1921 | One", images: [] }, { title: "Asked", kind: "questions", text: "Why? | <b>", images: [] }]));
const pedagogy = await html("/pedagogy");
assert.ok(pedagogy.indexOf('id="school-day"') < pedagogy.indexOf('id="democratic-education"') && pedagogy.indexOf('class="page-timeline"') < pedagogy.indexOf("<summary>Why?</summary><p>&lt;b&gt;</p>"));
assert.ok(pedagogy.indexOf("עוד שאלות") < pedagogy.indexOf("<summary>Why?"));
assert.doesNotMatch(pedagogy, /יחידות לימוד|id="units"|\{\{|>Asked</);
assert.equal(pedagogy.split("<h1").length, 2);
assert.equal((await html("/sitemap.xml")).split("/pedagogy<").length, 2);
const alone = await html("/pedagogy", "", blind);
assert.doesNotMatch(alone, /from-school|\{\{/);
assert.match(alone, /עוד שאלות/);

// A database without the table leaves the rest of the site working.
const old = { ...env, DB: { ...env.DB, prepare: sql => { if (/\bpages\b/.test(sql)) throw new Error("no such table: pages"); return statement(sql); } } };
assert.equal((await get("/", "", old)).status, 200);
assert.equal((await get("/school", "", old)).status, 404);

// Only an admin gets in, and only from the site itself.
for (const path of ["/admin/pages", "/admin/pages/new", "/admin/pages/1", "/admin/pages/1/preview"]) {
  assert.equal((await get(path)).status, 401);
  assert.equal((await get(path, "stranger")).status, 403);
  assert.equal((await get(path, "good")).status, 200, path);
}
const draft = { title: "כותרת <b>", menu: "חדש", slug: "new-page", intro: "פתיחה", images: "" };
assert.equal((await post("/admin/pages", draft, { name: "stranger" })).status, 403);
assert.equal((await post("/admin/pages", draft, { from: "https://evil.example" })).status, 403);

// Photos: only JPEG and PNG, by their bytes.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
assert.equal((await post("/admin/pages/images", "<svg/>", { type: "image/png" })).status, 400);
assert.equal((await post("/admin/pages/images", png, { type: "image/png", name: "stranger" })).status, 403);
const { url } = await (await post("/admin/pages/images", png, { type: "image/png" })).json();
assert.match(url, /^\/page-images\/[0-9a-f]{16}\.png$/);
assert.equal((await get(url)).headers.get("content-type"), "image/png");
assert.equal((await get(url.replace(/.{5}\.png/, "00000.png"))).status, 404);

// A draft stays off the site and shows in the preview. Text cannot add markup or a link that runs something.
const text = "<script>x</script>\n\n- אחד\n- שניים\n\nשם | ערך [רע](javascript:alert(1)) [טוב](https://a.example/?a=1&b=2)\n\n[כפתור](/school/day)\n[רע](//evil.example)";
const filled = { ...draft, section_title: "חלק", section_kind: "text", section_text: text, section_images: url + ' | "תיאור"' };
const saved = (await post("/admin/pages", filled)).headers.get("location");
assert.match(saved, /^\/admin\/pages\/9\?saved=1$/);
assert.equal((await get("/school/new-page")).status, 404);
assert.doesNotMatch(await html("/school"), /new-page/);
const preview = await html("/admin/pages/9/preview", "good");
assert.match(preview, /כותרת &lt;b&gt;/);
assert.match(preview, /&lt;script&gt;x/);
assert.match(preview, /<li>אחד<\/li><li>שניים<\/li>/);
assert.match(preview, /<dt>שם<\/dt>/);
assert.match(preview, /href="https:\/\/a\.example\/\?a=1&amp;b=2">טוב/);
assert.match(preview, /class="button" href="\/school\/day"/);
assert.doesNotMatch(preview, /href="(javascript|\/\/)/);
const { renderPage } = await import("./pages.mjs");
assert.match(renderPage({ slug: "x", menu: "x", title: "x", intro: "", images: [], sections: [{ title: "", kind: "timeline", text: "1921 | <b>", images: [] }] }, [], { origin, robots: "" }),
  /<ol class="page-timeline"><li><strong>1921<\/strong><span>&lt;b&gt;<\/span><\/li><\/ol>/);
assert.match(preview, /alt="&quot;תיאור&quot;"/);

// What is wrong comes back with what was typed.
for (const wrong of [{ slug: "Bad slug" }, { slug: "day" }, { slug: "" }, { title: "" }, { menu: "" }, { images: "https://evil.example/a.jpg" }, { section_kind: "other" }, { section_text: "x".repeat(8001) }]) {
  const answer = await post("/admin/pages/9", { ...filled, ...wrong });
  assert.equal(answer.status, 400, JSON.stringify(wrong).slice(0, 60));
  assert.match(await answer.text(), /role="alert"/);
}
await post("/admin/pages/9", { ...filled, published: "1" });
assert.equal((await get("/school/new-page")).status, 200);
assert.match(await html("/"), /new-page/);

// The order of the menu. The first page of the area stays first and cannot be deleted.
const order = () => db.prepare("SELECT slug FROM pages ORDER BY position").all().map(row => row.slug);
await post("/admin/pages/9/move", { step: "-1" });
assert.deepEqual(order().slice(-2), ["new-page", "contact"]);
await post("/admin/pages/2/move", { step: "-1" });
assert.equal(order()[0], "");
await post("/admin/pages/1/delete", { confirm: "yes" });
assert.equal(db.prepare("SELECT count(*) n FROM pages").get().n, 9);
await post("/admin/pages/1", { title: "ראשי", menu: "בית הספר היסודי", slug: "moved", intro: "", images: "", published: "1" });
assert.equal((await get("/school")).status, 200, "the first page keeps its address");

// Deleting needs the tick, and takes along a photo that no other page shows.
assert.equal((await post("/admin/pages/9/delete", {})).status, 400);
await post("/admin/pages/9/delete", { confirm: "yes" });
assert.equal((await get("/school/new-page")).status, 404);
assert.equal((await get(url)).status, 404);
// The community page keeps its address, and the earlier team page is no longer in the admin.
const [{ id: communityId }, { id: teamId }] = ["community", "team"].map(slug => db.prepare("SELECT id FROM pages WHERE slug = ?").get(slug));
await post(`/admin/pages/${communityId}`, { title: "כותרת חדשה", menu: "הקהילה", slug: "moved", intro: "", images: "", published: "1" });
assert.match(await html("/community"), /<h1>כותרת חדשה<\/h1>/);
assert.equal((await get(`/admin/pages/${teamId}`, "good")).status, 404);
assert.doesNotMatch(await html("/admin/pages", "good"), /school\/team/);

// The team in the admin: only an admin, only from the site, and what is wrong comes back.
for (const path of ["/admin/team", "/admin/team/new", "/admin/team/1"]) {
  assert.equal((await get(path)).status, 401);
  assert.equal((await get(path, "stranger")).status, 403);
  assert.equal((await get(path, "good")).status, 200, path);
}
const photo = (await (await post("/admin/team/images", png, { type: "image/png" })).json()).url;
const person = { name: "נועה <b>", role: "מורה", about: "שורה\n[רע](javascript:alert(1))", part: "elementary", images: photo + " | נועה", published: "1" };
assert.equal((await post("/admin/team", person, { name: "stranger" })).status, 403);
assert.equal((await post("/admin/team", person, { from: "https://evil.example" })).status, 403);
for (const wrong of [{ name: "" }, { part: "" }, { part: "other" }, { role: "x".repeat(121) }, { about: "x".repeat(601) }, { images: "https://evil.example/a.jpg" }]) {
  const answer = await post("/admin/team", { ...person, ...wrong });
  assert.equal(answer.status, 400, JSON.stringify(wrong).slice(0, 60));
  assert.match(await answer.text(), /role="alert"/);
}
const member = (await post("/admin/team", person)).headers.get("location").split("?")[0];
assert.match(member, /^\/admin\/team\/\d+$/);
const withPerson = await html("/faculty");
assert.ok(withPerson.includes(`<article data-part="elementary"><img src="${photo}" alt="נועה"`));
assert.match(withPerson, /<h3>נועה &lt;b&gt;<\/h3><p>מורה<\/p>/);
assert.doesNotMatch(withPerson, /href="javascript/);
await post(member + "/move", { step: "-1" });
assert.deepEqual(db.prepare("SELECT name FROM team_members ORDER BY position").all().map(row => row.name), ["נועה <b>", "ארי נירון"]);
// A photo that a page shows too stays until neither shows it.
await post(`/admin/pages/${communityId}`, { title: "כותרת", menu: "הקהילה", images: photo + " | x", published: "1" });
await post(member, { ...person, images: "", published: "" });
assert.doesNotMatch(await html("/faculty"), /נועה/);
assert.equal((await get(photo)).status, 200);
await post(member, person);
await post(`/admin/pages/${communityId}`, { title: "כותרת", menu: "הקהילה", images: "", published: "1" });
assert.equal((await get(photo)).status, 200);
assert.equal((await post(member + "/delete", {})).status, 400);
await post(member + "/delete", { confirm: "yes" });
assert.equal((await get(photo)).status, 404);
assert.equal((await get(member, "good")).status, 404);
assert.deepEqual(db.prepare("SELECT DISTINCT action FROM admin_audit ORDER BY action").all().map(row => row.action),
  ["page.create", "page.delete", "page.image", "page.move", "page.update", "team.create", "team.delete", "team.image", "team.move", "team.update"]);
console.log("Page checks passed");
