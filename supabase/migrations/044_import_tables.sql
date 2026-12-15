-- Memory Import: sessions, candidates, ideas attribution

CREATE TABLE IF NOT EXISTS public.import_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_name text,
  source_type text,
  status text NOT NULL DEFAULT 'parsing'
    CHECK (status IN ('parsing', 'extracting', 'scoring', 'updating_map', 'complete', 'failed')),
  ideas_extracted int NOT NULL DEFAULT 0,
  ideas_approved int NOT NULL DEFAULT 0,
  cognitive_map_updated boolean NOT NULL DEFAULT false,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.imported_idea_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  import_session_id uuid NOT NULL REFERENCES public.import_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  raw_content text NOT NULL,
  suggested_agent_type text NOT NULL DEFAULT 'developer',
  source_context text NOT NULL DEFAULT '',
  potential_bucket text NOT NULL
    CHECK (potential_bucket IN ('high', 'worth_developing', 'low')),
  scoring_rationale text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'skipped')),
  idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS import_session_id uuid REFERENCES public.import_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS import_sessions_user_id_created_at_idx
  ON public.import_sessions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS imported_idea_candidates_session_id_idx
  ON public.imported_idea_candidates (import_session_id);

CREATE INDEX IF NOT EXISTS imported_idea_candidates_user_id_idx
  ON public.imported_idea_candidates (user_id);

ALTER TABLE public.import_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imported_idea_candidates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users see own import sessions"
  ON public.import_sessions FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own import sessions"
  ON public.import_sessions FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own import sessions"
  ON public.import_sessions FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users see own import candidates"
  ON public.imported_idea_candidates FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own import candidates"
  ON public.imported_idea_candidates FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own import candidates"
  ON public.imported_idea_candidates FOR UPDATE
  USING (auth.uid() = user_id);

-- Ensure PostgREST picks up new tables immediately after migration.
NOTIFY pgrst, 'reload schema';
