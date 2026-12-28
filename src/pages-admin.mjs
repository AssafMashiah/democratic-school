// The admin pages for the pages of the elementary school (src/pages.mjs).
import { escapeHtml } from "./http.mjs";
import { badge, card, confirmForm, emptyState, icon, pageHeader } from "./admin-ui.mjs";
import { allPages, deletePage, kinds, maxSections, menuPages, movePage, pageById, pagePath, readPage, renderPage, savePage, slugTaken } from "./pages.mjs";
import { maxImageBytes } from "./event-images.mjs";

export const pagesPath = "/admin/pages";
const state = page => page.published ? badge("ok", "מפורסם") : badge("", "טיוטה");

const arrow = (page, step, label, disabled) => `<button class="btn ghost square" name="step" value="${step}" aria-label="${label}: ${escapeHtml(page.menu)}" title="${label}"${disabled ? " disabled" : ""}>${icon(step < 0 ? "up" : "open")}</button>`;

async function list(env) {
  const pages = await allPages(env);
  const movable = pages.filter(page => page.slug);
  const rows = pages.map(page => {
    const at = movable.indexOf(page);
    return `<tr><td><a href="${pagesPath}/${page.id}">${escapeHtml(page.menu)}</a><div class="place">${escapeHtml(page.title)}</div></td>
<td class="nowrap"><bdi class="mono" dir="ltr">${pagePath(page.slug)}</bdi></td><td>${state(page)}</td>
<td class="nowrap">${at < 0 ? "ראשון תמיד" : `<form method="post" action="${pagesPath}/${page.id}/move">${arrow(page, -1, "למעלה", at === 0)}${arrow(page, 1, "למטה", at === movable.length - 1)}</form>`}</td></tr>`;
  }).join("");
  return { title: "עמודים", content: `${pageHeader("עמודים", { description: "עמודי בית הספר היסודי. הסדר כאן הוא הסדר בתפריט.",
    actions: `<a class="btn primary" href="${pagesPath}/new">${icon("plus")}עמוד חדש</a>` })}
${card("", pages.length ? `<table><thead><tr><th>עמוד</th><th>כתובת</th><th>באתר</th><th>סדר</th></tr></thead><tbody>${rows}</tbody></table>` : emptyState("pages", "אין עמודים"), { flush: true })}` };
}

// One image a line in the text field. admin.js shows small pictures in its place, with a button to add one.
const imageField = (name, images, label, max) => `<div class="field pictures" data-max="${max}" data-store="${pagesPath}/images" data-limit="${maxImageBytes}">
<label>${label}<textarea name="${name}" dir="ltr">${escapeHtml(images.map(image => image.url + " | " + image.alt).join("\n"))}</textarea></label></div>`;

const sectionFields = (one = { title: "", kind: "text", text: "", images: [] }, open = false) => `<details class="fold part"${open ? " open" : ""}>
<summary><span data-name>${escapeHtml(one.title) || (one.images.length && !one.text ? "תמונות" : "ללא כותרת")}</span>${badge("", kinds[one.kind] ?? kinds.text)}${icon("open")}</summary>
<div class="fold-body"><div class="fields"><label class="field">כותרת (רשות)<input name="section_title" maxlength="150" value="${escapeHtml(one.title)}"></label>
<label class="field">תצוגה<select name="section_kind">${Object.entries(kinds).map(([kind, name]) => `<option value="${kind}"${kind === one.kind ? " selected" : ""}>${name}</option>`).join("")}</select></label>
<label class="field wide">טקסט<textarea class="tall" name="section_text" maxlength="8000">${escapeHtml(one.text)}</textarea></label></div>
${imageField("section_images", one.images, "תמונות", 12)}
<div class="part-actions"><button class="btn small" type="button" data-up>למעלה</button><button class="btn small" type="button" data-down>למטה</button>
<button class="btn small ghost danger" type="button" data-drop>הסרת החלק</button></div></div></details>`;

function form(page, action, error, home) {
  const value = name => escapeHtml(String(page[name] ?? ""));
  return card("תוכן העמוד", `<form id="page-form" method="post" action="${action}">
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
<div class="fields"><label class="field wide">כותרת<input name="title" maxlength="120" required value="${value("title")}"></label>
<label class="field">שם בתפריט<input name="menu" maxlength="40" required value="${value("menu")}"></label>
${home ? '<p class="field">כתובת<br><bdi class="mono" dir="ltr">/school</bdi></p>' : `<label class="field">כתובת<input name="slug" dir="ltr" maxlength="60" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="day" value="${value("slug")}">
<small>אחרי <bdi dir="ltr">/school/</bdi>. שינוי שובר קישורים ששותפו.</small></label>`}
<label class="field wide">פתיחה (רשות)<textarea name="intro" maxlength="500">${value("intro")}</textarea><small>מופיע מתחת לכותרת, וגם בחיפוש ובשיתוף.</small></label></div>
${imageField("images", page.images ?? [], "תמונה ראשית (רשות)", 1)}
<div class="folds parts" data-max="${maxSections}">${(page.sections ?? []).map(one => sectionFields(one)).join("")}
<button class="btn small" type="button" data-add-part>${icon("plus")}הוספת חלק</button><template>${sectionFields(undefined, true)}</template></div>
<label class="toggle"><span>להציג באתר<small>עמוד שאינו מוצג נשמר כטיוטה</small></span><input type="checkbox" role="switch" name="published" value="1"${page.published ? " checked" : ""}></label>
<div class="form-end"><button class="btn primary" type="submit">שמירה</button></div></form>`);
}

const help = card("איך כותבים", `<ul class="writing"><li>שורה ריקה פותחת פסקה חדשה.</li><li><code>- פריט</code> יוצר רשימה.</li>
<li><code>כותרת | תוכן</code> יוצר שורה עם כותרת. בתצוגת כרטיסים זה כרטיס, ובשאלות ותשובות זו שאלה.</li>
<li><code>[טקסט](/school/day)</code> יוצר קישור. קישור לבדו בשורה הופך לכפתור.</li><li>בכרטיסים, התמונה הראשונה שייכת לכרטיס הראשון וכן הלאה.</li></ul>`);

const newPage = (values = {}, error) => ({ title: "עמוד חדש", status: error ? 400 : 200, content:
  `${pageHeader("עמוד חדש", { actions: `<a class="btn" href="${pagesPath}">ביטול</a>` })}<div class="split">${form(values, pagesPath, error)}<div class="stack">${help}</div></div>` });

const editPage = (page, { values, error, saved } = {}) => ({ title: page.menu, status: error ? 400 : 200, content: `${pageHeader(escapeHtml(page.menu), {
    badges: state(page), actions: `<a class="btn" href="${page.published ? pagePath(page.slug) : `${pagesPath}/${page.id}/preview`}">${icon("site")}${page.published ? "לעמוד באתר" : "תצוגה מקדימה"}</a><a class="btn" href="${pagesPath}">לכל העמודים</a>` })}
${saved ? '<p class="notice" role="status">השינויים נשמרו.</p>' : ""}
<div class="split">${form(values || page, `${pagesPath}/${page.id}`, error, !page.slug)}<div class="stack">${help}
${page.slug ? card("מחיקת העמוד", confirmForm(`${pagesPath}/${page.id}/delete`, "לצמיתות", "מחיקת העמוד"), { hint: "אפשר גם להסתיר אותו מהאתר ולשמור כטיוטה." })
    : card("", '<p class="muted">זה העמוד הראשי של האזור. בלעדיו כל האזור לא יופיע בתפריט.</p>')}</div></div>` });

const match = route => route.match(/^\/admin\/pages\/([0-9]{1,9})(?:\/(preview|move|delete))?$/) || [];

// What to show for an address: a page for the admin, the whole HTML of a preview, or null when it does not exist.
export async function pagesView(env, url) {
  if (url.pathname === pagesPath) return list(env);
  if (url.pathname === pagesPath + "/new") return newPage();
  const [, id, action] = match(url.pathname);
  const page = id && await pageById(env, +id);
  if (!page || (action && action !== "preview")) return null;
  if (action) return { html: renderPage(page, await menuPages(env), { origin: url.origin, robots: "noindex, nofollow" }) };
  return editPage(page, { saved: url.searchParams.has("saved") });
}

// A change answers with the address to go to, or with the form and what is wrong in it.
export async function pagesChange(env, user, route, data) {
  const [, id, action] = match(route);
  const page = id ? await pageById(env, +id) : undefined;
  if (route !== pagesPath && !page || action === "preview") return null;
  if (action === "move") {
    await movePage(env, user, page.id, data.get("step") === "-1" ? -1 : 1);
    return { location: pagesPath };
  }
  if (action === "delete") {
    if (data.get("confirm") !== "yes" || !page.slug) return editPage(page, { error: page.slug ? "יש לסמן את תיבת האישור לפני מחיקה." : "אי אפשר למחוק את העמוד הראשי." });
    await deletePage(env, user, page);
    return { location: pagesPath };
  }
  const { values, error } = readPage(data, page?.slug === "");
  const problem = error || (await slugTaken(env, values.slug, page?.id) ? "יש כבר עמוד עם הכתובת הזו." : "");
  if (problem) return page ? editPage(page, { values, error: problem }) : newPage(values, problem);
  return { location: `${pagesPath}/${await savePage(env, user, values, page)}?saved=1` };
}
