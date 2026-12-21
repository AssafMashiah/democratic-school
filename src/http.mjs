// Response, input and rate-limit helpers shared by the public site and the admin pages.

// Applied to every response, including images and errors.
export const securityHeaders = {
  "x-content-type-options": "nosniff",
  "strict-transport-security": "max-age=31536000",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "cross-origin-opener-policy": "same-origin",
  "x-frame-options": "DENY",
};

export function respond(body, type, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      ...securityHeaders,
      "content-type": type + "; charset=utf-8",
      "referrer-policy": "same-origin",
      "content-security-policy": "default-src 'self'; connect-src 'self' https://eu.i.posthog.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

export function json(body, status = 200, headers) {
  return respond(JSON.stringify(body), "application/json", status, headers);
}

export function escapeHtml(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function text(value) {
  return String(value ?? "").normalize("NFKC").trim().replace(/\s+/gu, " ");
}

export async function allow(env, request, operation) {
  if (!env.PUBLIC_RATE) return true;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  return (await env.PUBLIC_RATE.limit({ key: operation + ":" + ip })).success;
}

export async function readForm(request, limit = 8192) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const decoder = new TextDecoder();
  let body = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    body += decoder.decode(value, { stream: true });
  }
  return new URLSearchParams(body + decoder.decode());
}
