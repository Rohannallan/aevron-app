-- File attachment capture: allow ideas.source = 'file' alongside capture and import.

ALTER TABLE public.ideas
  DROP CONSTRAINT IF EXISTS ideas_source_check;

ALTER TABLE public.ideas
  ADD CONSTRAINT ideas_source_check
  CHECK (source = ANY (ARRAY['capture'::text, 'import'::text, 'file'::text]));

NOTIFY pgrst, 'reload schema';
