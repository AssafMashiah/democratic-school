// Google's script can read form fields, so only pages without a form are listed.
// Every other page keeps a CSP that blocks Google.
const pages = new Set(["/", "/pedagogy", "/slides", "/faculty", "/calendar", "/thanks"]);

export function googleTag(route, env, version) {
  const id = env.GOOGLE_TAG_ID;
  if (!pages.has(route) || !/^G-[A-Z0-9]+$/.test(id || "")) return null;
  return {
    script: `<script defer src="/google-tag.js?v=${version}" data-id="${id}"></script>`,
    headers: {
      "content-security-policy": "default-src 'self'; script-src 'self' https://www.googletagmanager.com; " +
        "connect-src 'self' https://eu.i.posthog.com https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com; " +
        "img-src 'self' https://www.googletagmanager.com https://*.google-analytics.com; " +
        "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    },
  };
}
