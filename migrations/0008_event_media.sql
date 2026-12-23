-- Two optional images per event (a background and a logo) and optional questions and answers.
-- The images are small (the admin page shrinks them before upload), so they are kept here as base64.
CREATE TABLE event_images (
  event_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('background', 'logo')),
  type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  hash TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, kind)
);
-- A JSON list of { "question", "answer" }.
ALTER TABLE events ADD COLUMN faq TEXT NOT NULL DEFAULT '[]';
