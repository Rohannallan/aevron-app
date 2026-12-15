-- Original uploaded / pasted source preserved on parent ideas after decomposition
ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS source_text text;

NOTIFY pgrst, 'reload schema';
