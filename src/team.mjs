// The team on /faculty: one list of people, edited at /admin/team. The switch at the top of the page shows the people
// of the חטיבה (#middle) or of the יסודי (#pre). The filter is in public/team.js and public/style.css.
import { escapeHtml, text } from "./http.mjs";
import { audit } from "./admins.mjs";
import { inline, picture, readImages, removeUnusedUploads } from "./pages.mjs";

export const parts = { middle: "חטיבה", elementary: "יסודי", both: "חטיבה ויסודי" };

const parsed = row => row && { ...row, images: JSON.parse(row.images) };

export async function allMembers(env) {
  const { results } = await env.DB.prepare("SELECT id, name, role, about, images, part, published, position FROM team_members ORDER BY position, id").bind().all();
  return results.map(parsed);
}
export const memberById = async (env, id) => parsed(await env.DB.prepare("SELECT * FROM team_members WHERE id = ?").bind(id).first());

const leads = {
  middle: "הצוות של החטיבה המתגבשת. כשייקבעו אנשי צוות נוספים, נציג אותם כאן.",
  elementary: "הצוות של בית הספר היסודי, בית החינוך הדמוקרטי בהרצליה.",
};
const noTeam = "הרכב הצוות עדיין לא נקבע. כאן נציג את נשות ואנשי הצוות ואת התפקידים שלהם בחטיבה.";

const memberCard = ({ name, role, about, images: [image], part }) => `<article data-part="${part}">${image ? picture(image) : ""}<h3>${escapeHtml(name)}</h3>${
  role ? `<p>${escapeHtml(role)}</p>` : ""}${about ? `<p>${about.split("\n").map(line => inline(line)).join("<br>")}</p>` : ""}</article>`;

// What public/faculty.html shows. The side of the יסודי is there only while its pages are on the site.
export async function teamPage(env, pages) {
  const shown = pages.some(page => !page.slug) ? ["middle", "elementary"] : ["middle"];
  let members = [];
  try {
    if (env.DB) members = (await allMembers(env)).filter(member => member.published && [...shown, "both"].includes(member.part));
  } catch {
    console.error("The team could not be read");
  }
  const has = side => members.some(({ part }) => part === side || part === "both");
  return {
    shown,
    TEAM_SWITCH: shown.length > 1 ? `<nav class="team-switch" aria-label="צוות החטיבה או צוות היסודי"><a id="middle" href="#middle">חטיבה</a><a id="pre" href="#pre">יסודי</a></nav>` : "",
    TEAM_LEAD: shown.map(side => `<p class="lead" data-part="${side}">${side === "middle" && !has(side) ? noTeam : leads[side]}</p>`).join(""),
    TEAM: members.length ? `<div class="faculty-team page-cards">${members.map(memberCard).join("")}</div>` : "",
  };
}

export function readMember(data) {
  const images = readImages(data.get("images"));
  const values = { name: text(data.get("name")), role: text(data.get("role")), about: String(data.get("about") ?? "").replace(/\r\n?/g, "\n").trim(),
    part: String(data.get("part") ?? ""), published: data.get("published") === "1" ? 1 : 0, images: (images || []).slice(0, 1) };
  let error;
  if (!values.name || values.name.length > 80) error = "יש למלא שם עד 80 תווים.";
  else if (!Object.hasOwn(parts, values.part)) error = "יש לבחור חטיבה, יסודי או שניהם.";
  else if (values.role.length > 120) error = "התפקיד ארוך מ־120 תווים.";
  else if (values.about.length > 600) error = "הטקסט ארוך מ־600 תווים.";
  else if (!images || images.length > 1) error = "אפשר לבחור תמונה אחת, ורק תמונה שהועלתה כאן.";
  return { values, error };
}

export async function saveMember(env, user, values, member, source = "") {
  const fields = [values.name, values.role, values.about, JSON.stringify(values.images), values.part, values.published];
  const [saved] = await env.DB.batch(member ? [
    env.DB.prepare("UPDATE team_members SET name = ?, role = ?, about = ?, images = ?, part = ?, published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(...fields, member.id),
    audit(env, user, source + "team.update", member.id),
  ] : [
    env.DB.prepare(`INSERT INTO team_members (name, role, about, images, part, published, position)
      VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM team_members))`).bind(...fields),
    audit(env, user, source + "team.create"),
  ]);
  if (member) await removeUnusedUploads(env, member.images);
  return member?.id ?? saved.meta.last_row_id;
}

export async function deleteMember(env, user, member) {
  await env.DB.batch([env.DB.prepare("DELETE FROM team_members WHERE id = ?").bind(member.id), audit(env, user, "team.delete", member.id)]);
  await removeUnusedUploads(env, member.images);
}

// One step up or down in the list, which is also the order on the site.
export async function moveMember(env, user, id, step) {
  const members = await allMembers(env);
  const at = members.findIndex(member => member.id === id);
  const to = at + step;
  if (at < 0 || to < 0 || to >= members.length) return;
  [members[at], members[to]] = [members[to], members[at]];
  await env.DB.batch([
    ...members.map((member, i) => env.DB.prepare("UPDATE team_members SET position = ? WHERE id = ?").bind(i + 1, member.id)),
    audit(env, user, "team.move", id),
  ]);
}
