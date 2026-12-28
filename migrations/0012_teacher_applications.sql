-- Teachers who want to join the team (/teachers). Personal data: treat it like `interest`.
CREATE TABLE teacher_applications (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  school TEXT NOT NULL,
  subjects TEXT NOT NULL,
  about TEXT,
  notice_version TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(phone IS NOT NULL OR email IS NOT NULL)
);
