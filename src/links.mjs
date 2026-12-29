// A link and a QR code for every form and every event, with a label that says where a visitor came from (src/measure.mjs counts them).
// Nothing is stored: a link is the page's address and its label, so a printed code keeps working.
import { card, copyText, icon, pageHeader } from "./admin-ui.mjs";
import { isOver } from "./community.mjs";
import { allEvents } from "./events.mjs";
import { escapeHtml, respond } from "./http.mjs";
import { isLabel } from "./measure.mjs";
import { qrPng } from "./qr.mjs";

export const linksPath = "/admin/links";
const imagePath = linksPath + "/qr.png";
const report = "https://eu.posthog.com/project/101473/dashboard/1237978";
const labels = ["qr", "whatsapp", "facebook", "instagram", "email", "flyer"];

const eventNote = event => event.published ? "" : "המפגש עדיין טיוטה. הקישור יעבוד אחרי שהמפגש יוצג באתר.";
const siteOrigin = (env, url) => env.PUBLIC_SITE_ORIGIN || url.origin;

// The forms and the events of the site. A new event is here as soon as it is saved, with or without registration.
async function forms(env) {
  const events = (await allEvents(env)).filter(event => !isOver(event));
  return [
    { id: "interest", name: "טופס הבעת עניין", path: "/interest" },
    { id: "parents", name: "קבוצת ההורים", path: "/community", hash: "#join" },
    { id: "teachers", name: "הצטרפות לצוות", path: "/teachers" },
    ...events.map(event => ({ id: "event-" + event.id, name: "מפגש: " + event.title, path: event.url, note: eventNote(event) })),
  ];
}

async function chosen(env, url) {
  const all = await forms(env);
  const form = all.find(({ id }) => id === (url.searchParams.get("form") || "interest"));
  const label = (url.searchParams.get("label") || "qr").trim().toLowerCase();
  return { all, form, label, address: form && isLabel(label) ? `${siteOrigin(env, url)}${form.path}?utm_source=${label}${form.hash ?? ""}` : "" };
}

// The same code on the event's own admin page, with the label "qr".
export function eventLink(env, url, event) {
  if (isOver(event)) return "";
  const address = escapeHtml(`${siteOrigin(env, url)}${event.url}?utm_source=qr`);
  const image = `${imagePath}?form=event-${event.id}&amp;label=qr`;
  return card("קישור וקוד QR", `<div class="event-link">${event.published ? "" : `<p class="notice warn">${eventNote(event)}</p>`}
<img src="${image}" width="220" height="220" alt="קוד QR לעמוד המפגש">${copyText(address)}
<div class="actions"><a class="btn" href="${image}" download>${icon("download")}הורדת קוד QR</a>
<a class="btn" href="${linksPath}?form=event-${event.id}">${icon("links")}תווית אחרת</a></div></div>`,
  { hint: "פותח את עמוד המפגש, גם כשההרשמה סגורה. תווית אחרת לכל פרסום מראה מאיפה הגיעו." });
}

// The page, or null when there is no such form.
export async function linksPage(env, url) {
  const { all, form, label, address } = await chosen(env, url);
  if (!form) return null;
  const image = `${imagePath}?form=${form.id}&amp;label=${label}`;
  const picker = card("", `<form class="link-form" method="get" action="${linksPath}">
<label class="field">טופס או מפגש<select name="form">${all.map(({ id, name }) =>
    `<option value="${id}"${id === form.id ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}</select></label>
<label class="field">תווית<input name="label" dir="ltr" list="labels" maxlength="40" required pattern="[A-Za-z][A-Za-z0-9_\\-]*" autocomplete="off" value="${escapeHtml(label)}"></label>
<datalist id="labels">${labels.map(name => `<option value="${name}"></option>`).join("")}</datalist>
<button class="btn primary" type="submit">יצירת קישור</button>
<small>התווית אומרת מאיפה הגיעו, למשל meeting-2026-12-27. אותיות באנגלית, ספרות, - ו־_. בלי שמות ופרטים של אנשים.</small></form>`);
  const result = address ? card(escapeHtml(form.name), `<div class="link-result">
<img src="${image}" width="220" height="220" alt="קוד QR לקישור ${escapeHtml(address)}">
<div>${form.note ? `<p class="notice warn">${form.note}</p>` : ""}${copyText(escapeHtml(address))}
<div class="actions"><a class="btn" href="${image}" download>${icon("download")}הורדת קוד QR</a>
<a class="btn" href="${escapeHtml(address)}" target="_blank" rel="noopener">${icon("site")}בדיקת הקישור</a></div></div></div>`)
    : '<p class="notice error" role="alert">התווית צריכה להתחיל באות באנגלית ולכלול עד 40 אותיות באנגלית, ספרות, - ו־_.</p>';
  return { status: address ? 200 : 400, title: "קישורים ו־QR", content: `${pageHeader("קישורים ו־QR", {
    description: "קישור וקוד QR לכל טופס ולכל מפגש. לפי התווית רואים כמה פתחו את העמוד וכמה שלחו טופס.",
    actions: `<a class="btn" href="${report}" target="_blank" rel="noopener">${icon("site")}לנתונים ב־PostHog</a>`,
  })}${picker}${result}` };
}

export async function linkImage(env, url) {
  const { form, label, address } = await chosen(env, url);
  return address ? respond(await qrPng(address), "image/png", 200, {
    "content-type": "image/png", "content-disposition": `inline; filename="qr-${form.id}-${label}.png"`,
  }) : null;
}
