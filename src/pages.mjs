// Pages that are edited in the admin and shown under /school: the pages of the elementary school.
// They show only where SCHOOL_PAGES is "on" (wrangler.jsonc). Everywhere else the site stays as if they did not exist.
import { escapeHtml, respond, text } from "./http.mjs";
import { withLinks } from "./rich-text.mjs";
import { audit } from "./admins.mjs";
import { teacherForm } from "./teachers.mjs";
import assets from "./assets.mjs";

export const pagesOn = env => env.SCHOOL_PAGES === "on" && Boolean(env.DB);
export const pagePath = slug => slug ? "/school/" + slug : "/school";
export const kinds = { text: "טקסט ותמונה", cards: "כרטיסים", questions: "שאלות ותשובות", gallery: "גלריית תמונות" };
export const maxSections = 30;
const maxImages = 12;

const parsed = row => row && { ...row, images: JSON.parse(row.images), sections: JSON.parse(row.sections) };

export async function allPages(env) {
  const { results } = await env.DB.prepare("SELECT id, slug, menu, title, published, position FROM pages ORDER BY slug <> '', position, id").bind().all();
  return results;
}
export const pageById = async (env, id) => parsed(await env.DB.prepare("SELECT * FROM pages WHERE id = ?").bind(id).first());

// The pages for the menus. The rest of the site keeps working when they cannot be read.
export async function menuPages(env) {
  if (!pagesOn(env)) return [];
  try {
    return (await allPages(env)).filter(page => page.published);
  } catch {
    console.error("The pages could not be read");
    return [];
  }
}

const link = (page, route) => `<a href="${pagePath(page.slug)}"${pagePath(page.slug) === route ? ' aria-current="page"' : ""}>${escapeHtml(page.menu)}</a>`;

// The team pages of the two parts, חטיבה first. Each part has its own colour in public/style.css.
const teams = [["/faculty", "middle", "חטיבה"], ["/school/team", "elementary", "יסודי"]];

function teamSwitch(pages, route) {
  const part = teams.find(([address]) => address === route)?.[1];
  if (!part || !pages.some(page => page.slug === "team")) return "";
  return `<nav class="team-switch ${part}" aria-label="צוות החטיבה או צוות היסודי">${teams.map(([address, , name]) =>
    `<a href="${address}"${address === route ? ' aria-current="page"' : ""}>${name}</a>`).join("")}</nav>`;
}

// What public/header.html and public/footer.html add for these pages, and the switch at the top of the two team pages. The pages of the חטיבה always come first.
export function pageLinks(pages, route) {
  const home = pages.find(page => !page.slug);
  return {
    SCHOOL_NAV: home ? `\n      <a href="/school"${route === "/school" || route.startsWith("/school/") ? ' aria-current="true"' : ""}>${escapeHtml(home.menu)}</a>` : "",
    SCHOOL_FOOTER: home ? `\n  <div class="shell footer-school"><nav aria-label="עמודי בית הספר היסודי">${pages.map(page => link(page, route)).join("")}</nav></div>` : "",
    TEAM_SWITCH: teamSwitch(pages, route),
  };
}

export const fill = (html, values) => html.replace(/\{\{([A-Z_]+)\}\}/gu, (marker, name) => values[name] ?? marker);

// Only links that cannot run anything: https, a page of this site, or an email address.
const safeLink = /\[([^\]\n]{1,200})\]\((https:\/\/[^\s()<>"]+|\/(?!\/)[^\s()<>"\\]*|mailto:[^\s()<>"?]+@[^\s()<>"?]+)\)/gu;

function inline(value, style = "") {
  let html = "";
  let from = 0;
  for (const match of value.matchAll(safeLink)) {
    html += withLinks(value.slice(from, match.index), escapeHtml) + `<a${style} href="${escapeHtml(match[2])}">${escapeHtml(match[1])}</a>`;
    from = match.index + match[0].length;
  }
  return html + withLinks(value.slice(from), escapeHtml);
}

// The text of a section, as groups of lines of the same sort: "כותרת | תוכן", "- פריט", a link alone, or a paragraph.
function groups(value) {
  const found = [];
  for (const line of value.split("\n").map(line => line.trim())) {
    const pair = line.match(/^(.+?)\s+\|\s+(.+)$/u);
    const alone = line.replace(safeLink, "") === "" && line;
    const [sort, item] = !line ? ["break"] : pair ? ["pairs", pair.slice(1)] : /^- \S/.test(line) ? ["items", line.slice(2)] : alone ? ["buttons", line] : ["lines", line];
    const last = found.at(-1);
    if (last?.sort === sort) last.items.push(item);
    else found.push({ sort, items: [item] });
  }
  return found.filter(group => group.sort !== "break");
}

const html = {
  lines: items => `<p>${items.map(item => inline(item)).join("<br>")}</p>`,
  items: items => `<ul>${items.map(item => `<li>${inline(item)}</li>`).join("")}</ul>`,
  buttons: items => `<p class="page-buttons">${items.map(item => inline(item, ' class="button"')).join("")}</p>`,
  pairs: items => `<dl>${items.map(([name, value]) => `<div><dt>${inline(name)}</dt><dd>${inline(value)}</dd></div>`).join("")}</dl>`,
};

const picture = (image, first = false) => `<img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.alt)}" ${first ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;

function section({ title, kind, text: value, images }) {
  const heading = title ? `<h2>${escapeHtml(title)}</h2>` : "";
  let pairs = 0;
  const body = groups(value).map(({ sort, items }) => {
    if (sort !== "pairs") return html[sort](items);
    if (kind === "questions") return `<div class="answers">${items.map(([question, answer]) => `<details><summary>${escapeHtml(question)}</summary><p>${inline(answer)}</p></details>`).join("")}</div>`;
    if (kind !== "cards") return html.pairs(items);
    return `<div class="page-cards">${items.map(([name, words]) => {
      const image = images[pairs++];
      return `<article>${image ? picture(image) : ""}<h3>${inline(name)}</h3><p>${inline(words)}</p></article>`;
    }).join("")}</div>`;
  }).join("");
  // In cards the first images belong to the cards. What is left over still shows.
  const rest = images.slice(pairs);
  const media = rest.length ? `<div class="page-images">${rest.map(image => picture(image)).join("")}</div>` : "";
  const beside = kind === "text" && media && (heading || body);
  return `<section class="page-section ${kind}"><div class="shell${beside ? " beside" : ""}">${heading || body ? `<div>${heading}${body}</div>` : ""}${media}</div></section>`;
}

// The team on /faculty. For now it is the one of the יסודי, so an edit of that page in the admin changes both.
export async function facultyTeam(env, pages) {
  const found = pages.find(page => page.slug === "team");
  const page = found && await pageById(env, found.id).catch(() => null);
  return page?.sections.length ? {
    TEAM_LEAD: "זה הצוות כרגע. כשייקבעו אנשי צוות נוספים לחטיבה, נציג אותם כאן.",
    TEAM: `<div class="faculty-team">${page.sections.map(section).join("\n")}</div>`,
  } : { TEAM_LEAD: "הרכב הצוות עדיין לא נקבע. כאן נציג את נשות ואנשי הצוות ואת התפקידים שלהם בחטיבה.", TEAM: "" };
}

export function renderPage(page, pages, { origin, robots, accepting = false }) {
  const route = pagePath(page.slug);
  const [image] = page.images;
  const name = page.slug ? page.title : page.menu;
  return fill(assets["/school-template"], {
    ...pageLinks(pages, route),
    ORIGIN: escapeHtml(origin), ROBOTS: robots, PATH: route,
    PAGE_NAME: escapeHtml(name),
    PAGE_ABOUT: escapeHtml(page.intro || page.title),
    PAGE_MENU: pages.length > 1 ? `<nav class="page-menu" aria-label="עמודי בית הספר היסודי"><div class="shell">${pages.map(other => link(other, route)).join("")}</div></nav>` : "",
    PAGE_TOP: `<div class="shell page-top${image ? " beside" : ""}"><div><h1>${escapeHtml(page.title)}</h1>${page.intro ? `<p class="lead">${inline(page.intro)}</p>` : ""}</div>${image ? picture(image, true) : ""}</div>`,
    PAGE_SECTIONS: page.sections.map(section).join("\n"),
    TEACHER_FORM: page.slug === "team" ? teacherForm(accepting, "elementary") : "",
  });
}

// Answers an address under /school and the .html addresses of the earlier site, or null for any other address.
export async function servePage(request, env, route, { origin, live, headers, accepting }) {
  if (!pagesOn(env)) return null;
  const old = route.match(/^\/([a-z0-9-]+)\.html$/)?.[1];
  const [, , slug = "", slash] = route.match(/^\/school(\/([a-z0-9-]+))?(\/)?$/) || [];
  if (!old && !/^\/school(\/|$)/.test(route)) return null;
  const pages = await menuPages(env);
  if (old) {
    const moved = pages.find(page => page.slug === (old === "index" ? "" : old));
    return moved ? respond(null, "text/plain", 301, { ...headers, location: pagePath(moved.slug), "cache-control": "public, max-age=300" }) : null;
  }
  const found = /^\/school(\/[a-z0-9-]+)?\/?$/.test(route) && pages.find(page => page.slug === slug);
  if (!found) return null;
  if (slash) return respond(null, "text/plain", 301, { ...headers, location: pagePath(slug) });
  const page = await pageById(env, found.id);
  if (!page) return null;
  return respond(request.method === "HEAD" ? null : renderPage(page, pages, { origin, robots: live ? "index, follow" : "noindex, nofollow", accepting }),
    "text/html", 200, { ...headers, "cache-control": "no-cache" });
}

// Images come from the site itself: a file of the repository, or one that was uploaded in the admin.
const imageAddress = /^(?:\/images\/[\w-]+\.(?:webp|jpg)|\/page-images\/[0-9a-f]{16}\.(?:jpg|png))$/;
const lines = value => String(value ?? "").replace(/\r\n?/g, "\n");

// One image a line, as "address | description".
function readImages(value) {
  const images = lines(value).split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const [url, ...alt] = line.split("|");
    return { url: url.trim(), alt: text(alt.join("|")).slice(0, 200) };
  });
  return images.length <= maxImages && images.every(image => imageAddress.test(image.url)) ? images : null;
}

export function readPage(data, home) {
  const all = name => data.getAll(name);
  const texts = all("section_text");
  const pictures = all("section_images");
  const types = all("section_kind");
  const images = readImages(data.get("images"));
  const sections = all("section_title").map((title, i) => ({
    title: text(title), kind: types[i], text: lines(texts[i]).trim(), images: readImages(pictures[i]),
  }));
  const values = { slug: home ? "" : text(data.get("slug")).toLowerCase(), menu: text(data.get("menu")), title: text(data.get("title")),
    intro: text(data.get("intro")), published: data.get("published") === "1" ? 1 : 0 };
  let error;
  if (!values.title || values.title.length > 120) error = "יש למלא כותרת עד 120 תווים.";
  else if (!values.menu || values.menu.length > 40) error = "יש למלא שם בתפריט עד 40 תווים.";
  else if (!home && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.slug) || values.slug.length > 60) error = "הכתובת יכולה לכלול אותיות לטיניות קטנות, ספרות ומקפים, עד 60 תווים.";
  else if (values.intro.length > 500) error = "טקסט הפתיחה ארוך מ־500 תווים.";
  else if (sections.length > maxSections) error = `אפשר לשמור עד ${maxSections} חלקים בעמוד.`;
  else if (!images || sections.some(one => !one.images)) error = `אפשר לבחור עד ${maxImages} תמונות בכל חלק, ורק תמונות שהועלו כאן.`;
  else if (sections.some(one => !Object.hasOwn(kinds, one.kind) || one.title.length > 150 || one.text.length > 8000)) error = "אחד החלקים ארוך מדי: עד 150 תווים בכותרת ועד 8,000 בטקסט.";
  // What was typed comes back with the error, without images that cannot be used.
  return { values: { ...values, images: (images || []).slice(0, 1),
    sections: sections.map(one => ({ ...one, images: one.images || [] })).filter(one => error || one.title || one.text || one.images.length) }, error };
}

export async function slugTaken(env, slug, id) {
  return Boolean(await env.DB.prepare("SELECT 1 FROM pages WHERE slug = ? AND id <> ?").bind(slug, id ?? 0).first());
}

export async function savePage(env, user, values, page) {
  const fields = [values.slug, values.menu, values.title, values.intro, JSON.stringify(values.images), JSON.stringify(values.sections), values.published];
  const [saved] = await env.DB.batch(page ? [
    env.DB.prepare("UPDATE pages SET slug = ?, menu = ?, title = ?, intro = ?, images = ?, sections = ?, published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(...fields, page.id),
    audit(env, user, "page.update", page.id),
  ] : [
    env.DB.prepare(`INSERT INTO pages (slug, menu, title, intro, images, sections, published, position)
      VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM pages))`).bind(...fields),
    audit(env, user, "page.create"),
  ]);
  if (page) await removeUnusedUploads(env, page);
  return page?.id ?? saved.meta.last_row_id;
}

export async function deletePage(env, user, page) {
  await env.DB.batch([env.DB.prepare("DELETE FROM pages WHERE id = ? AND slug <> ''").bind(page.id), audit(env, user, "page.delete", page.id)]);
  await removeUnusedUploads(env, page);
}

// One step up or down in the menu. The first page of the area stays first.
export async function movePage(env, user, id, step) {
  const pages = (await allPages(env)).filter(page => page.slug);
  const at = pages.findIndex(page => page.id === id);
  const to = at + step;
  if (at < 0 || to < 0 || to >= pages.length) return;
  [pages[at], pages[to]] = [pages[to], pages[at]];
  await env.DB.batch([
    ...pages.map((page, i) => env.DB.prepare("UPDATE pages SET position = ? WHERE id = ?").bind(i + 1, page.id)),
    audit(env, user, "page.move", id),
  ]);
}

const uploads = page => [page.images, ...page.sections.map(one => one.images)].flat().map(image => image.url).filter(url => url.startsWith("/page-images/"));

// A photo that no page shows any more is deleted, so a removed photo does not stay on the web.
async function removeUnusedUploads(env, before) {
  const { results } = await env.DB.prepare("SELECT images || sections AS used FROM pages").bind().all();
  const unused = [...new Set(uploads(before))].filter(url => !results.some(row => row.used.includes(url)));
  if (unused.length) await env.IMAGES?.delete(unused.map(url => "pages/" + url.slice("/page-images/".length))).catch(() => console.error("An unused page image was not removed"));
}

export async function saveUpload(env, user, bytes, { type }) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const name = Array.from(digest.slice(0, 8), byte => byte.toString(16).padStart(2, "0")).join("") + (type === "image/png" ? ".png" : ".jpg");
  await env.IMAGES.put("pages/" + name, bytes, { httpMetadata: { contentType: type } });
  await audit(env, user, "page.image", null).run();
  return "/page-images/" + name;
}
