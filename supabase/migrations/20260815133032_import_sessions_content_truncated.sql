-- Whether extraction/scoring saw less thinker text than was available.
-- Computed in runImporter after chunking, not from raw file size in the API route.

ALTER TABLE public.import_sessions
  ADD COLUMN IF NOT EXISTS content_truncated boolean NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';
