-- Writer behavioural events for passive interaction tracking

CREATE TABLE IF NOT EXISTS public.behavioral_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'opened_development',
    'ignored_development',
    'opened_connection',
    'ignored_connection',
    'started_session',
    'confirmed_synthesis',
    'rejected_synthesis'
  )),
  idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  session_id uuid REFERENCES public.exploration_sessions(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS behavioral_events_user_id_idx
  ON public.behavioral_events(user_id);

CREATE INDEX IF NOT EXISTS behavioral_events_user_created_at_idx
  ON public.behavioral_events(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS behavioral_events_event_type_idx
  ON public.behavioral_events(event_type);

CREATE INDEX IF NOT EXISTS behavioral_events_idea_id_idx
  ON public.behavioral_events(idea_id)
  WHERE idea_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS behavioral_events_session_id_idx
  ON public.behavioral_events(session_id)
  WHERE session_id IS NOT NULL;

ALTER TABLE public.behavioral_events ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users can view their own behavioral events"
    ON public.behavioral_events FOR SELECT
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own behavioral events"
    ON public.behavioral_events FOR INSERT
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;
