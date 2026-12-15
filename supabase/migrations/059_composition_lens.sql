-- Composition lens inputs + generalized agent output feedback (Step 0 seed).
-- Additive only. No product UI writes to agent_output_feedback yet.

-- ─── user_profiles: domain_frame + audience_level ─────────────────────────────

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS domain_frame text,
  ADD COLUMN IF NOT EXISTS audience_level text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_profiles_audience_level_check'
  ) THEN
    ALTER TABLE public.user_profiles
      ADD CONSTRAINT user_profiles_audience_level_check
      CHECK (audience_level IS NULL OR audience_level IN ('adult', 'youth'));
  END IF;
END $$;

COMMENT ON COLUMN public.user_profiles.domain_frame IS
  'Account-level expertise frame for composition lens (e.g. football_coach, founder, researcher).';

COMMENT ON COLUMN public.user_profiles.audience_level IS
  'Audience register for vocabulary/directness: adult | youth. Used by composition lens.';

-- ─── agent_output_feedback ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.agent_output_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  progression_id uuid REFERENCES public.idea_progressions(id) ON DELETE SET NULL,
  development_id uuid REFERENCES public.developments(id) ON DELETE SET NULL,
  task_role text NOT NULL,
  signal text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_output_feedback_user_id_created_at_idx
  ON public.agent_output_feedback (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_output_feedback_task_role_signal_idx
  ON public.agent_output_feedback (task_role, signal)
  WHERE signal IS NOT NULL;

ALTER TABLE public.agent_output_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users see own agent output feedback" ON public.agent_output_feedback;
CREATE POLICY "Users see own agent output feedback"
  ON public.agent_output_feedback FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own agent output feedback" ON public.agent_output_feedback;
CREATE POLICY "Users insert own agent output feedback"
  ON public.agent_output_feedback FOR INSERT
  WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.agent_output_feedback IS
  'Generalized per-role output usefulness signals (Step 0). Extends Developer yes/no to all task roles.';

-- ─── Manual proof seed (not applied automatically) ────────────────────────────
-- After applying this migration, seed the demo football account:
--
--   UPDATE public.user_profiles
--   SET domain_frame = 'football_coach'
--   WHERE user_id = '<demo-user-uuid>';
--
-- Optional youth-audience test:
--   UPDATE public.user_profiles
--   SET audience_level = 'youth'
--   WHERE user_id = '<demo-user-uuid>';
--
-- Verification cases:
--   1. Match-debrief / load capture + football_coach → coach register, no SaaS frame
--   2. Tactical-shaped capture + football_coach → still coach; evidence from capture
--   3. Business metrics + domain_frame unset or founder → must not sound like a coach
