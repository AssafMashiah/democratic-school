-- The schools of Herzliya for the question "מוסד חינוכי נוכחי" on the interest form, edited at /admin/schools.
-- The first list is from the municipality's education site (edu.herzliya.muni.il), 1 January 2027.
CREATE TABLE schools (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO schools (name) VALUES
  ('אבני דרך (מונטסורי)'), ('אילנות'), ('אלון'), ('בית החינוך הדמוקרטי ע״ש יאנוש קורצ׳אק'), ('בן צבי'),
  ('בר אילן (ממ״ד)'), ('ברנדיס'), ('ברנר'), ('גורדון לאומנויות'), ('הנדיב'), ('ויצמן'), ('וולפסון (חרדי)'),
  ('יוחנני'), ('יצחק שמיר'), ('לב טוב'), ('נבון'), ('נוף ים'), ('נעמי שמר'), ('נתיב (חינוך מיוחד)'),
  ('פלג לשפות ותרבויות'), ('רמב״ם (מסורתי דתי ברוח המונטסורי)'), ('שז״ר'),
  ('חט״ב אלתרמן'), ('חט״ב בן גוריון'), ('חט״ב הנגיד'), ('חט״ב זאב'), ('חט״ב יד גיורא'), ('חט״ב סמדר'),
  ('חט״ב רעות'), ('חט״ב ותיכון אחיה (דתי)');
