-- Adaptive Feedback System: feedback columns, cognitive_map_history, indexes, RLS
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS

-- ─── developments ─────────────────────────────────────────────────────────────

ALTER TABLE public.developments
  ADD COLUMN IF NOT EXISTS feedback text
    CHECK (feedback IN ('positive', 'negative'))
    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS feedback_reason text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS feedback_given_at timestamptz DEFAULT NULL;

-- Denormalize owner for (user_id, feedback*) indexes (mirrors knowledge_graph_edges / 026)
ALTER TABLE public.developments
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

UPDATE public.developments d
SET user_id = i.user_id
FROM public.ideas i
WHERE i.id = d.idea_id
  AND d.user_id IS NULL;

CREATE OR REPLACE FUNCTION public.set_development_user_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_id IS NULL THEN
    SELECT i.user_id INTO NEW.user_id
    FROM public.ideas i
    WHERE i.id = NEW.idea_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS developments_set_user_id ON public.developments;
CREATE TRIGGER developments_set_user_id
  BEFORE INSERT OR UPDATE ON public.developments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_development_user_id();

-- ─── knowledge_graph_edges ──────────────────────────────────────────────────────

ALTER TABLE public.knowledge_graph_edges
  ADD COLUMN IF NOT EXISTS feedback text
    CHECK (feedback IN ('helpful', 'not_helpful'))
    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS feedback_given_at timestamptz DEFAULT NULL;

-- ─── syntheses ──────────────────────────────────────────────────────────────────

ALTER TABLE public.syntheses
  ADD COLUMN IF NOT EXISTS surprise_reaction text
    CHECK (surprise_reaction IN ('yes_new', 'partially', 'already_knew'))
    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS surprise_given_at timestamptz DEFAULT NULL;

-- Stage 2C: authenticated users update their own synthesis feedback
DROP POLICY IF EXISTS "Users update own syntheses" ON public.syntheses;
CREATE POLICY "Users update own syntheses"
  ON public.syntheses FOR UPDATE
  USING (auth.uid() = user_id);

-- ─── exploration_sessions ───────────────────────────────────────────────────────

ALTER TABLE public.exploration_sessions
  ADD COLUMN IF NOT EXISTS session_moved text
    CHECK (session_moved IN ('yes', 'no'))
    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS session_moved_given_at timestamptz DEFAULT NULL;

-- ─── user_profiles ──────────────────────────────────────────────────────────────

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS development_feedback_yes_count integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS feedback_active boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS feedback_phase text
    CHECK (feedback_phase IN ('learning', 'confident', 'recalibrating'))
    DEFAULT 'learning',
  ADD COLUMN IF NOT EXISTS feedback_phase_updated_at timestamptz DEFAULT NULL;

-- ─── cognitive_map_history ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.cognitive_map_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cognitive_map jsonb NOT NULL,
  model_confidence float NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cognitive_map_history_user_id_created_at_idx
  ON public.cognitive_map_history (user_id, created_at DESC);

-- ─── feedback query indexes ───────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS developments_user_id_feedback_idx
  ON public.developments (user_id, feedback)
  WHERE feedback IS NOT NULL;

CREATE INDEX IF NOT EXISTS developments_user_id_feedback_given_at_idx
  ON public.developments (user_id, feedback_given_at)
  WHERE feedback_given_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS knowledge_graph_edges_user_id_feedback_idx
  ON public.knowledge_graph_edges (user_id, feedback)
  WHERE feedback IS NOT NULL;

CREATE INDEX IF NOT EXISTS syntheses_user_id_surprise_reaction_idx
  ON public.syntheses (user_id, surprise_reaction)
  WHERE surprise_reaction IS NOT NULL;

-- ─── RLS: cognitive_map_history ─────────────────────────────────────────────────
-- SELECT for authenticated users; INSERT/UPDATE only via service role (no policies)

ALTER TABLE public.cognitive_map_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users see own cognitive map history" ON public.cognitive_map_history;
CREATE POLICY "Users see own cognitive map history"
  ON public.cognitive_map_history FOR SELECT
  USING (auth.uid() = user_id);
