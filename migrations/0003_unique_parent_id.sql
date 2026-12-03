CREATE UNIQUE INDEX IF NOT EXISTS interest_unique_parent_id
ON interest (parent_id)
WHERE parent_id IS NOT NULL AND parent_id <> '';
