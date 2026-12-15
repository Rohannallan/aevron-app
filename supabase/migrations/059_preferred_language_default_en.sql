-- Default preferred language to English. Explicit settings still override.
ALTER TABLE public.user_profiles
  ALTER COLUMN preferred_language SET DEFAULT 'en';

COMMENT ON COLUMN public.user_profiles.preferred_language IS
  'Natural language preference: en | auto | hi | hinglish | es | fr | de | pt | ar | zh | ja | ko | other. Default en. Auto matches the thinker''s latest message; explicit values always win for agent/Explorer output.';

-- Users still on the old default who never chose a language get English.
UPDATE public.user_profiles
SET preferred_language = 'en'
WHERE preferred_language = 'auto';
