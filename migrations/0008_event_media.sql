-- Two optional images per event (a background and a logo) and optional questions and answers.
-- The image files are in the R2 bucket bound as IMAGES. These rows say which file belongs to which event.
CREATE TABLE event_images (
  event_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('background', 'logo')),
  type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  hash TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, kind)
);
-- A JSON list of { "question", "answer" }.
ALTER TABLE events ADD COLUMN faq TEXT NOT NULL DEFAULT '[]';
