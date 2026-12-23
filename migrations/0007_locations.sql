-- Saved places for the event form, and where Google Maps should lead for each event.
-- An event keeps its own copy of the place, so changing or deleting a saved place does not change it.
CREATE TABLE locations (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  google_address TEXT NOT NULL DEFAULT '',
  map_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE events ADD COLUMN google_address TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN map_url TEXT NOT NULL DEFAULT '';
INSERT INTO locations (name, google_address) VALUES (
  'בית החינוך הדמוקרטי ע״ש יאנוש קורצ׳אק, פארק הרצליה שלב ב׳, ז׳בוטינסקי 29, הרצליה 4680001',
  'Jabotinski St 29, Herzliya, 4680001, Israel'
);
