-- Free exploration sessions: optional idea link and entry_type 'free'

ALTER TABLE public.exploration_sessions
  ALTER COLUMN idea_id DROP NOT NULL;

ALTER TABLE public.exploration_sessions
  DROP CONSTRAINT IF EXISTS exploration_sessions_entry_type_check;

ALTER TABLE public.exploration_sessions
  ADD CONSTRAINT exploration_sessions_entry_type_check
    CHECK (entry_type IN ('angle', 'question', 'free'));
