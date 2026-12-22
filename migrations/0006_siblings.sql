-- interest_unique_parent_id allows one child per interest.parent_id. Another child of the same
-- parent keeps the ID here, so both children count and the index stays as it is.
ALTER TABLE interest ADD COLUMN sibling_parent_id TEXT;
CREATE INDEX interest_sibling_parent_id ON interest (sibling_parent_id) WHERE sibling_parent_id IS NOT NULL;
