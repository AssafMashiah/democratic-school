// The schools of Herzliya for the interest form's question "מוסד חינוכי נוכחי", managed at /admin/schools.
// A family that is not in the list chooses "אחר" and types the name.
import { audit } from "./admins.mjs";
import { escapeHtml, text } from "./http.mjs";

export const schoolsPath = "/admin/schools";
export const otherSchool = "אחר";

// Before 0017_schools.sql has run there is no list, and the form asks for the name as text.
export async function allSchools(env) {
  try {
    const { results } = await env.DB.prepare("SELECT id, name FROM schools ORDER BY name, id").bind().all();
    return results.sort((a, b) => a.name.localeCompare(b.name, "he"));
  } catch {
    return [];
  }
}

export const schoolById = (env, id) => env.DB.prepare("SELECT id, name FROM schools WHERE id = ?").bind(id).first();

export function readSchool(data) {
  const name = text(data.get("name"));
  return { values: { name }, error: !name || name.length > 100 ? "יש למלא שם לבית הספר, עד 100 תווים." : undefined };
}

export async function saveSchool(env, user, { name }, id) {
  const [saved] = await env.DB.batch(id ? [
    env.DB.prepare("UPDATE schools SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(name, id),
    audit(env, user, "school.update", id),
  ] : [
    env.DB.prepare("INSERT INTO schools (name) VALUES (?)").bind(name),
    audit(env, user, "school.create"),
  ]);
  return id ?? saved.meta.last_row_id;
}

// Forms keep the name they were sent with, so removing a school from the list changes no form.
export async function deleteSchool(env, user, id) {
  await env.DB.batch([env.DB.prepare("DELETE FROM schools WHERE id = ?").bind(id), audit(env, user, "school.delete", id)]);
}

// The field on the form. With scripts, the text box shows only after "אחר" is chosen (public/form.js).
export function schoolField(schools) {
  if (!schools.length) return '<label>מוסד חינוכי נוכחי<input name="school" enterkeyhint="next" maxlength="100" required></label>';
  const options = schools.map(({ name }) => `<option>${escapeHtml(name)}</option>`).join("");
  return `<label>מוסד חינוכי נוכחי<select name="school" id="school" required><option value="">בחירת בית ספר</option>${options}<option value="${otherSchool}">אחר (לא ברשימה או מחוץ להרצליה)</option></select></label>
            <label id="school-other">שם המוסד החינוכי <span class="optional">(אם בחרתם ״אחר״)</span><input name="school_other" enterkeyhint="next" maxlength="100"></label>`;
}

// The name to save, or undefined when the answer is not valid.
export function schoolAnswer(data, schools) {
  const chosen = text(data.get("school"));
  if (!schools.length) return chosen && chosen.length <= 100 ? chosen : undefined;
  if (chosen === otherSchool) {
    const typed = text(data.get("school_other"));
    return typed && typed.length <= 100 ? typed : undefined;
  }
  return schools.some(({ name }) => name === chosen) ? chosen : undefined;
}
