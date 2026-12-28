-- WhatsApp groups to choose from in the event form, managed at /admin/groups.
-- An event points to its group, so a new invite link has to be changed in one place only.
-- An event without one leads to the main group of the site (src/community.mjs).
CREATE TABLE whatsapp_groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE events ADD COLUMN whatsapp_group_id INTEGER;
INSERT INTO whatsapp_groups (name, url) VALUES ('גני ילדים', 'https://chat.whatsapp.com/HW99sSxjnUR0mq1ZsIl5iz');
