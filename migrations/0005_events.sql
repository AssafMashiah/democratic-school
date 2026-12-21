-- Events managed from /admin, registrations for them, and a log of every admin change.
-- event_registrations holds personal data. Dates and times are local to Israel.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  path TEXT,
  title TEXT NOT NULL,
  event_date TEXT NOT NULL,
  event_time TEXT,
  location TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  registration_open INTEGER NOT NULL DEFAULT 0,
  capacity INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE event_registrations (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL,
  contact_key TEXT NOT NULL,
  parent TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  guests INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  notice_version TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX event_registrations_contact ON event_registrations (event_id, contact_key);
CREATE TABLE admin_audit (
  id INTEGER PRIMARY KEY,
  admin_id TEXT NOT NULL,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- The event that was listed in src/community.mjs. It keeps its own page.
INSERT INTO events (path, title, event_date, location, details, published) VALUES (
  '/events/2026-12-27', 'חשיפת החטיבה למשפחות בהרצליה', '2026-12-27',
  'בית החינוך הדמוקרטי ע״ש יאנוש קורצ׳אק, פארק הרצליה שלב ב׳, ז׳בוטינסקי 29, הרצליה 4680001',
  'שעת המפגש תפורסם בהמשך.', 1
);
