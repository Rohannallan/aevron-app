-- Ambient intelligence cache: lazy digest built on return after absence

ALTER TABLE public.user_sessions
  ADD COLUMN IF NOT EXISTS previous_visited_at timestamptz,
  ADD COLUMN IF NOT EXISTS ambient_digest jsonb,
  ADD COLUMN IF NOT EXISTS ambient_digest_since timestamptz,
  ADD COLUMN IF NOT EXISTS ambient_digest_built_at timestamptz;

COMMENT ON COLUMN public.user_sessions.previous_visited_at IS
  'Timestamp before the current visit — used as the since boundary for while-you-were-away digests.';

COMMENT ON COLUMN public.user_sessions.ambient_digest IS
  'Cached cross-feature digest built lazily on return after absence.';
