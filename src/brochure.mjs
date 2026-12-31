// The PDF brochure of an event, at the address of its page with /brochure.pdf after it. It is made from the event
// itself, so every event has one. Cloudflare's browser (the BROWSER binding) prints it once. The file then stays in
// the IMAGES bucket until something in the event or in the design changes.
import { mapUrl, placeName } from "./community.mjs";
import { objectKey } from "./event-images.mjs";
import { allow, escapeHtml, respond, securityHeaders } from "./http.mjs";
import { qrCode } from "./qr.mjs";
import { scheduleLine, withoutLinks } from "./rich-text.mjs";
import design from "./brochure-assets.mjs";

export const brochureRoute = /^(\/events\/[0-9-]{1,20})\/brochure\.pdf$/;
export const brochureUrl = event => event.url + "/brochure.pdf";

// Kindergarten to sixth grade is green, and seventh grade and above is blue. The colours are in brochure/brochure.css.
export const audiences = {
  elementary: { level: "יסודי", choice: "גן עד כיתה ו׳", note: "" },
  middle: { level: "חטיבה", choice: "כיתה ז׳ ומעלה", note: "פתיחת החטיבה כפופה לאישור משרד החינוך" },
};

// What the admin chose, or a guess from the title for an event that was saved without a choice.
export function audienceOf({ audience, title = "" }) {
  if (Object.hasOwn(audiences, audience ?? "")) return audience;
  if (/חטיב|כית(?:ה|ות)\s+[ז-ט](?!\p{L})/u.test(title)) return "middle";
  return /יסודי|(?:גן|גני)\s+ה?(?:ילדים|חובה)|ילדי\s+ה?גן|כית(?:ה|ות)\s+[א-ו](?!\p{L})/u.test(title) ? "elementary" : "middle";
}

// "יום ו׳ ה-8.1.2027 • 12:00", as on the brochure that the owner designed. The page of the event shows it too.
export function shortDate({ start, event_time }) {
  const date = new Date(start);
  const format = options => new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", ...options }).format(date);
  const day = new Date(start.slice(0, 10)).getUTCDay() === 6 ? "שבת" : format({ weekday: "narrow" });
  return `יום ${day} ה-${format({ day: "numeric", month: "numeric", year: "numeric" })}` + (start.length > 10 ? " • " + event_time : "");
}

// Here an hour also starts a line of the schedule when only a space follows it: "12:00 התכנסות".
const hourLine = line => scheduleLine(line.replace(/^(\d{1,2}:\d{2})\s+(?=\p{L})/u, "$1 - "));
const shorten = (value, limit) => value.length <= limit ? value : value.slice(0, limit - 1).replace(/[\s.,:;!?-]+\S*$/u, "") + "…";
const titleSize = length => length < 25 ? "short" : length <= 45 ? "" : length <= 80 ? "long" : "longest";

function qrSvg(value) {
  const rows = qrCode(value);
  const side = rows.length + 4;
  const path = rows.flatMap((row, y) => Array.from(row, (dark, x) => dark ? `M${x + 2} ${y + 2}h1v1h-1z` : "")).join("");
  return `<svg viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><path d="${path}"/></svg>`;
}

// The page as HTML. {{LOGO}}, {{PICTURE}} and {{STYLE}} are filled in only when it is printed.
export function brochureHtml(event, origin) {
  const audience = audienceOf(event);
  const { level, note } = audiences[audience];
  const link = escapeHtml(origin + event.url + "?utm_source=brochure");
  const code = `<a class="qr" href="${link}">${qrSvg(origin + event.url + "?utm_source=brochure")}</a>`;
  const header = small => `<header class="${small}"><div><div class="word">הדמוקרטי<i>.</i></div><div class="level">${level}</div></div><img src="{{LOGO}}" alt=""></header>`;
  const smallPrint = note && `<div class="note">${note}</div>`;
  const [place, ...address] = placeName(event).split(",");

  const lines = (event.note || "").split("\n").map(line => line.trim()).filter(line => withoutLinks(line).trim());
  const schedule = lines.map(hourLine).filter(Boolean);
  const [first = "", ...others] = lines.filter(line => !hourLine(line));
  const intro = shorten(first, event.title.length > 80 ? 80 : 130);
  const text = [...(intro === first ? [] : [first]), ...others].map(line => shorten(line, 400));
  // Only questions with a short answer and no address in it. The rest are on the page of the event.
  const questions = (event.questions || []).filter(({ answer }) => answer.length <= 400 && withoutLinks(answer) === answer);
  // The heading stays with the first part, so that neither shows alone.
  const titled = (title, kind, parts) => parts.map((part, index) => `<div class="${kind}">${index ? "" : `<h2>${title}</h2>`}${part}</div>`);
  const body = [
    ...(schedule.length ? [`<div><h2>מה בתוכנית?</h2><ol class="schedule${schedule.length > 4 ? " many" : ""}">${schedule.map(({ hour, what }) =>
      `<li><time>${hour}</time><span>${escapeHtml(shorten(what, 90))}</span></li>`).join("")}</ol></div>`] : []),
    ...titled("פרטי המפגש", "text", text.map(line => `<p>${escapeHtml(line)}</p>`)),
    ...titled("טוב לדעת", "question", questions.map(({ question, answer }) =>
      `<h3>${escapeHtml(question)}</h3><p>${escapeHtml(answer)}</p>`)),
  ].join("\n");
  const navigation = event.zoom_url ? `<a href="${escapeHtml(event.zoom_url)}">כניסה לזום</a>` : event.map_url || event.google_address ? `<a href="${escapeHtml(mapUrl(event))}">ניווט למפגש</a>` : "";
  const call = event.registration_open
    ? ["נרשמים מראש ומגיעים", "הטופס נמצא בעמוד המפגש.", "להרשמה למפגש"]
    : ["רוצים לשמוע עוד?", "כל הפרטים בעמוד המפגש.", "לעמוד המפגש"];

  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(event.title)}</title><style>{{STYLE}}</style></head>
<body class="${audience}"><section class="page">${header("")}
<img class="picture" src="{{PICTURE}}" alt="">
<div class="panel"><h1 class="${titleSize(event.title.length)}">${escapeHtml(event.title)}</h1>
<p class="intro">${escapeHtml(intro)}</p>
<div class="facts"><div><div class="when">${escapeHtml(shortDate(event))}</div><div class="where">${escapeHtml(place)}${
    address.length ? "<br>" + escapeHtml(address.join(",").trim()) : ""}</div><a class="scan" href="${link}">${
    event.registration_open ? "בהרשמה מראש" : "כל הפרטים"} בלינק המצורף / סרקו את הברקוד</a>${smallPrint}</div>${code}</div></div></section>
${body && `<section class="page">${header("small")}<div class="body">${body}</div>
<div class="call"><div><h2>${call[0]}</h2><p>${call[1]}</p><div class="buttons"><a href="${link}">${call[2]}</a>${navigation}</div>${smallPrint}</div>${code}</div></section>`}</body></html>`;
}

const folder = id => `brochures/${id}-`;

async function keyOf(event, html) {
  const content = new TextEncoder().encode([design.version, event.background?.hash ?? "", html].join("\n"));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", content));
  return folder(event.id) + Array.from(digest.slice(0, 8), byte => byte.toString(16).padStart(2, "0")).join("") + ".pdf";
}

async function pictureOf(env, event) {
  if (!event.background) return design.picture;
  const object = await env.IMAGES.get(objectKey(event.background));
  if (!object) throw new Error("the picture of the event is missing");
  const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return `data:${event.background.type};base64,` + btoa(binary);
}

async function print(env, event, html) {
  const parts = { STYLE: design.style, LOGO: design.logo, PICTURE: await pictureOf(env, event) };
  const response = await env.BROWSER.quickAction("pdf", {
    html: html.replace(/{{(STYLE|LOGO|PICTURE)}}/g, (_, name) => parts[name]),
    setJavaScriptEnabled: false,
    pdfOptions: { preferCSSPageSize: true, printBackground: true },
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!response.ok || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error("the browser answered " + response.status);
  return bytes;
}

// Removes the brochures of an event, except for the one with this key.
export async function removeBrochures(env, id, except) {
  try {
    const { objects } = await env.IMAGES.list({ prefix: folder(id) });
    const unused = objects.map(object => object.key).filter(key => key !== except);
    if (unused.length) await env.IMAGES.delete(unused);
  } catch {
    console.error("Earlier brochures were not removed");
  }
}

const answer = (body, id, headers) => new Response(body, { headers: {
  ...securityHeaders, ...headers,
  "content-type": "application/pdf",
  "content-disposition": `inline; filename="event-${id}.pdf"`,
  "cache-control": "no-cache",
  "x-robots-tag": "noindex",
} });

const wait = ms => new Promise(done => setTimeout(done, ms));

// The caller has checked that the event is published and not over.
export async function serveBrochure(request, env, context, event, origin, headers) {
  if (request.method === "HEAD") return answer(null, event.id, headers);
  const later = () => respond("העלון עוד לא מוכן. אפשר לנסות שוב בעוד דקה.", "text/plain", 503, { ...headers, "retry-after": "60" });
  if (!env.IMAGES || !env.BROWSER) return later();
  try {
    const html = brochureHtml(event, origin);
    const key = await keyOf(event, html);
    const saved = await env.IMAGES.get(key);
    if (saved) return answer(saved.body, event.id, headers);
    if (!await allow(env, request, "brochure")) return later();
    try {
      const bytes = await print(env, event, html);
      await env.IMAGES.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
      context.waitUntil?.(removeBrochures(env, event.id, key));
      return answer(bytes, event.id, headers);
    } catch (error) {
      console.error("A brochure was not printed:", error.message);
      // Two people may ask for a new brochure together, and the browser takes one request at a time on the free plan.
      await wait(env.BROCHURE_WAIT ?? 6000);
      const other = await env.IMAGES.get(key);
      return other ? answer(other.body, event.id, headers) : later();
    }
  } catch (error) {
    console.error("A brochure could not be served:", error.message);
    return later();
  }
}

export const brochureLink = event => `<a class="brochure" href="${escapeHtml(brochureUrl(event))}" target="_blank" rel="noopener" title="עלון המפגש (PDF)" aria-label="עלון המפגש, קובץ PDF"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6v18h12V7zM14 3v4h4M12 10v7M9 14l3 3 3-3"/></svg></a>`;
