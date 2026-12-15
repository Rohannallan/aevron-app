-- import_sessions may have been created before error_message was added to 044.
-- CREATE TABLE IF NOT EXISTS does not backfill missing columns on existing tables.

ALTER TABLE public.import_sessions
  ADD COLUMN IF NOT EXISTS error_message text;

NOTIFY pgrst, 'reload schema';
