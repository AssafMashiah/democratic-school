// The form for teachers who want to join the team (/teachers, public/teachers.html).
import { escapeHtml, json, text } from "./http.mjs";

// Saved with each form: which consent text the person agreed to. Raise it when that text changes.
const noticeVersion = "teacher-contact-v1";
export const schools = { middle: "חטיבה (ז׳–ט׳)", elementary: "יסודי (א׳–ו׳)", any: "שתי האפשרויות מתאימות" };

export const schoolOptions = Object.entries(schools).map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("");

// The caller (submit in worker.mjs) has already checked the origin, rate limit, honeypot, phone and email.
export async function applyTeacher(env, data, { phone, email }) {
  const [name, school, subjects] = ["name", "school", "subjects"].map(field => text(data.get(field)));
  const about = String(data.get("about") ?? "").normalize("NFKC").replace(/\r\n?/gu, "\n").trim();
  if (!name || name.length > 100 || !Object.hasOwn(schools, school) || !subjects || subjects.length > 200 ||
      about.length > 1000 || data.get("consent") !== "yes") {
    return json({ message: "יש למלא את כל שדות החובה ולאשר יצירת קשר." }, 400);
  }
  try {
    await env.DB.prepare("INSERT INTO teacher_applications (name, phone, email, school, subjects, about, notice_version) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(name, phone || null, email || null, school, subjects, about || null, noticeVersion).run();
    return json({ message: "תודה! הפרטים התקבלו." });
  } catch {
    console.error("A teacher's form could not be saved");
    return json({ message: "הפרטים לא נשמרו. אפשר לנסות שוב." }, 503);
  }
}
