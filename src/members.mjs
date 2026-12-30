// People who may use the admin (/admin/members), for owners and the managers they chose. Only an owner makes somebody a manager,
// and a manager cannot change another manager or their own row. The accounts live in the auth service, which the
// Worker asks with a token of its own (AUTH_ADMIN_TOKEN). Which of them get in, and what they may do, is kept here, in admin_members.
import { accessTabs, appLogo, peoplePath, permissionBadges, permissionFields, readPermissions, welcomeCard } from "./access.mjs";
import { audit, can, ownerIds, permissionsOf, withoutTable } from "./admins.mjs";
import { connections } from "./mcp-auth.mjs";
import { escapeHtml, text } from "./http.mjs";
import { badge, card, confirmForm, emptyState, icon, pageHeader } from "./admin-ui.mjs";

export const membersPath = peoplePath;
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
  const { results } = await env.DB.prepare("SELECT account_id, email, permissions FROM admin_members ORDER BY created_at, account_id").bind().all();
  return results;
};

const giveAccess = (env, user, { id, email }, permissions, action) => env.DB.batch([
  env.DB.prepare("INSERT INTO admin_members (account_id, email, added_by, permissions) VALUES (?, ?, ?, ?) ON CONFLICT (account_id) DO NOTHING")
    .bind(id, email, user.id, JSON.stringify(permissions)),
  audit(env, user, action, id),
]);

// Without "ai" the connections go too, so that nothing comes back when it is turned on again.
const changePermissions = (env, user, id, permissions) => env.DB.batch([
  env.DB.prepare("UPDATE admin_members SET permissions = ? WHERE account_id = ?").bind(JSON.stringify(permissions), id),
  ...(permissions.ai ? [] : [env.DB.prepare("DELETE FROM mcp_connections WHERE admin_id = ?").bind(id)]),
  audit(env, user, permissions.people ? "member.manager" : "member.permissions", id),
]);

const day = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", dateStyle: "medium" });
// The service writes times in UTC, with or without the T and the Z.
const time = value => Date.parse(/Z$|[+-]\d\d:\d\d$/.test(value ?? "") ? value : String(value).replace(" ", "T") + "Z");
const lastSignIn = account => account.lastLoginAt ? day.format(time(account.lastLoginAt)) : "עדיין לא";
const who = (email, name) => `<bdi>${escapeHtml(email)}</bdi>${name ? `<div class="place">${escapeHtml(name)}</div>` : ""}`;
const suspended = account => account.status === "suspended" ? " " + badge("warn", "מושעה בשירות הכניסה") : "";

const row = (person, state, actions) => `<li><div class="person">${person}</div><div class="state">${state}</div>${actions}</li>`;

const ownerRow = ({ id, email, account }) => row(who(account?.email ?? email ?? id, account?.displayName), badge("ok", "אחראי האתר") + (account ? suspended(account) : ""), "<small>גישה מלאה, וגם ניהול הרשאות</small>");

const appRow = app => `<li>${appLogo(app.name)}<div class="app-name"><strong>${escapeHtml(app.name)}</strong></div>${confirmForm(`/admin/connections/${app.id}/delete`, "לנתק", "ניתוק", " ghost")}</li>`;

// `account` is undefined when the auth service could not be asked, and null when it no longer has the account.
function memberRow({ id, email, permissions, account, apps, open }, user) {
  const state = account === null ? badge("warn", "החשבון נמחק") : account ? (account.lastLoginAt ? "" : badge("", "ההזמנה ממתינה")) + suspended(account) : "";
  // The same rule as mayChange below, which is the real check.
  if (permissions.people && !can(user, "owner")) return `<div class="person-locked">${who(account?.email ?? email, account?.displayName)}<span class="state">${state}${permissionBadges(permissions)}</span></div>`;
  return `<details class="fold person-fold" id="person-${id}"${open ? " open" : ""}><summary><span>${who(account?.email ?? email, account?.displayName)}</span>
<span class="state">${state}${permissionBadges(permissions)}</span>${icon("open")}</summary><div class="fold-body">
<form method="post" action="${membersPath}/${id}/permissions">${permissionFields(permissions, can(user, "owner"))}<div class="form-end"><button class="btn primary" type="submit">שמירת הרשאות</button></div></form>
${apps.length ? `<div><h3>אפליקציות מחוברות</h3><ul class="app-list">${apps.map(appRow).join("")}</ul></div>` : ""}
<div class="person-end">${account ? `<small>כניסה אחרונה: ${lastSignIn(account)}</small><form method="post" action="${membersPath}/${id}/link"><button class="btn small ghost">שליחת קישור לסיסמה</button></form>` : ""}
${confirmForm(`${membersPath}/${id}/remove`, "להסיר", "הסרת גישה", " ghost")}</div></div></details>`;
}

const otherRow = (account, tried, user) => `<details class="fold person-fold"${tried ? " open" : ""}><summary><span>${who(account.email, account.displayName)}</span><span class="state">${suspended(account)}<small>כניסה אחרונה: ${lastSignIn(account)}</small></span>${icon("open")}</summary>
<div class="fold-body"><form method="post" action="${membersPath}/${account.id}/add">${permissionFields(tried, can(user, "owner"))}<div class="confirm form-end"><label><input type="checkbox" name="confirm" value="yes" required> בדקתי עם האדם עצמו</label>
<button class="btn primary">מתן גישה</button></div></form></div></details>`;

const inviteForm = (user, { email = "", name = "", permissions } = {}) => card("הזמנת אדם", `<form method="post" action="${membersPath}">
<div class="fields"><label class="field">דוא״ל<input type="email" name="email" dir="ltr" maxlength="254" autocomplete="off" required value="${escapeHtml(email)}"></label>
<label class="field">שם (רשות)<input name="name" maxlength="80" autocomplete="off" value="${escapeHtml(name)}"></label></div>
<p class="field permissions-title">מה יהיה מותר?</p>${permissionFields(permissions, can(user, "owner"))}
<div class="form-end"><button class="btn primary" type="submit">שליחת הזמנה</button></div></form>`, {
  hint: "נשלח דוא״ל עם קישור לבחירת סיסמה, תקף לשעה. אחריה אפשר להשתמש ב״שכחתי סיסמה״ בעמוד הכניסה.",
});

const header = user => pageHeader("אנשים והרשאות", { description: "מי נכנס לניהול ומה מותר לכל אדם. ההרשאות חלות גם על אפליקציות ה־AI שהאדם מחבר.",
  actions: `<a class="btn" href="/admin/help#people">${icon("help")}מדריכים</a>` }) + accessTabs(user, membersPath);

const notices = {
  invited: "ההזמנה נשלחה.", link: "הקישור נשלח.", added: "הגישה ניתנה.", removed: "הגישה הוסרה.", permissions: "ההרשאות נשמרו וחלות מעכשיו.",
  unsent: "הגישה ניתנה, אבל הדוא״ל לא נשלח. אפשר לשלוח שוב מהרשימה.",
};

const noToken = "חסר המפתח לשירות הכניסה (AUTH_ADMIN_TOKEN), ולכן אי אפשר להזמין אנשים. את ההרשאות של מי שכבר ברשימה אפשר לשנות. ההוראות ב־AGENTS.md.";
const badToken = "שירות הכניסה לא קיבל את המפתח, כנראה כי פג תוקפו. צריך ליצור מפתח חדש ולשמור אותו ב־AUTH_ADMIN_TOKEN. את ההרשאות של מי שכבר ברשימה אפשר לשנות. ההוראות ב־AGENTS.md.";

// What the auth service knows. Without a working token the list and its permissions still show.
async function fromService(env, ids, search) {
  if (!env.AUTH_ADMIN_TOKEN) return { problem: noToken };
  try {
    const [accounts, found] = await Promise.all([
      Promise.all(ids.map(id => accountById(env, id))),
      service(env, "?" + new URLSearchParams({ limit: shownAccounts, ...(search && { search }) })),
    ]);
    return { accounts: new Map(ids.map((id, at) => [id, accounts[at] ?? null])), found };
  } catch (error) {
    if (!(error instanceof TokenRefused)) throw error;
    console.error(error.message);
    return { problem: badToken };
  }
}

// `search` shows one address among the accounts without access, after an invitation to an address that has one.
// `tried` holds the permissions that were sent for one person, when they could not be saved.
async function list(env, user, { notice, error, values, tried, search = "", status = error ? 400 : 200 } = {}) {
  const saved = await savedMembers(env);
  const owners = ownerIds(env);
  const members = saved.filter(row => !owners.includes(row.account_id));
  const ids = [...owners, ...members.map(row => row.account_id)];
  const [{ accounts, found, problem }, apps] = await Promise.all([fromService(env, ids, search), connections(env, user)]);
  const known = new Set(ids);
  const others = found?.data.filter(account => !known.has(account.id)) ?? [];
  const sent = id => tried?.id === id ? tried.permissions : undefined;
  return { title: "אנשים והרשאות", status, content: `${header(user)}
${Object.hasOwn(notices, notice ?? "") ? `<p class="notice${notice === "unsent" ? " warn" : ""}" role="status">${notices[notice]}</p>` : ""}
${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ""}
${card("עם גישה", `<ul class="app-list members">${owners.map(id => ownerRow({ id, email: id === user.id ? user.email : undefined, account: accounts?.get(id) })).join("")}</ul>
<div class="person-list">${members.map(({ account_id: id, email, permissions }) => memberRow({ id, email, permissions: sent(id) ?? permissionsOf(permissions), open: Boolean(sent(id)),
    account: accounts?.get(id), apps: apps.filter(app => app.admin_id === id) }, user)).join("")}</div>`, { flush: true, hint: "לחיצה על אדם פותחת את ההרשאות שלו." })}
${problem ? `<p class="notice warn">${problem}</p>` : inviteForm(user, values) + welcomeCard()}
${others.length ? card("חשבונות בלי גישה", `<div class="person-list">${others.map(account => otherRow(account, sent(account.id), user)).join("")}</div>`, {
    flush: true, hint: `כל אחד יכול לפתוח חשבון בשירות הכניסה, גם עם כתובת של אדם אחר. לכן לפני מתן גישה צריך לבדוק עם האדם עצמו.${
      found.total > found.data.length ? ` מוצגים ${shownAccounts} החשבונות האחרונים.` : ""}` }) : ""}` };
}

const ownerOnly = "רק אחראי האתר יכולים לתת או לשנות הרשאה לניהול אנשים.";

const readInvitation = data => {
  const { values: permissions, error } = readPermissions(data);
  const values = { email: text(data.get("email")).toLowerCase(), name: text(data.get("name")), permissions };
  const valid = values.email.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]+$/.test(values.email) && values.name.length <= 80;
  return { values, error: valid ? error : "יש למלא כתובת דוא״ל תקינה, ושם עד 80 תווים." };
};

async function invite(env, user, data) {
  const { values, error: problem } = readInvitation(data);
  const error = problem || (values.permissions.people && !can(user, "owner") ? ownerOnly : "");
  if (error) return list(env, user, { values, error });
  await savedMembers(env); // Fails before an account is made, when the table is not ready.
  // Nobody learns this password: the person chooses one through the link. It replaces the password that the service
  // would otherwise bring back for an address whose account was deleted.
  const password = [...crypto.getRandomValues(new Uint8Array(24))].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const { data: account, status } = await service(env, "", "POST", { email: values.email, password, displayName: values.name });
  // An account that was there before may belong to somebody else, who is perhaps still signed in to it.
  // So an invitation gives access to a new account only. The owner checks any other with the person.
  if (status === 409 || (account && !(Date.now() - time(account.createdAt) < 2 * 60 * 1000))) {
    return list(env, user, { values, search: values.email, status: 409,
      error: "לכתובת הזו כבר יש חשבון, ולכן לא נשלחה הזמנה. אם אין לו גישה, אפשר לתת אותה ברשימה למטה אחרי בדיקה עם האדם." });
  }
  if (!account) throw new Error("The auth service did not create the account");
  await giveAccess(env, user, account, values.permissions, "member.invite");
  const sent = await sendLink(env, account.id).then(answer => !answer.status, failure => {
    console.error("The invitation was not sent:", failure.message);
    return false;
  });
  return { location: `${membersPath}?done=${sent ? "invited" : "unsent"}` };
}

// Runs a view or a change, and explains on the page what is not set up.
async function ready(env, user, work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TokenRefused) return list(env, user, { status: 503 });
    return withoutTable({ title: "אנשים והרשאות", status: 503, content: header(user) + card("", emptyState("parents", "העמוד עדיין לא הוגדר",
      "חסרה הטבלה admin_members או העמודה permissions שלה (0014 ו־0015). ההוראות ב־AGENTS.md.")) })(error);
  }
}

// What to show for an address, or null when it does not exist.
export const membersView = async (env, user, url) => url.pathname === membersPath
  ? ready(env, user, () => list(env, user, { notice: url.searchParams.get("done") })) : null;

// A change answers with the address to go to, or with the page and what is wrong.
export async function membersChange(env, user, route, data) {
  const needsToken = work => env.AUTH_ADMIN_TOKEN ? work() : list(env, user, { status: 503 });
  if (route === membersPath) return ready(env, user, () => needsToken(() => invite(env, user, data)));
  const [, id, action] = route.match(/^\/admin\/members\/([\w-]{1,64})\/(add|permissions|remove|link)$/) || [];
  if (!id || ownerIds(env).includes(id)) return null;
  return ready(env, user, async () => {
    const chosen = ["add", "permissions"].includes(action) ? readPermissions(data) : null;
    const tried = chosen && { id, permissions: chosen.values };
    if (["add", "remove"].includes(action) && data.get("confirm") !== "yes") return list(env, user, { error: "יש לסמן את תיבת האישור.", tried });
    if (chosen?.values.people && !can(user, "owner")) return list(env, user, { error: ownerOnly, status: 403 });
    if (chosen?.error) return list(env, user, { error: chosen.error, tried });
    if (action === "add") return needsToken(async () => {
      const account = await accountById(env, id);
      if (!account) return null;
      await giveAccess(env, user, account, chosen.values, "member.add");
      return { location: membersPath + "?done=added" };
    });
    const member = (await savedMembers(env)).find(row => row.account_id === id);
    if (!member) return null;
    if (permissionsOf(member.permissions).people && !can(user, "owner")) return list(env, user, { error: ownerOnly, status: 403 });
    if (action === "permissions") {
      await changePermissions(env, user, id, chosen.values);
      return { location: membersPath + "?done=permissions#person-" + id };
    }
    if (action === "link") return needsToken(async () => {
      if ((await sendLink(env, id)).status) return null;
      await audit(env, user, "member.link", id).run();
      return { location: membersPath + "?done=link" };
    });
    // Their AI apps are disconnected too, so that nothing comes back if they get access again.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM admin_members WHERE account_id = ?").bind(id),
      env.DB.prepare("DELETE FROM mcp_connections WHERE admin_id = ?").bind(id),
      audit(env, user, "member.remove", id),
    ]);
    return { location: membersPath + "?done=removed" };
  });
}
