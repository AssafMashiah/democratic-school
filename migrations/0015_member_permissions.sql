-- What a member of the admin may do, as JSON (src/admins.mjs). Empty for the members from before this column: they keep full access.
ALTER TABLE admin_members ADD COLUMN permissions TEXT;
