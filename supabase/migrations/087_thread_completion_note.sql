-- Phase 3 PM corrections: completion/archive note (required sentence on
-- deliberate delivered or archived). Column on threads — one terminal note per
-- arc, same lifecycle as status; satellite table would over-model a single
-- sentence.

ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS completion_note text;

ALTER TABLE public.threads DROP CONSTRAINT IF EXISTS threads_completion_note_length;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_completion_note_length CHECK (
    completion_note IS NULL OR (
      char_length(completion_note) >= 1 AND char_length(completion_note) <= 500
    )
  );

NOTIFY pgrst, 'reload schema';
