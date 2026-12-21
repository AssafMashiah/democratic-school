ALTER TABLE interest ADD COLUMN phone TEXT;
ALTER TABLE interest ADD COLUMN email TEXT;
CREATE TABLE parent_group (
  id INTEGER PRIMARY KEY, parent TEXT NOT NULL, phone TEXT, email TEXT,
  help TEXT, notice_version TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(phone IS NOT NULL OR email IS NOT NULL)
);
CREATE TABLE interest_updates (
  id INTEGER PRIMARY KEY, original_fingerprint TEXT NOT NULL,
  proposed_fingerprint TEXT NOT NULL, student TEXT, grade TEXT, city TEXT,
  street TEXT, house TEXT, apartment TEXT, parent TEXT, notice_version TEXT,
  parent_id TEXT, phone TEXT, email TEXT,
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
