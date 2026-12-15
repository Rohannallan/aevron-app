-- After 044, reload PostgREST schema cache so the API sees import_sessions immediately.
-- Safe to re-run.

NOTIFY pgrst, 'reload schema';
