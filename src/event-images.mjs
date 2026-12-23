// The two optional images of an event: a background for the top of its page, and a logo. Uploaded in /admin.
import { escapeHtml, securityHeaders } from "./http.mjs";

export const imageKinds = { background: "תמונת רקע", logo: "לוגו" };
export const maxImageBytes = 600_000; // WhatsApp shows no preview for larger images.
const extensions = { "image/jpeg": "jpg", "image/png": "png" };

// The hash is of the content, so browsers may keep an address forever, and a draft's image cannot be guessed.
const imageUrl = image => `/event-images/${image.event_id}-${image.kind}-${image.hash}.${extensions[image.type]}`;

// Adds event.background and event.logo. Pages keep working without images while the table does not exist yet.
export async function withImages(env, event) {
  if (!event?.id || !env.DB) return event;
  try {
    const { results } = await env.DB.prepare("SELECT event_id, kind, type, width, height, hash FROM event_images WHERE event_id = ?").bind(event.id).all();
    return { ...event, ...Object.fromEntries(results.map(image => [image.kind, { ...image, url: imageUrl(image) }])) };
  } catch {
    console.error("Event images could not be read");
    return event;
  }
}

// The type and size from the bytes themselves, or null when this is not a JPEG or a PNG.
export function readImage(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = (type, width, height) => width && height ? { type, width, height } : null;
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    return found("image/png", view.getUint32(16), view.getUint32(20));
  }
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return null;
  // A JPEG is a chain of segments. The one that starts a frame holds the size.
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff; at += 2 + view.getUint16(at + 2)) {
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return found("image/jpeg", view.getUint16(at + 7), view.getUint16(at + 5));
    }
  }
  return null;
}

export async function saveImage(env, eventId, kind, bytes, { type, width, height }) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = Array.from(digest.slice(0, 8), byte => byte.toString(16).padStart(2, "0")).join("");
  let binary = "";
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return env.DB.prepare(`INSERT INTO event_images (event_id, kind, type, width, height, hash, data) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (event_id, kind) DO UPDATE SET type = excluded.type, width = excluded.width, height = excluded.height,
      hash = excluded.hash, data = excluded.data, updated_at = CURRENT_TIMESTAMP`)
    .bind(eventId, kind, type, width, height, hash, btoa(binary));
}

// Answers an image address, or null when there is no such image.
export async function serveImage(request, url, env, context) {
  const [, id, kind, hash, extension] = url.pathname.match(/^\/event-images\/([0-9]{1,9})-(background|logo)-([0-9a-f]{16})\.(jpg|png)$/) || [];
  if (!id || !env.DB) return null;
  const cache = globalThis.caches?.default;
  const key = url.origin + url.pathname;
  let response = await cache?.match(key);
  if (!response) {
    const image = await env.DB.prepare("SELECT type, data FROM event_images WHERE event_id = ? AND kind = ? AND hash = ?").bind(+id, kind, hash).first();
    if (!image || extensions[image.type] !== extension) return null;
    const binary = atob(image.data);
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
    response = new Response(bytes, { headers: { ...securityHeaders, "content-type": image.type, "cache-control": "public, max-age=31536000, immutable" } });
    if (cache) context.waitUntil(cache.put(key, response.clone()).catch(() => {}));
  }
  return request.method === "HEAD" ? new Response(null, response) : response;
}

// The image that shows when the page is shared: the background, or the logo, or the general illustration.
export function shareTags(event, origin) {
  const image = event.background || event.logo ||
    { url: "/images/og-event.jpg", type: "image/jpeg", width: 1200, height: 630, alt: "איור של משפחות במפגש בחצר בית הספר" };
  return `<meta property="og:image" content="${escapeHtml(origin + image.url)}">
<meta property="og:image:type" content="${image.type}">
<meta property="og:image:width" content="${image.width}">
<meta property="og:image:height" content="${image.height}">
<meta property="og:image:alt" content="${escapeHtml(image.alt || event.title)}">
<meta name="twitter:card" content="${image === event.logo ? "summary" : "summary_large_image"}">`;
}

export const logoTag = event => event.logo
  ? `<img class="event-logo" src="${event.logo.url}" width="${event.logo.width}" height="${event.logo.height}" alt="">` : "";

// The event pages come with an illustration. A background image takes its place.
export const withBackground = (html, event) => event?.background ? html.replace(/<img class="scene"[^>]*>/,
  `<img class="event-background" fetchpriority="high" src="${event.background.url}" width="${event.background.width}" height="${event.background.height}" alt="">`) : html;
