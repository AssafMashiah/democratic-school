-- Accounts of the auth service that may use the admin, added at /admin/members (src/members.mjs).
-- The ids in the ADMIN_USERS secret are the owners. They are not listed here, and only they change this list.
CREATE TABLE admin_members (
  account_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
