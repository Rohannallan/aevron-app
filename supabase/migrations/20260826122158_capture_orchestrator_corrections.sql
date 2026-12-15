-- Capture-flow orchestrator correction events (learning loop v1).
-- Offline curation only — never auto-injected into production prompts without review.

CREATE TABLE IF NOT EXISTS public.capture_orchestrator_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  idea_id uuid REFERENCES public.ideas (id) ON DELETE SET NULL,
  capture_text text NOT NULL DEFAULT '',
  model_state text,
  effective_state text,
  confidence double precision,
  event_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT capture_orchestrator_corrections_event_type_check
    CHECK (event_type IN (
      'silent_to_explorer',
      'silent_to_develop',
      'explorer_abandoned',
      'check_in_choice'
    ))
);

CREATE INDEX IF NOT EXISTS capture_orchestrator_corrections_user_created_idx
  ON public.capture_orchestrator_corrections (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS capture_orchestrator_corrections_event_type_idx
  ON public.capture_orchestrator_corrections (event_type, created_at DESC);

ALTER TABLE public.capture_orchestrator_corrections ENABLE ROW LEVEL SECURITY;

CREATE POLICY capture_orchestrator_corrections_select_own
  ON public.capture_orchestrator_corrections
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY capture_orchestrator_corrections_insert_own
  ON public.capture_orchestrator_corrections
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Service role inserts from server actions / API (bypasses RLS).

COMMENT ON TABLE public.capture_orchestrator_corrections IS
  'Capture-flow learning signals. Curate offline into few-shots; do not auto-write into production prompts.';

COMMENT ON COLUMN public.ideas.output_agent_gate IS
  'Capture-flow gate: EXPLORER | AUTO_OUTPUT | SILENT (legacy hold|release|session|released still readable). Null = do not auto-orchestrate.';

NOTIFY pgrst, 'reload schema';
