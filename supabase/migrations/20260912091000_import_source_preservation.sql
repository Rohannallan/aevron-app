-- Existing rows remain unknown; never fabricate original source provenance.
ALTER TABLE public.import_sessions ADD COLUMN IF NOT EXISTS source_content text;
ALTER TABLE public.import_sessions ADD COLUMN IF NOT EXISTS normalized_content text;
COMMENT ON COLUMN public.import_sessions.source_content IS
  'Original uploaded or pasted source; governed by import_sessions ownership RLS.';
COMMENT ON COLUMN public.import_sessions.normalized_content IS
  'Extraction input preserving speaker labels. Importing a source does not establish user belief.';
