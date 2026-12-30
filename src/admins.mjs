// Who may manage the site and what each person may do, and the log of what they changed. Shared by the admin pages and the MCP server.
// Owners are the account ids in the ADMIN_USERS secret. They choose the members and their permissions, which are kept in the database.
export const ownerIds = env => (env.ADMIN_USERS || "").split(",").map(id => id.trim()).filter(Boolean);

const isOwner = (user, env) => ownerIds(env).includes(user.id);

// The parts of the admin that an owner gives to a member, each with a level.
export const areas = {
  events: { name: "מפגשים", hint: "גם מקומות, קבוצות וואטסאפ, קישורים ו־QR" },
  pages: { name: "עמודים", hint: "הטקסטים והתמונות בעמודי בית הספר" },
  team: { name: "צוות", hint: "האנשים בעמוד הצוות" },
};
export const levels = { none: "בלי גישה", view: "צפייה בלבד", edit: "עריכה" };

// Before a migration has run there are owners only. Any other failure throws, and lets nobody in.
export const withoutTable = fallback => error => {
  if (/no such (table|column)|has no column/i.test(error.message)) return fallback;
  throw error;
};

// The saved permissions of a member. Nothing saved means a member from before 0015_member_permissions.sql, with full access.
// Anything that cannot be read gives nothing.
export function permissionsOf(saved) {
  if (saved === null || saved === undefined) return { people: false, full: true, ai: true };
  let found;
  try {
    found = JSON.parse(saved);
  } catch {
    found = null;
  }
  // Who manages people could give any access, so that comes with full access.
  const people = found?.people === true;
  return { people, full: people || found?.full === true, ai: found?.ai === true,
    ...Object.fromEntries(Object.keys(areas).map(area => [area, Object.hasOwn(levels, found?.[area]) ? found[area] : "none"])) };
}

// What this person may do, or null for a person who is not in the admin. It is read again on every request.
export async function accessOf(user, env) {
  if (!user?.id) return null;
  if (isOwner(user, env)) return { owner: true, full: true, ai: true };
  // With * the query also works before the column is there.
  const find = async () => env.DB.prepare("SELECT * FROM admin_members WHERE account_id = ?").bind(user.id).first();
  const row = await find().catch(withoutTable(null));
  return row ? permissionsOf(row.permissions) : null;
}

// Whether a person with `access` may view or edit an area. Besides `areas` there are four that are not levels:
// "family" (registrations, forms and reports) for full admins only, "people" for owners and
// the managers they chose, "owner" for owners only, and "ai" for whoever may connect apps.
export function can(user, area, level = "view") {
  const access = user?.access;
  if (!access) return false;
  if (access.owner) return true;
  if (area === "owner") return false;
  if (area === "people") return access.people;
  if (area === "ai") return access.ai;
  if (access.full) return true;
  return access[area] === "edit" || (level === "view" && access[area] === "view");
}

// Every change is saved together with a row that says who made it.
export const audit = (env, user, action, target) => target === undefined
  ? env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, last_insert_rowid())").bind(user.id, user.email, action)
  : env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, ?)").bind(user.id, user.email, action, target);
