-- Drop the unique constraint on developments.idea_id
-- Agent 3 now inserts multiple versioned rows per idea (version_number, is_latest pattern)
-- The unique constraint on idea_id blocks any second development for the same idea
-- This migration removes it so versioning works correctly

ALTER TABLE public.developments
DROP CONSTRAINT IF EXISTS developments_idea_id_unique;
