// The admin pages for the team on /faculty (src/team.mjs).
import { escapeHtml } from "./http.mjs";
import { badge, card, confirmForm, emptyState, icon, moveForm, pageHeader } from "./admin-ui.mjs";
import { imageField } from "./pages-admin.mjs";
import { allMembers, deleteMember, memberById, moveMember, parts, readMember, saveMember } from "./team.mjs";

export const teamPath = "/admin/team";
const state = member => member.published ? badge("ok", "מוצג") : badge("", "טיוטה");

async function list(env) {
  const members = await allMembers(env);
  const rows = members.map((member, at) => `<tr><td><a href="${teamPath}/${member.id}">${escapeHtml(member.name)}</a><div class="place">${escapeHtml(member.role)}</div></td>
<td class="nowrap">${parts[member.part] ?? ""}</td><td>${state(member)}</td>
<td class="nowrap">${moveForm(`${teamPath}/${member.id}/move`, escapeHtml(member.name), at === 0, at === members.length - 1)}</td></tr>`).join("");
  return { title: "צוות", content: `${pageHeader("צוות", { description: "אנשי הצוות של החטיבה ושל היסודי. הסדר כאן הוא הסדר באתר.",
    actions: `<a class="btn" href="/faculty">${icon("site")}לעמוד באתר</a><a class="btn primary" href="${teamPath}/new">${icon("plus")}איש או אשת צוות</a>` })}
${card("", members.length ? `<table><thead><tr><th>שם</th><th>איפה</th><th>באתר</th><th>סדר</th></tr></thead><tbody>${rows}</tbody></table>`
    : emptyState("teachers", "אין עדיין אנשי צוות"), { flush: true })}` };
}

function form(member, action, error) {
  const value = name => escapeHtml(String(member[name] ?? ""));
  return card("פרטים", `<form id="member-form" method="post" action="${action}">
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
<div class="fields"><label class="field">שם<input name="name" maxlength="80" required value="${value("name")}"></label>
<label class="field">תפקיד (רשות)<input name="role" maxlength="120" value="${value("role")}"></label>
<label class="field wide">איפה להציג?<select name="part" required>${member.part ? "" : '<option value="">בחירה…</option>'}${
    Object.entries(parts).map(([part, name]) => `<option value="${part}"${part === member.part ? " selected" : ""}>${name}</option>`).join("")}</select></label>
<label class="field wide">כמה מילים (רשות)<textarea name="about" maxlength="600">${value("about")}</textarea></label></div>
${imageField("images", member.images ?? [], "תמונה (רשות)", 1, teamPath + "/images")}
<label class="toggle"><span>להציג באתר<small>מי שאינו מוצג נשמר כטיוטה</small></span><input type="checkbox" role="switch" name="published" value="1"${member.published ? " checked" : ""}></label>
<div class="form-end"><button class="btn primary" type="submit">שמירה</button></div></form>`, { hint: "השם, התפקיד, הטקסט והתמונה מופיעים באתר לכולם." });
}

const newMember = (values = {}, error) => ({ title: "הוספה לצוות", status: error ? 400 : 200, content:
  `${pageHeader("הוספה לצוות", { actions: `<a class="btn" href="${teamPath}">ביטול</a>` })}${form(values, teamPath, error)}` });

const editMember = (member, { values, error, saved } = {}) => ({ title: member.name, status: error ? 400 : 200, content: `${pageHeader(escapeHtml(member.name), {
  badges: state(member), actions: `<a class="btn" href="/faculty${member.part === "elementary" ? "#pre" : "#middle"}">${icon("site")}לעמוד באתר</a><a class="btn" href="${teamPath}">לכל הצוות</a>` })}
${saved ? '<p class="notice" role="status">השינויים נשמרו.</p>' : ""}
<div class="split">${form(values || member, `${teamPath}/${member.id}`, error)}<div class="stack">
${card("הסרה מהצוות", confirmForm(`${teamPath}/${member.id}/delete`, "לצמיתות", "מחיקה"), { hint: "גם התמונה שהועלתה תימחק. אפשר גם להסתיר מהאתר ולשמור כטיוטה." })}</div></div>` });

const match = route => route.match(/^\/admin\/team\/([0-9]{1,9})(?:\/(move|delete))?$/) || [];

// What to show for an address, or null when it does not exist.
export async function teamView(env, url) {
  if (url.pathname === teamPath) return list(env);
  if (url.pathname === teamPath + "/new") return newMember();
  const [, id, action] = match(url.pathname);
  const member = id && !action && await memberById(env, +id);
  return member ? editMember(member, { saved: url.searchParams.has("saved") }) : null;
}

// A change answers with the address to go to, or with the form and what is wrong in it.
export async function teamChange(env, user, route, data) {
  const [, id, action] = match(route);
  const member = id ? await memberById(env, +id) : undefined;
  if (route !== teamPath && !member) return null;
  if (action === "move") {
    await moveMember(env, user, member.id, data.get("step") === "-1" ? -1 : 1);
    return { location: teamPath };
  }
  if (action === "delete") {
    if (data.get("confirm") !== "yes") return editMember(member, { error: "יש לסמן את תיבת האישור לפני מחיקה." });
    await deleteMember(env, user, member);
    return { location: teamPath };
  }
  const { values, error } = readMember(data);
  if (error) return member ? editMember(member, { values, error }) : newMember(values, error);
  return { location: `${teamPath}/${await saveMember(env, user, values, member)}?saved=1` };
}
