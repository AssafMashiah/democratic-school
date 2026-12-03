CREATE TABLE IF NOT EXISTS interest (
  fingerprint TEXT PRIMARY KEY,
  student TEXT NOT NULL,
  grade TEXT NOT NULL,
  city TEXT NOT NULL,
  street TEXT NOT NULL,
  house TEXT NOT NULL,
  apartment TEXT NOT NULL,
  parent TEXT NOT NULL,
  notice_version TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
);
