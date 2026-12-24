// Who may manage the site, and the log of what they changed. Shared by the admin pages and the MCP server.
export const isAdmin = (user, env) => (env.ADMIN_USERS || "").split(",").map(id => id.trim()).filter(Boolean).includes(user.id);

// Every change is saved together with a row that says who made it.
export const audit = (env, user, action, target) => target === undefined
  ? env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, last_insert_rowid())").bind(user.id, user.email, action)
  : env.DB.prepare("INSERT INTO admin_audit (admin_id, admin_email, action, target_id) VALUES (?, ?, ?, ?)").bind(user.id, user.email, action, target);
