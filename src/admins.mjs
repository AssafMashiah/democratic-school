// Who may manage the site, and the log of what they changed. Shared by the admin pages and the MCP server.
// Owners are the account ids in the ADMIN_USERS secret. They choose the members, who are kept in the database.
export const ownerIds = env => (env.ADMIN_USERS || "").split(",").map(id => id.trim()).filter(Boolean);

export const isOwner = (user, env) => ownerIds(env).includes(user.id);

// Before 0014_admin_members.sql has run there are owners only. Any other failure throws, and lets nobody in.
export const withoutTable = fallback => error => {
  if (/no such table/i.test(error.message)) return fallback;
  throw error;
};

export async function isAdmin(user, env) {
  if (!user?.id) return false;
  if (isOwner(user, env)) return true;
  const find = async () => env.DB.prepare("SELECT 1 AS found FROM admin_members WHERE account_id = ?").bind(user.id).first();
  return Boolean(await find().catch(withoutTable(null)));
}

// Every change is saved together with a row that says who made it.
export const audit = (env, user, action, target) => target === undefined
  ? env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, last_insert_rowid())").bind(user.id, user.email, action)
  : env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, ?)").bind(user.id, user.email, action, target);
