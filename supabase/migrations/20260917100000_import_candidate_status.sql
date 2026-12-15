-- Live check used pending/approved/rejected; app skip writes skipped.
ALTER TABLE public.imported_idea_candidates
  DROP CONSTRAINT IF EXISTS imported_idea_candidates_status_check;

ALTER TABLE public.imported_idea_candidates
  ADD CONSTRAINT imported_idea_candidates_status_check
  CHECK (status IN ('pending', 'approved', 'skipped', 'rejected'));

NOTIFY pgrst, 'reload schema';
