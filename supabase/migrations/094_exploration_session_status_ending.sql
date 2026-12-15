-- Phase 3f-i: session end and extraction completion are separate events.
-- 'ending' = the thinker closed the session; extraction has not finished yet.
-- 'completed' still means extraction already ran. 'abandoned' is unchanged.

ALTER TABLE public.exploration_sessions
  DROP CONSTRAINT IF EXISTS exploration_sessions_status_check;

ALTER TABLE public.exploration_sessions
  ADD CONSTRAINT exploration_sessions_status_check
    CHECK (status IN ('active', 'ending', 'completed', 'abandoned'));

COMMENT ON COLUMN public.exploration_sessions.status IS
  'active = in progress; ending = user closed, extraction still running; completed = extraction finished; abandoned = unused (inactivity, later phase).';

NOTIFY pgrst, 'reload schema';
