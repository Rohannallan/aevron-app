-- Preferred natural language for Explorer replies, agent prose, and voice hints.
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS preferred_language text NOT NULL DEFAULT 'auto';

COMMENT ON COLUMN public.user_profiles.preferred_language IS
  'Natural language preference: auto | en | hi | hinglish | es | fr | de | pt | ar | zh | ja | ko | other. Auto matches the thinker''s latest message.';
