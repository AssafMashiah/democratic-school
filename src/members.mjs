// People who may use the admin (/admin/members), for owners only. The accounts live in the auth service, which the
// Worker asks with a token of its own (AUTH_ADMIN_TOKEN). Which of them get in is kept here, in admin_members.
import { audit, ownerIds, withoutTable } from "./admins.mjs";
import { escapeHtml, text } from "./http.mjs";
import { badge, card, confirmForm, emptyState, pageHeader } from "./admin-ui.mjs";

export const membersPath = "/admin/members";
const shownAccounts = 50;

// The service answers a wrong, ended or too narrow token with these.
class TokenRefused extends Error {}

async function service(env, path = "", method = "GET", body) {
  const response = await fetch(`${env.AUTH_URL}/api/admin/projects/${encodeURIComponent(env.AUTH_PROJECT_ID)}/users${path}`, {
    method, signal: AbortSignal.timeout(8000),
    headers: { authorization: "Bearer " + env.AUTH_ADMIN_TOKEN, ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (response.status === 401 || response.status === 403) throw new TokenRefused("The auth service refused AUTH_ADMIN_TOKEN");
  const answer = await response.json().catch(() => null);
  if (response.ok && answer?.success) return { data: answer.data, total: answer.total };
  if (response.status === 404 || response.status === 409) return { status: response.status };
  throw new Error("The auth service answered " + response.status);
}

const accountById = async (env, id) => (await service(env, "/" + encodeURIComponent(id))).data;
const sendLink = (env, id) => service(env, `/${encodeURIComponent(id)}/reset-password`, "POST");

const savedMembers = async env => {
  const { results } = await env.DB.prepare("SELECT account_id, email FROM admin_members ORDER BY created_at, account_id").bind().all();
  return results;
};

const giveAccess = (env, user, { id, email }, action) => env.DB.batch([
  env.DB.prepare("INSERT INTO admin_members (account_id, email, added_by) VALUES (?, ?, ?) ON CONFLICT (account_id) DO NOTHING").bind(id, email, user.id),
  audit(env, user, action, id),
]);

const day = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", dateStyle: "medium" });
// The service writes times in UTC, with or without the T and the Z.
const time = value => Date.parse(/Z$|[+-]\d\d:\d\d$/.test(value ?? "") ? value : String(value).replace(" ", "T") + "Z");
const lastSignIn = account => account.lastLoginAt ? day.format(time(account.lastLoginAt)) : "עדיין לא";
const who = (email, name) => `<bdi>${escapeHtml(email)}</bdi>${name ? `<div class="place">${escapeHtml(name)}</div>` : ""}`;
const suspended = account => account.status === "suspended" ? " " + badge("warn", "מושעה בשירות הכניסה") : "";

const row = (person, state, actions) => `<li><div class="person">${person}</div><div class="state">${state}</div>${actions}</li>`;

function memberRow({ id, email, account, owner }) {
  const state = !account ? badge("warn", "החשבון נמחק") : (owner ? badge("ok", "אחראי האתר") : account.lastLoginAt ? badge("ok", "פעיל") : badge("", "ההזמנה ממתינה")) +
    suspended(account) + `<small>כניסה אחרונה: ${lastSignIn(account)}</small>`;
  return row(who(account?.email ?? email, account?.displayName), state, owner ? "" :
    (account ? `<form method="post" action="${membersPath}/${id}/link"><button class="btn small ghost">שליחת קישור לסיסמה</button></form>` : "") +
    confirmForm(`${membersPath}/${id}/remove`, "להסיר", "הסרת גישה", " ghost"));
}

const otherRow = account => row(who(account.email, account.displayName), suspended(account) + `<small>כניסה אחרונה: ${lastSignIn(account)}</small>`,
  `<form class="confirm" method="post" action="${membersPath}/${account.id}/add"><label><input type="checkbox" name="confirm" value="yes" required> בדקתי עם האדם עצמו</label>
<button class="btn small">מתן גישה</button></form>`);

const inviteForm = ({ email = "", name = "" } = {}) => card("הזמנה", `<form class="key-form" method="post" action="${membersPath}">
<label class="field">דוא״ל<input type="email" name="email" dir="ltr" maxlength="254" autocomplete="off" required value="${escapeHtml(email)}"></label>
<label class="field">שם (רשות)<input name="name" maxlength="80" autocomplete="off" value="${escapeHtml(name)}"></label>
<button class="btn primary" type="submit">שליחת הזמנה</button></form>`, {
  hint: "נשלח דוא״ל עם קישור לבחירת סיסמה, תקף לשעה. אחריה אפשר להשתמש ב״שכחתי סיסמה״ בעמוד הכניסה. הגישה כוללת את כל הניהול, גם הרשמות ופרטי משפחות.",
});

const header = pageHeader("חברי ניהול", { description: "מי יכול להיכנס לניהול האתר." });
const problem = (title, body) => ({ title: "חברי ניהול", status: 503, content: header + card("", emptyState("parents", title, body)) });
const notConfigured = () => problem("העמוד עדיין לא הוגדר", "חסרים המפתח לשירות הכניסה (AUTH_ADMIN_TOKEN) או הטבלה admin_members. ההוראות ב־AGENTS.md.");

const notices = {
  invited: "ההזמנה נשלחה.", link: "הקישור נשלח.", added: "הגישה ניתנה.", removed: "הגישה הוסרה.",
  unsent: "הגישה ניתנה, אבל הדוא״ל לא נשלח. אפשר לשלוח שוב מהרשימה.",
};

// `search` shows one address among the accounts without access, after an invitation to an address that has one.
async function list(env, { notice, error, values, search = "", status = error ? 400 : 200 } = {}) {
  const saved = await savedMembers(env);
  const owners = ownerIds(env);
  const admins = [...owners.map(id => ({ id, email: id, owner: true })),
    ...saved.filter(row => !owners.includes(row.account_id)).map(row => ({ id: row.account_id, email: row.email }))];
  const [accounts, found] = await Promise.all([
    Promise.all(admins.map(({ id }) => accountById(env, id))),
    service(env, "?" + new URLSearchParams({ limit: shownAccounts, ...(search && { search }) })),
  ]);
  const known = new Set(admins.map(({ id }) => id));
  const others = found.data.filter(account => !known.has(account.id));
  return { title: "חברי ניהול", status, content: `${header}
${notices[notice] ? `<p class="notice${notice === "unsent" ? " warn" : ""}" role="status">${notices[notice]}</p>` : ""}
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
${inviteForm(values)}
${card("עם גישה", `<ul class="app-list members">${
    admins.map((admin, at) => memberRow({ ...admin, account: accounts[at] })).join("")}</ul>`, { flush: true })}
${others.length ? card("חשבונות בלי גישה", `<ul class="app-list members">${others.map(otherRow).join("")}</ul>`, {
    flush: true, hint: `כל אחד יכול לפתוח חשבון בשירות הכניסה, גם עם כתובת של אדם אחר. לכן לפני מתן גישה צריך לבדוק עם האדם עצמו.${
      found.total > found.data.length ? ` מוצגים ${shownAccounts} החשבונות האחרונים.` : ""}` }) : ""}` };
}

const readInvitation = data => {
  const values = { email: text(data.get("email")).toLowerCase(), name: text(data.get("name")) };
  const valid = values.email.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]+$/.test(values.email) && values.name.length <= 80;
  return { values, error: valid ? "" : "יש למלא כתובת דוא״ל תקינה, ושם עד 80 תווים." };
};

async function invite(env, user, data) {
  const { values, error } = readInvitation(data);
  if (error) return list(env, { values, error });
  // Nobody learns this password: the person chooses one through the link. It replaces the password that the service
  // would otherwise bring back for an address whose account was deleted.
  const password = [...crypto.getRandomValues(new Uint8Array(24))].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const { data: account, status } = await service(env, "", "POST", { email: values.email, password, displayName: values.name });
  // An account that was there before may belong to somebody else, who is perhaps still signed in to it.
  // So an invitation gives access to a new account only. The owner checks any other with the person.
  if (status === 409 || (account && !(Date.now() - time(account.createdAt) < 2 * 60 * 1000))) {
    return list(env, { values, search: values.email, status: 409,
      error: "לכתובת הזו כבר יש חשבון, ולכן לא נשלחה הזמנה. אם אין לו גישה, אפשר לתת אותה ברשימה למטה אחרי בדיקה עם האדם." });
  }
  if (!account) throw new Error("The auth service did not create the account");
  await giveAccess(env, user, account, "member.invite");
  const sent = await sendLink(env, account.id).then(answer => !answer.status, failure => {
    console.error("The invitation was not sent:", failure.message);
    return false;
  });
  return { location: `${membersPath}?done=${sent ? "invited" : "unsent"}` };
}

// Runs a view or a change, and explains on the page what is not set up.
async function ready(env, work) {
  if (!env.AUTH_ADMIN_TOKEN) return notConfigured();
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof TokenRefused)) return withoutTable(notConfigured())(error);
    console.error(error.message);
    return problem("שירות הכניסה לא קיבל את המפתח", "כנראה פג תוקפו. צריך ליצור מפתח חדש ולשמור אותו ב־AUTH_ADMIN_TOKEN. ההוראות ב־AGENTS.md.");
  }
}

// What to show for an address, or null when it does not exist.
export const membersView = async (env, url) => url.pathname === membersPath
  ? ready(env, () => list(env, { notice: url.searchParams.get("done") })) : null;

// A change answers with the address to go to, or with the page and what is wrong.
export async function membersChange(env, user, route, data) {
  if (route === membersPath) return ready(env, () => invite(env, user, data));
  const [, id, action] = route.match(/^\/admin\/members\/([\w-]{1,64})\/(add|remove|link)$/) || [];
  if (!id || ownerIds(env).includes(id)) return null;
  return ready(env, async () => {
    if (action !== "link" && data.get("confirm") !== "yes") return list(env, { error: "יש לסמן את תיבת האישור." });
    if (action === "add") {
      const account = await accountById(env, id);
      if (!account) return null;
      await giveAccess(env, user, account, "member.add");
      return { location: membersPath + "?done=added" };
    }
    if (!(await savedMembers(env)).some(row => row.account_id === id)) return null;
    if (action === "link") {
      if ((await sendLink(env, id)).status) return null;
      await audit(env, user, "member.link", id).run();
      return { location: membersPath + "?done=link" };
    }
    // Their AI apps are disconnected too, so that nothing comes back if they get access again.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM admin_members WHERE account_id = ?").bind(id),
      env.DB.prepare("DELETE FROM mcp_connections WHERE admin_id = ?").bind(id),
      audit(env, user, "member.remove", id),
    ]);
    return { location: membersPath + "?done=removed" };
  });
}
