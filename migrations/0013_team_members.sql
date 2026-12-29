-- The people on /faculty, edited at /admin/team. `part` is middle, elementary or both (src/team.mjs).
-- They replace the page `team` of 0011_pages.sql, which the site no longer shows. The row is the one person on it.
CREATE TABLE team_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  part TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO team_members (name, role, images, part, published, position) VALUES ('ארי נירון', 'מנהל בית הספר', '[{"url":"/images/elementary-team-door.webp","alt":"איור של חלל עבודה בבית הספר"}]', 'both', 1, 1);
