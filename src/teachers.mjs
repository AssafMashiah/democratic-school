// The form for teachers who want to join the team. /teachers has it alone, to share as one link. /faculty has it below
// the team, where its heading and the chosen part of the school follow the team switch (public/team.js).
import { escapeHtml, json, text } from "./http.mjs";

// Saved with each form: which consent text the person agreed to. Raise it when that text changes.
const noticeVersion = "teacher-contact-v1";
export const schools = { middle: "חטיבה (ז׳–ט׳)", elementary: "יסודי (א׳–ו׳)", any: "שתי האפשרויות מתאימות" };

const headings = { middle: "רוצים ללמד בחטיבה?", elementary: "רוצים ללמד ביסודי?" };
const notes = { middle: "לכיתות ז׳–ט׳. השאירו פרטים וניצור איתכם קשר. פתיחת החטיבה כפופה לאישור משרד החינוך.", elementary: "לכיתות א׳–ו׳. השאירו פרטים וניצור איתכם קשר." };

// `sides` are the parts of the school that the page shows: ["middle", "elementary"], or none on /teachers.
export function teacherForm(accepting, sides = []) {
  const heading = sides.map(side => `<span data-part="${side}">${headings[side]}</span>`).join(" ") || "השארת פרטים";
  const note = sides.map(side => `\n<p data-part="${side}">${notes[side]}</p>`).join("");
  return `<form class="form-card" id="teachers-form" method="post" action="/api/teachers">
<h2>${heading}</h2>${note}
${accepting ? "" : "<p>תצוגה מקדימה בלבד. השליחה אינה פעילה.</p>"}
<div hidden><label>אין למלא שדה זה<input name="website" tabindex="-1" autocomplete="off"></label></div>
<div class="fields"><label class="wide">שם מלא<input name="name" autocomplete="name" maxlength="100" required></label>
<strong class="wide">איך נוכל ליצור איתכם קשר? יש למלא לפחות אחד מהשדות.</strong>
<label>טלפון<input type="tel" name="phone" dir="ltr" maxlength="24" autocomplete="tel"></label>
<label>דוא״ל<input type="email" name="email" dir="ltr" maxlength="254" autocomplete="email"></label>
<label class="wide">איפה תרצו ללמד?<select name="school" required><option value="">בחירה</option>${
  Object.entries(schools).map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("")}</select></label>
<label class="wide">מה תרצו ללמד?<input name="subjects" maxlength="200" required></label>
<label class="wide">כמה מילים עליכם ועל הניסיון שלכם (רשות)<textarea name="about" maxlength="1000" rows="4"></textarea></label></div>
<label class="consent"><input type="checkbox" name="consent" value="yes" required><span>אני מסכים/ה שהנהגת ההורים תשמור את הפרטים שמילאתי ותפנה אליי בנוגע להצטרפות לצוות.</span></label>
<p>לתיקון או למחיקת פרטים: <a href="mailto:support@buildingis.art">support@buildingis.art</a></p>
<button class="button" type="submit"${accepting ? "" : " disabled"}>שליחת הפרטים</button>
<p id="form-result" role="status" tabindex="-1"></p></form>
<script type="module" src="/interest-form-v4.js?rev=teachers"></script>`;
}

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
