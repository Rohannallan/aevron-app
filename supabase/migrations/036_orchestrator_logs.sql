-- Orchestrator decision audit log

CREATE TABLE IF NOT EXISTS public.orchestrator_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id             uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  user_id             uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  timestamp           timestamptz NOT NULL DEFAULT now(),
  idea_intent         text,
  posture             text,
  idea_count          integer,
  strength_score      float4,
  active_edge_count   integer,
  routing_decision    text NOT NULL CHECK (routing_decision IN (
                        'agent3',
                        'agent3b_develop',
                        'agent3b_explore',
                        'held',
                        'agent4'
                      )),
  synthesis_triggered boolean NOT NULL DEFAULT false,
  reason              text NOT NULL
);

ALTER TABLE public.orchestrator_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users see own orchestrator logs" ON public.orchestrator_logs;
CREATE POLICY "Users see own orchestrator logs"
  ON public.orchestrator_logs FOR SELECT
  USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_orchestrator_logs_idea
  ON public.orchestrator_logs (idea_id);

CREATE INDEX IF NOT EXISTS idx_orchestrator_logs_user
  ON public.orchestrator_logs (user_id);
