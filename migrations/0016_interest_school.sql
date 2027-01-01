-- The municipality asked for the current school and how well the family knows democratic education.
-- Nullable columns, so forms from before this change stay as they are.
ALTER TABLE interest ADD COLUMN current_school TEXT;
ALTER TABLE interest ADD COLUMN familiarity TEXT;
ALTER TABLE interest_updates ADD COLUMN current_school TEXT;
ALTER TABLE interest_updates ADD COLUMN familiarity TEXT;
