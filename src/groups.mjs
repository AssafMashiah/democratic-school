// WhatsApp groups that an event can lead to, managed at /admin/groups. The main group of the site is in community.mjs.
import { audit } from "./admins.mjs";
import { text } from "./http.mjs";

export async function allGroups(env) {
  const { results } = await env.DB.prepare("SELECT id, name, url FROM whatsapp_groups ORDER BY name, id").bind().all();
  return results;
}

export const groupById = (env, id) =>
  env.DB.prepare("SELECT id, name, url FROM whatsapp_groups WHERE id = ?").bind(id).first();

// The event with the invite link of its own group. Without one, or before the migration has run, the main group stays.
export async function withGroup(env, event) {
  if (!event?.whatsapp_group_id) return event;
  try {
    return { ...event, whatsapp: (await groupById(env, event.whatsapp_group_id))?.url };
  } catch {
    console.error("The WhatsApp group could not be read");
    return event;
  }
}

// WhatsApp shares an invite inside a sentence. Only the link itself is kept, so visitors can be sent nowhere else.
export const inviteLink = value => text(value).match(/(?:^|\s)(https:\/\/chat\.whatsapp\.com\/(?:invite\/)?[A-Za-z0-9]{10,40})(?![\w-])/)?.[1];

export function readGroup(data, prefix = "") {
  const typed = text(data.get(prefix + "url"));
  const values = { name: text(data.get(prefix + "name")), url: inviteLink(typed) ?? typed };
  let error;
  if (!values.name || values.name.length > 80) error = "יש למלא שם לקבוצה, עד 80 תווים.";
  else if (!inviteLink(typed)) error = "הקישור צריך להיות קישור הזמנה לקבוצת וואטסאפ, למשל https://chat.whatsapp.com/…";
  return { values, error };
}

// Creates a group, or updates the one with this id. Returns its id.
export async function saveGroup(env, user, { name, url }, id, source = "") {
  const [saved] = await env.DB.batch(id ? [
    env.DB.prepare("UPDATE whatsapp_groups SET name = ?, url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(name, url, id),
    audit(env, user, source + "group.update", id),
  ] : [
    env.DB.prepare("INSERT INTO whatsapp_groups (name, url) VALUES (?, ?)").bind(name, url),
    audit(env, user, source + "group.create"),
  ]);
  return id ?? saved.meta.last_row_id;
}

// A group that an event leads to stays, so that no event moves to another group without notice.
export async function deleteGroup(env, user, id) {
  const { meta } = await env.DB.prepare("DELETE FROM whatsapp_groups WHERE id = ? AND NOT EXISTS (SELECT 1 FROM events WHERE whatsapp_group_id = ?)")
    .bind(id, id).run();
  if (meta.changes) await audit(env, user, "group.delete", id).run();
  return Boolean(meta.changes);
}
