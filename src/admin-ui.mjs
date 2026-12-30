// The building blocks of the admin pages. They follow the admin of the auth service (repo AssafMashiah/auth),
// and public/admin.css holds the same design tokens. Callers escape every dynamic value.

// Icons from lucide 0.460 (ISC licence, https://lucide.dev/license).
const icons = {
  events: '<path d="M8 2v4M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/>',
  locations: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  groups: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  interest: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  updates: '<path d="M12.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v9.5"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M13.378 15.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/>',
  parents: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  teachers: '<path d="M22 10 12 5 2 10l10 5 10-5v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
  reports: '<path d="M3 3v16a2 2 0 0 0 2 2h16M18 17V9M13 17V5M8 17v-3"/>',
  links: '<rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1"/>',
  connections: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  pages: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M16 13H8M16 17H8M10 9H8"/>',
  open: '<path d="m6 9 6 6 6-6"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  site: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
};

export const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

export const badge = (tone, label) => `<span class="badge ${tone}">${label}</span>`;

// The title of a page, with its state beside it and its actions at the far end.
export const pageHeader = (title, { badges = "", description = "", actions = "" } = {}) => `<header class="page-header"><div>
<div class="title"><h1>${title}</h1>${badges}</div>${description ? `<p>${description}</p>` : ""}</div>${actions ? `<div class="actions">${actions}</div>` : ""}</header>`;

// `flush` is for a table that runs edge to edge.
export const card = (title, content, { hint = "", action = "", flush = false } = {}) => `<section class="card${flush ? " flush" : ""}">${
  title ? `<div class="card-head"><div><h2>${title}</h2>${hint ? `<p>${hint}</p>` : ""}</div>${action}</div>` : ""}<div class="card-body">${content}</div></section>`;

export const emptyState = (name, title, body = "") => `<div class="empty"><span>${icon(name)}</span><p><strong>${title}</strong></p>${body ? `<p>${body}</p>` : ""}</div>`;

// Text that a click copies (admin.js). The same line says that it was copied.
// `prose` is for a message in Hebrew.
export const copyText = (value, { prose = false } = {}) => `<button class="copy" type="button" data-copy="${value}"><bdi ${prose ? 'class="prose" dir="rtl"' : 'class="mono" dir="ltr"'}>${value}</bdi>
<span role="status">${icon("copy")}<span>העתקה</span></span></button>`;

export const copyButton = (value, label) => `<button class="btn" type="button" data-copy="${value}"><span role="status">${icon("copy")}<span>${label}</span></span></button>`;

export const downloadLink = href => `<a class="btn" href="${href}">${icon("download")}הורדה (CSV)</a>`;

// Moves a row of a list one step. `name` says which row, for screen readers.
export const moveForm = (action, name, first, last) => `<form method="post" action="${action}">${[[-1, "למעלה", "up", first], [1, "למטה", "open", last]].map(([step, label, symbol, disabled]) =>
  `<button class="btn ghost square" name="step" value="${step}" aria-label="${label}: ${name}" title="${label}"${disabled ? " disabled" : ""}>${icon(symbol)}</button>`).join("")}</form>`;

// Deleting needs a ticked box.
export const confirmForm = (action, question, button, style = "") => `<form class="confirm" method="post" action="${action}">
<label><input type="checkbox" name="confirm" value="yes" required> ${question}</label><button class="btn small danger${style}">${button}</button></form>`;
