-- Phase D: connection ownability — reason chips, insight edit lock, exclude-from-agents.

ALTER TABLE public.knowledge_graph_edges
  ADD COLUMN IF NOT EXISTS exclude_from_agents boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS insight_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dismiss_reason text;

COMMENT ON COLUMN public.knowledge_graph_edges.exclude_from_agents IS
  'When true, edge stays on the graph UI but agents must not use it for narrative grounding.';
COMMENT ON COLUMN public.knowledge_graph_edges.insight_locked IS
  'When true, Connector must not overwrite insight (user-edited).';
COMMENT ON COLUMN public.knowledge_graph_edges.dismiss_reason IS
  'Optional last dismiss reason: wrong_pair | weak_insight | not_useful_now.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_graph_edges_dismiss_reason_check'
  ) THEN
    ALTER TABLE public.knowledge_graph_edges
      ADD CONSTRAINT knowledge_graph_edges_dismiss_reason_check
      CHECK (
        dismiss_reason IS NULL
        OR dismiss_reason IN ('wrong_pair', 'weak_insight', 'not_useful_now')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS knowledge_graph_edges_exclude_from_agents_idx
  ON public.knowledge_graph_edges (user_id)
  WHERE exclude_from_agents = true;

ALTER TABLE public.connection_agency_events
  DROP CONSTRAINT IF EXISTS connection_agency_events_action_check;

ALTER TABLE public.connection_agency_events
  ADD CONSTRAINT connection_agency_events_action_check
  CHECK (action IN (
    'connection.helpful',
    'connection.dismiss',
    'connection.restore',
    'connection.form',
    'connection.pin',
    'connection.unpin',
    'connection.rewire',
    'connection.reparent',
    'connection.insight_edit',
    'connection.exclude',
    'connection.include'
  ));
