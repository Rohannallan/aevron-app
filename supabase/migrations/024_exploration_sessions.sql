-- Exploration sessions: guided idea exploration with turn-based state

CREATE TABLE IF NOT EXISTS public.exploration_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  entry_angle text NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('angle', 'question')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned')),
  state jsonb NOT NULL DEFAULT '{
    "current_focus": null,
    "positions_taken": [],
    "topics_circled": {},
    "contradictions_flagged": [],
    "connections_surfaced": [],
    "key_conclusions": [],
    "compressed_history": null,
    "compression_turn": 0
  }'::jsonb,
  static_context jsonb,
  turn_count integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.session_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.exploration_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  turn_number integer NOT NULL,
  retrieved_idea_ids uuid[] DEFAULT '{}',
  search_ran boolean NOT NULL DEFAULT false,
  search_query text,
  search_results jsonb,
  state_delta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS session_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.developments
  ADD COLUMN IF NOT EXISTS session_thesis text;

ALTER TABLE public.knowledge_graph_edges
  ADD COLUMN IF NOT EXISTS session_reinforced boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS exploration_sessions_user_id_idx ON public.exploration_sessions(user_id);
CREATE INDEX IF NOT EXISTS exploration_sessions_idea_id_idx ON public.exploration_sessions(idea_id);
CREATE INDEX IF NOT EXISTS exploration_sessions_status_idx ON public.exploration_sessions(status);
CREATE INDEX IF NOT EXISTS session_messages_session_id_idx ON public.session_messages(session_id);
CREATE INDEX IF NOT EXISTS session_messages_turn_number_idx ON public.session_messages(session_id, turn_number);

ALTER TABLE public.exploration_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_messages ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users can view their own sessions"
    ON public.exploration_sessions FOR SELECT
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own sessions"
    ON public.exploration_sessions FOR INSERT
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can update their own sessions"
    ON public.exploration_sessions FOR UPDATE
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can view their own session messages"
    ON public.session_messages FOR SELECT
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own session messages"
    ON public.session_messages FOR INSERT
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE OR REPLACE FUNCTION public.update_exploration_sessions_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_exploration_sessions_updated_at ON public.exploration_sessions;
CREATE TRIGGER set_exploration_sessions_updated_at
  BEFORE UPDATE ON public.exploration_sessions
  FOR EACH ROW EXECUTE FUNCTION public.update_exploration_sessions_updated_at();
