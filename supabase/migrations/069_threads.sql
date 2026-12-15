-- Continuity threads (capture arcs) — Pre/Post-Capture Thread Design P0
-- Distinct from exploration_projects / exploration session "threads".

CREATE TABLE IF NOT EXISTS public.threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  centroid vector(1536),
  domain_terms text[] NOT NULL DEFAULT '{}',
  open_tensions text[] NOT NULL DEFAULT '{}',
  resolved_fronts text[] NOT NULL DEFAULT '{}',
  live_question text,
  synthesis_updated_at timestamptz,
  capture_count int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'quiet', 'archived')),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT threads_title_length CHECK (char_length(title) >= 1 AND char_length(title) <= 200),
  CONSTRAINT threads_live_question_length CHECK (
    live_question IS NULL OR char_length(live_question) <= 500
  )
);

CREATE TABLE IF NOT EXISTS public.thread_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  position int NOT NULL,
  assignment_source text NOT NULL DEFAULT 'classifier'
    CHECK (assignment_source IN ('classifier', 'override', 'new_thread', 'batch')),
  layer1_score float,
  layer2_score float,
  combined_score float,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by text NOT NULL DEFAULT 'explicit'
    CHECK (confirmed_by IN ('explicit', 'timeout', 'override', 'batch')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (thread_id, idea_id),
  UNIQUE (idea_id)
);

-- δ = ||C_n − C_{n-1}|| logged on every confirm (fixed λ v1; calibrate drift-proportional later)
CREATE TABLE IF NOT EXISTS public.thread_centroid_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  delta float NOT NULL,
  capture_count_after int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS threads_user_id_idx
  ON public.threads(user_id);

CREATE INDEX IF NOT EXISTS threads_user_status_activity_idx
  ON public.threads(user_id, status, last_activity_at DESC);

CREATE INDEX IF NOT EXISTS threads_centroid_hnsw_idx
  ON public.threads USING hnsw (centroid vector_cosine_ops)
  WHERE centroid IS NOT NULL;

CREATE INDEX IF NOT EXISTS thread_memberships_thread_position_idx
  ON public.thread_memberships(thread_id, position);

CREATE INDEX IF NOT EXISTS thread_memberships_user_id_idx
  ON public.thread_memberships(user_id);

CREATE INDEX IF NOT EXISTS thread_centroid_moves_thread_created_idx
  ON public.thread_centroid_moves(thread_id, created_at DESC);

ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thread_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thread_centroid_moves ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users can view their own threads"
    ON public.threads FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own threads"
    ON public.threads FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can update their own threads"
    ON public.threads FOR UPDATE
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can delete their own threads"
    ON public.threads FOR DELETE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can view their own thread memberships"
    ON public.thread_memberships FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own thread memberships"
    ON public.thread_memberships FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can update their own thread memberships"
    ON public.thread_memberships FOR UPDATE
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can delete their own thread memberships"
    ON public.thread_memberships FOR DELETE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can view their own thread centroid moves"
    ON public.thread_centroid_moves FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own thread centroid moves"
    ON public.thread_centroid_moves FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE OR REPLACE FUNCTION public.update_threads_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_threads_updated_at ON public.threads;
CREATE TRIGGER set_threads_updated_at
  BEFORE UPDATE ON public.threads
  FOR EACH ROW EXECUTE FUNCTION public.update_threads_updated_at();

-- Match capture embedding against active/quiet thread centroids (Layer 1)
CREATE OR REPLACE FUNCTION public.match_thread_centroids(
  query_embedding vector(1536),
  match_user_id uuid,
  match_count int DEFAULT 5,
  min_similarity float DEFAULT 0.1
)
RETURNS TABLE (
  id uuid,
  title text,
  similarity float,
  domain_terms text[],
  live_question text,
  open_tensions text[],
  capture_count int,
  status text,
  last_activity_at timestamptz
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    t.id,
    t.title,
    1 - (t.centroid <=> query_embedding) AS similarity,
    t.domain_terms,
    t.live_question,
    t.open_tensions,
    t.capture_count,
    t.status,
    t.last_activity_at
  FROM public.threads t
  WHERE
    t.user_id = match_user_id
    AND t.centroid IS NOT NULL
    AND t.status IN ('active', 'quiet')
    AND 1 - (t.centroid <=> query_embedding) > min_similarity
  ORDER BY t.centroid <=> query_embedding
  LIMIT match_count;
$$;

NOTIFY pgrst, 'reload schema';
