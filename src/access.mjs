// What the pages about access share (/admin/connections and /admin/members): their tabs and the permission fields.
import { areas, can, levels } from "./admins.mjs";
import { badge, card, copyText, icon } from "./admin-ui.mjs";
import { escapeHtml } from "./http.mjs";
import { logoOf } from "./mcp-apps.mjs";

export const connectionsPath = "/admin/connections";
export const peoplePath = "/admin/members";

export const accessTabs = (user, current) => `<nav class="report-tabs" aria-label="גישה ואפליקציות">${[
  [connectionsPath, "חיבור אפליקציה", "ai"], [peoplePath, "אנשים והרשאות", "people"], ["/admin/help#ai", "מדריכים", "ai"],
].filter(([, , area]) => can(user, area)).map(([path, name]) => `<a href="${path}"${path === current ? ' aria-current="page"' : ""}>${name}</a>`).join("")}</nav>`;

const toggle = (name, on, label, hint) => `<label class="toggle"><span>${label}<small>${hint}</small></span>
<input type="checkbox" role="switch" name="${name}" value="1"${on ? " checked" : ""}></label>`;

// admin.css hides the areas while "full" is on.
// `manager` adds the switch that only an owner may use.
export const permissionFields = (chosen = {}, manager = false) => `<div class="permissions"><div class="by-area">${Object.entries(areas).map(([area, { name, hint }]) =>
  `<label class="field">${name}<select name="${area}">${Object.entries(levels).map(([level, label]) =>
    `<option value="${level}"${level === (chosen[area] ?? "none") ? " selected" : ""}>${label}</option>`).join("")}</select><small>${hint}</small></label>`).join("")}</div>
${toggle("ai", chosen.ai, "אפליקציות AI", "אפשר לחבר אפליקציה כמו Claude. היא תוכל לעשות רק מה שמותר לאדם עצמו, בלי מחיקה ובלי פרטי משפחות.")}
${toggle("full", chosen.full, "מנהל מלא", "הכול פתוח, גם דוחות, הרשמות ופרטי משפחות. רק למי שצריך אותם.")}
${manager ? toggle("people", chosen.people, "ניהול אנשים והרשאות", "להזמין אנשים, לשנות הרשאות ולהסיר גישה. כולל גישה מלאה. רק אחראי האתר יכולים להדליק ולכבות את זה.") : ""}</div>`;

export function readPermissions(data) {
  const people = data.get("people") === "1";
  const values = { people, full: people || data.get("full") === "1", ai: data.get("ai") === "1",
    ...Object.fromEntries(Object.keys(areas).map(area => [area, String(data.get(area) ?? "none")])) };
  const chosen = Object.keys(areas).map(area => values[area]);
  let error;
  if (chosen.some(level => !Object.hasOwn(levels, level))) error = "אחת ההרשאות אינה מוכרת.";
  else if (!values.full && chosen.every(level => level === "none")) error = "יש לבחור לפחות אזור אחד. כדי לבטל את כל הגישה משתמשים ב״הסרת גישה״.";
  return { values, error };
}

export const permissionBadges = ({ people, full, ai, ...chosen }) => (people ? badge("ok", "מנהל הרשאות") : "") + (full ? badge("warn", "מנהל מלא") :
  Object.entries(areas).filter(([area]) => ["view", "edit"].includes(chosen[area]))
    .map(([area, { name }]) => badge(chosen[area] === "edit" ? "ok" : "", `${name}: ${levels[chosen[area]]}`)).join("")) +
  (ai ? badge("ok", "AI") : "");

// What a connected app may do for this person, in words.
export const appAbilities = user => [
  can(user, "events", "edit") ? "ליצור, לעדכן ולפרסם מפגשים, מקומות וקבוצות וואטסאפ" : can(user, "events") && "לראות מפגשים, מקומות וקבוצות וואטסאפ, כולל טיוטות",
  can(user, "pages", "edit") ? "לעדכן ולפרסם את הטקסטים בעמודי בית הספר" : can(user, "pages") && "לראות את עמודי בית הספר, כולל טיוטות",
  can(user, "team", "edit") ? "להוסיף, לעדכן ולפרסם אנשים בעמוד הצוות" : can(user, "team") && "לראות את רשימת הצוות, כולל טיוטות",
].filter(Boolean);

const requests = [
  ["events", "view", "אילו מפגשים מתוכננים לחודש הקרוב?"],
  ["events", "edit", "תכין טיוטה למפגש הורים ביום שלישי הבא בשעה 20:00."],
  ["pages", "view", "תקרא את עמוד הקהילה ותציע ניסוח קצר יותר."],
  ["pages", "edit", "תעדכן את משפט הפתיחה בעמוד הקהילה."],
  ["team", "edit", "תוסיף לצוות מורה חדשה כטיוטה."],
];
export const examples = user => requests.filter(([area, level]) => can(user, area, level)).slice(0, 4).map(([, , words]) => `<li>״${words}״</li>`).join("");

// The logo of an app, or its first letter.
export const appLogo = (name, logo = logoOf(name)) => logo ? `<span class="app-letter logo"><img src="/images/app-${logo}.svg" width="24" height="24" alt=""></span>`
  : `<span class="app-letter" aria-hidden="true">${escapeHtml(name[0].toUpperCase())}</span>`;

// The skill teaches an AI app how to work with this site (static/downloads/hertzel-site/SKILL.md). It names the addresses of production,
// so these do too, also on dev. The zip holds the same file, for apps where a skill is uploaded.
const site = "https://hertzel.co.il";
const skillFile = site + "/downloads/hertzel-site/SKILL.md";
const askForSkill = `אני רוצה לנהל את אתר בית הספר. תקרא ותתקין את הסקיל הזה: ${skillFile}\nאם אי אפשר להתקין אותו מכאן, תסביר לי איך. אחר כך תעזור לי לחבר את האתר, צעד אחר צעד.`;

export const skillCard = () => card("מתחילים כאן: הסקיל של האתר", `<p>מעתיקים את ההודעה ושולחים אותה לאפליקציה, למשל Claude. היא תסביר מה לעשות.</p>
${copyText(escapeHtml(askForSkill), { prose: true })}
<div class="actions"><a class="btn" href="/downloads/hertzel-site.zip" download>${icon("download")}הורדת הסקיל</a><a class="btn ghost" href="/admin/help#skill">${icon("help")}התקנה מהקובץ</a></div>`,
{ hint: "הסקיל מלמד את האפליקציה איך עובדים עם האתר. אפשר לחבר גם בלעדיו." });

// What an owner or a manager sends to somebody who was just invited.
export const welcomeCard = () => card("הודעה לאדם חדש", `${copyText(escapeHtml(`שלום! קיבלת גישה לניהול אתר בית הספר.
1. פותחים את הדוא״ל ובוחרים סיסמה. אם הקישור פג, לוחצים ״שכחתי סיסמה״ בעמוד הכניסה.
2. נכנסים: ${site}/admin
3. כדי לעבוד עם Claude או עם אפליקציה אחרת, שולחים לה את זה:
${askForSkill}`), { prose: true })}`, { hint: "אפשר לשלוח בוואטסאפ אחרי ההזמנה. שלב 3 מתאים רק למי שיש לו הרשאה ל״אפליקציות AI״." });
