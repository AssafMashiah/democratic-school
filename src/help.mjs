// What makes the admin easy to find one's way in: the menu, the common actions, the guides (/admin/help) and the search
// (/admin/search, which admin.js also opens over any page with ⌘K). All of it shows only what the person may do.
import { connectionsPath, peoplePath } from "./access.mjs";
import { can } from "./admins.mjs";
import { icon, pageHeader } from "./admin-ui.mjs";
import { allEvents } from "./events.mjs";
import { allGroups } from "./groups.mjs";
import { allSchools, schoolsPath } from "./schools.mjs";
import { escapeHtml } from "./http.mjs";
import { linksPath } from "./links.mjs";
import { allLocations } from "./locations.mjs";
import { pagesPath } from "./pages-admin.mjs";
import { allPages, pagesOn } from "./pages.mjs";
import { reportsPath } from "./reports.mjs";
import { teamPath } from "./team-admin.mjs";
import { allMembers } from "./team.mjs";

export const helpPath = "/admin/help";
export const searchPath = "/admin/search";

const mayUse = (env, user) => ({ area, level }) => (!area || can(user, area, level)) && (area !== "pages" || pagesOn(env));

// `words` are other words that people may search for.
const sections = [
  { group: "תוכן האתר", path: "/admin", name: "מפגשים", icon: "events", area: "events", words: "אירועים פגישות לוח" },
  { group: "תוכן האתר", path: pagesPath, name: "עמודים", icon: "pages", area: "pages", words: "טקסט תוכן תמונות" },
  { group: "תוכן האתר", path: teamPath, name: "צוות", icon: "teachers", area: "team", words: "מורים אנשים" },
  { group: "כלים למפגשים", path: "/admin/locations", name: "מקומות", icon: "locations", area: "events", words: "כתובת ניווט מפה" },
  { group: "כלים למפגשים", path: "/admin/groups", name: "קבוצות", icon: "groups", area: "events", words: "וואטסאפ whatsapp" },
  { group: "כלים למפגשים", path: linksPath, name: "קישורים ו־QR", icon: "links", area: "events", words: "ברקוד קוד שיתוף" },
  { group: "כלים למפגשים", path: schoolsPath, name: "בתי ספר", icon: "teachers", area: "events", words: "מוסד חינוכי טופס הבעת עניין רשימה" },
  { group: "ניהול", path: reportsPath, name: "דוחות", icon: "reports", area: "family", words: "הרשמות טפסים אקסל csv משפחות הבעת עניין" },
  { group: "ניהול", path: connectionsPath, name: "אפליקציות AI", icon: "connections", area: "ai", words: "claude chatgpt gemini mcp בינה מלאכותית חיבור" },
  { group: "ניהול", path: peoplePath, name: "אנשים והרשאות", icon: "parents", area: "people", words: "חברי ניהול משתמשים גישה" },
  { group: "ניהול", path: helpPath, name: "מדריכים", icon: "help", words: "עזרה הסבר איך" },
];
export const sectionsFor = (env, user) => sections.filter(mayUse(env, user));

const actions = [
  { path: "/admin/events/new", name: "מפגש חדש", hint: "תאריך, מקום והרשמה", icon: "plus", area: "events", level: "edit", words: "להוסיף ליצור לפתוח הוספת יצירת אירוע פגישה" },
  { path: pagesPath, name: "עדכון עמוד", hint: "טקסטים ותמונות באתר", icon: "pages", area: "pages", level: "edit", words: "לשנות לערוך לעדכן שינוי עריכת טקסט תמונה" },
  { path: teamPath + "/new", name: "הוספה לצוות", hint: "שם, תפקיד ותמונה", icon: "teachers", area: "team", level: "edit", words: "להוסיף מורה חדש אדם" },
  { path: linksPath, name: "קישור וקוד QR", hint: "לפלאייר, לוואטסאפ או למצגת", icon: "links", area: "events", words: "ברקוד שיתוף" },
  { path: reportsPath, name: "צפייה בהרשמות", hint: "דוחות והורדה לאקסל", icon: "reports", area: "family", words: "טפסים csv משפחות נרשמו" },
  { path: peoplePath, name: "הזמנת אדם לניהול", hint: "עם הרשאות לפי אזור", icon: "parents", area: "people", words: "להזמין להוסיף לצרף משתמש חדש הוספת גישה חבר" },
  { path: connectionsPath, name: "חיבור אפליקציית AI", hint: "Claude, ChatGPT ועוד", icon: "connections", area: "ai", words: "לחבר mcp gemini בינה מלאכותית" },
];
export const quickActions = (env, user) => `<nav class="quick" aria-label="פעולות נפוצות">${actions.filter(mayUse(env, user)).map(({ path, name, hint, icon: symbol }) =>
  `<a href="${path}">${icon(symbol)}<span><strong>${name}</strong><small>${hint}</small></span></a>`).join("")}</nav>`;

const topics = [
  ["site", "תוכן האתר"], ["people", "אנשים והרשאות"], ["ai", "אפליקציות AI"],
];
const guides = [
  { id: "event", topic: "site", area: "events", level: "edit", title: "איך מוסיפים מפגש?", hint: "מפגש חדש נשמר כטיוטה עד שמחליטים להציג אותו.", link: ["/admin/events/new", "למפגש חדש"], steps: [
    "לוחצים ״מפגש חדש״ וממלאים שם, תאריך ולמי המפגש.", "בוחרים מקום מהרשימה, או ממלאים מקום אחר. למפגש מקוון ממלאים קישור לזום.", "כדי שיופיע באתר מדליקים ״להציג באתר״.",
    "כדי שאפשר יהיה להירשם מדליקים ״לפתוח הרשמה״.", "שומרים. אחרי השמירה אפשר להוסיף תמונה ולהוריד קוד QR."] },
  { id: "hide", topic: "site", area: "events", level: "edit", title: "איך מסתירים מפגש או סוגרים הרשמה?", hint: "בלי למחוק דבר.", link: ["/admin", "למפגשים"], steps: [
    "פותחים את המפגש מהרשימה.", "מכבים ״להציג באתר״ או ״לפתוח הרשמה״ ושומרים.", "אפשר להדליק שוב בכל רגע."] },
  { id: "page", topic: "site", area: "pages", level: "edit", title: "איך מעדכנים טקסט או תמונה בעמוד?", hint: "השינוי מופיע באתר מיד אחרי השמירה.", link: [pagesPath, "לעמודים"], steps: [
    "פותחים את העמוד מהרשימה.", "כל עמוד בנוי מחלקים. פותחים את החלק שרוצים לשנות.", "משנים את הטקסט, או מוסיפים תמונה בכפתור ״הוספת תמונה״.", "שומרים, ולוחצים ״לעמוד באתר״ כדי לבדוק."] },
  { id: "team", topic: "site", area: "team", level: "edit", title: "איך מוסיפים אדם לצוות?", hint: "", link: [teamPath + "/new", "להוספה לצוות"], steps: [
    "לוחצים ״הוספה לצוות״ וממלאים שם ותפקיד.", "בוחרים איפה להציג: בחטיבה, ביסודי או בשניהם.", "מוסיפים תמונה אם יש, מדליקים ״להציג באתר״ ושומרים."] },
  { id: "schools", topic: "site", area: "events", level: "edit", words: "מוסד חינוכי טופס הבעת עניין", title: "איך מעדכנים את רשימת בתי הספר בטופס?", hint: "הרשימה מוצגת בשאלה ״מוסד חינוכי נוכחי״.", link: [schoolsPath, "לבתי ספר"], steps: [
    "פותחים ״בתי ספר״ בתפריט.", "כדי להוסיף, לוחצים ״בית ספר חדש״, כותבים את השם ושומרים.", "כדי לשנות שם, פותחים את בית הספר מהרשימה, משנים ושומרים.",
    "כדי להסיר, פותחים את בית הספר, מסמנים את תיבת האישור ולוחצים ״הסרת בית הספר״. טפסים שכבר נשלחו לא משתנים."] },
  { id: "qr", topic: "site", area: "events", title: "איך מכינים קוד QR?", hint: "לפלאייר, לשלט או למצגת.", link: [linksPath, "לקישורים ו־QR"], steps: [
    "בוחרים טופס או מפגש.", "כותבים תווית באנגלית שאומרת איפה הקוד יופיע, למשל flyer.", "לוחצים ״יצירת קישור״ ואז ״הורדת קוד QR״."] },
  { id: "report", words: "הרשמות נרשמים דוח להוריד", topic: "site", area: "family", title: "איך רואים מי נרשם ומורידים לאקסל?", hint: "למנהלים מלאים בלבד. אלה פרטים אישיים של משפחות.", link: [reportsPath, "לדוחות"], steps: [
    "בוחרים טופס או מפגש.", "לוחצים ״הורדה (CSV)״. הקובץ נפתח באקסל.", "שומרים את הקובץ במקום בטוח, לא מעבירים אותו הלאה ומוחקים כשמסיימים."] },
  { id: "invite", words: "להזמין לצרף משתמש חבר", topic: "people", area: "people", title: "איך מוסיפים אדם?", hint: "הזמנה בדוא״ל, עם הרשאות.", link: [peoplePath, "לאנשים והרשאות"], steps: [
    "ממלאים דוא״ל ושם.", "לכל אזור בוחרים: בלי גישה, צפייה בלבד או עריכה.", "מדליקים ״אפליקציות AI״ רק אם האדם צריך לחבר אפליקציה.",
    "לוחצים ״שליחת הזמנה״. הקישור שבדוא״ל תקף לשעה, ואפשר לשלוח אחד חדש מהרשימה."] },
  { id: "permissions", topic: "people", area: "people", title: "איך משנים הרשאות?", hint: "השינוי חל מיד, גם על האפליקציות המחוברות.", link: [peoplePath, "לאנשים והרשאות"], steps: [
    "פותחים את השורה של האדם.", "משנים את האזורים ולוחצים ״שמירת הרשאות״."] },
  { id: "manager", topic: "people", area: "owner", words: "אחראי מנהל", title: "איך נותנים לאדם אחר לנהל הרשאות?", hint: "רק אחראי האתר יכולים לעשות את זה.", link: [peoplePath, "לאנשים והרשאות"], steps: [
    "פותחים את השורה של האדם.", "מדליקים ״ניהול אנשים והרשאות״ ושומרים. זה כולל גישה מלאה, גם לפרטי משפחות.", "כדי לבטל, מכבים ושומרים. הגישה המלאה נשארת עד שמכבים גם את ״מנהל מלא״."] },
  { id: "ai-access", topic: "people", area: "people", title: "איך נותנים או מבטלים גישה ל־AI?", hint: "החיבור נקרא MCP. לאפליקציה מותר רק מה שמותר לאדם עצמו.", link: [peoplePath, "לאנשים והרשאות"], steps: [
    "פותחים את השורה של האדם.", "מדליקים או מכבים ״אפליקציות AI״ ושומרים.", "בכיבוי, כל האפליקציות והמפתחות של האדם מתנתקים. הגישה שלו לניהול נשארת.",
    "כדי לנתק רק אפליקציה אחת, משתמשים ב״ניתוק״ לידה."] },
  { id: "remove", words: "למחוק להסיר לבטל", topic: "people", area: "people", title: "איך מסירים אדם?", hint: "הניהול והאפליקציות נסגרים יחד.", link: [peoplePath, "לאנשים והרשאות"], steps: [
    "פותחים את השורה של האדם.", "מסמנים ״להסיר״ ולוחצים ״הסרת גישה״."] },
  { id: "skill", topic: "ai", area: "ai", words: "skill להתקין הוראות", title: "איך מתקינים את הסקיל?", hint: "הסקיל מלמד את האפליקציה איך עובדים עם האתר.", link: [connectionsPath, "להודעה ולקובץ"], steps: [
    "הדרך הקלה: מעתיקים את ההודעה מעמוד ״אפליקציות AI״ ושולחים אותה לאפליקציה.", "אם צריך להתקין מקובץ, לוחצים ״הורדת הסקיל״. לא פותחים את הקובץ שיורד.",
    "ב־Claude: Customize או Plugins, ואז Skills, ואז Add ו־Upload. ב־Settings, Capabilities צריך להיות פעיל Code execution and file creation.",
    "ב־ChatGPT: Plugins, ואז Skills, ואז Add ו־Upload from your computer. זה קיים רק בחלק מהחשבונות.", "אחרי ההתקנה עדיין צריך לחבר את האתר. אפשר פשוט לכתוב: ״תעזור לי לחבר את אתר בית הספר״."] },
  { id: "claude", topic: "ai", area: "ai", title: "איך מחברים את Claude?", hint: "כמה לחיצות, בלי מפתח.", link: [connectionsPath, "לחיבור אפליקציה"], steps: [
    "בוחרים Claude ואז ״פתיחת Claude״.", "ב־Claude לוחצים Add ואז Connect. השם והכתובת כבר ממולאים.", "נפתח עמוד של האתר עם רשימת מה שיתאפשר. לוחצים ״חיבור״.",
    "חוזרים ל־Claude ומבקשים משהו פשוט, למשל: ״אילו מפגשים יש באתר?״"] },
  { id: "app", topic: "ai", area: "ai", title: "איך מחברים אפליקציה אחרת?", hint: "ChatGPT, Gemini CLI, Grok ועוד.", link: [connectionsPath, "לחיבור אפליקציה"], steps: [
    "פותחים את האפליקציה ברשימה ומעתיקים את הכתובת. לכל אפליקציה יש שם הוראות משלה.", "מדביקים את הכתובת באפליקציה, נכנסים לניהול ומאשרים.",
    "אם האפליקציה מבקשת מפתח במקום כניסה, יוצרים אותו תחת ״חיבור עם מפתח אישי״. לא שולחים אותו לאיש."] },
  { id: "ask", topic: "ai", area: "ai", title: "איך עובדים עם האפליקציה?", hint: "כותבים לה בעברית, כמו לאדם.", steps: [
    "מבקשים דבר אחד בכל פעם, ואומרים באיזה מפגש או עמוד מדובר.", "מפגש חדש ואדם חדש בצוות נשמרים כטיוטה. בודקים אותם בניהול, ורק אז מבקשים לפרסם.",
    "שינוי במשהו שכבר מפורסם מופיע באתר מיד.", "מחיקה, תמונות ופרטי משפחות אינם זמינים לאפליקציות."] },
  { id: "disconnect", topic: "ai", area: "ai", title: "איך מנתקים אפליקציה?", hint: "כשלא משתמשים בה יותר, או אם יש חשש שמישהו אחר נכנס.", link: [connectionsPath, "לאפליקציות"], steps: [
    "מוצאים את האפליקציה תחת ״מחובר עכשיו״.", "מסמנים ״לנתק״ ולוחצים ״ניתוק״. הגישה נפסקת מיד."] },
];

const guide = ({ id, title, hint, steps, link }) => `<details class="fold" id="${id}"><summary><span>${title}${hint ? `<small>${hint}</small>` : ""}</span>${icon("open")}</summary>
<div class="app-steps"><ol>${steps.map(step => `<li><span>${step}</span></li>`).join("")}</ol>${link ? `<div class="actions"><a class="btn" href="${link[0]}">${link[1]}</a></div>` : ""}</div></details>`;

export function helpPage(env, user) {
  const mine = guides.filter(mayUse(env, user));
  return { title: "מדריכים", content: pageHeader("מדריכים", { description: "הסברים קצרים, צעד אחר צעד. מוצגים רק הדברים שפתוחים לחשבון הזה." }) +
    topics.map(([topic, name]) => {
      const found = mine.filter(one => one.topic === topic);
      return found.length ? `<section class="card" id="${topic}"><div class="card-head"><h2>${name}</h2></div><div class="card-body">${found.map(guide).join("")}</div></section>` : "";
    }).join("") + (mine.length ? "" : '<p class="muted">אין כרגע מדריכים לאזורים שפתוחים לחשבון הזה.</p>') };
}

// Everything the person can open, by name. Nothing about families is in here, not even for full admins.
async function entries(env, user) {
  const listed = (area, work) => mayUse(env, user)({ area }) ? work().catch(error => {
    console.error("The search could not read a list:", error.message);
    return [];
  }) : [];
  const [events, pages, team, places, groups, schools] = await Promise.all([
    listed("events", () => allEvents(env)), listed("pages", () => allPages(env)), listed("team", () => allMembers(env)),
    listed("events", () => allLocations(env)), listed("events", () => allGroups(env)), listed("events", () => allSchools(env)),
  ]);
  const draft = row => row.published ? "" : " · טיוטה";
  return [
    ...actions.filter(mayUse(env, user)).map(one => ({ ...one, sort: "action" })),
    ...sectionsFor(env, user).map(one => ({ ...one, hint: one.group, sort: "section" })),
    ...guides.filter(mayUse(env, user)).map(one => ({ path: helpPath + "#" + one.id, name: one.title, hint: "מדריך", icon: "help", words: ["עזרה", one.words ?? "", ...one.steps].join(" "), sort: "guide" })),
    ...events.map(event => ({ path: "/admin/events/" + event.id, name: event.title, hint: `מפגש · ${event.event_date.split("-").reverse().join(".")}${draft(event)}`, icon: "events", words: event.location })).reverse(),
    ...pages.map(page => ({ path: `${pagesPath}/${page.id}`, name: page.title, hint: "עמוד" + draft(page), icon: "pages", words: page.menu })),
    ...team.map(one => ({ path: `${teamPath}/${one.id}`, name: one.name, hint: (one.role || "צוות") + draft(one), icon: "teachers", words: "צוות" })),
    ...places.map(place => ({ path: "/admin/locations/" + place.id, name: place.name, hint: "מקום", icon: "locations", words: place.google_address })),
    ...groups.map(group => ({ path: "/admin/groups/" + group.id, name: group.name, hint: "קבוצת וואטסאפ", icon: "groups", words: "" })),
    ...schools.map(school => ({ path: `${schoolsPath}/${school.id}`, name: school.name, hint: "בית ספר בטופס הבעת העניין", icon: "teachers", words: "" })),
  ];
}

export async function searchPage(env, user) {
  const items = await entries(env, user);
  return { title: "חיפוש", content: pageHeader("חיפוש", { description: "כל מה שאפשר לפתוח בניהול." }) +
    `<section class="card"><ul class="results" id="search-items">${items.map(item => `<li data-words="${escapeHtml(item.words ?? "")}"${item.sort ? ` data-sort="${item.sort}"` : ""}><a href="${item.path}">${
      icon(item.icon)}<span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.hint)}</small></span></a></li>`).join("")}</ul></section>` };
}

// Without scripts the button is a link to the page above.
export const searchButton = `<a class="find" href="${searchPath}" data-search><span>${icon("search")}<span>חיפוש</span></span><kbd dir="ltr">⌘K</kbd></a>`;
export const searchDialog = `<dialog class="search" id="search" aria-label="חיפוש בניהול" data-source="${searchPath}"><div class="search-box">${icon("search")}
<input type="search" role="combobox" aria-expanded="true" aria-controls="search-results" aria-label="מה לחפש?" placeholder="מה רוצים לעשות או למצוא?" autocomplete="off" maxlength="80"><button class="btn small ghost" type="button" data-close>סגירה</button></div>
<ul class="results" id="search-results" role="listbox" aria-label="תוצאות"></ul><p class="search-note" role="status"></p></dialog>`;
