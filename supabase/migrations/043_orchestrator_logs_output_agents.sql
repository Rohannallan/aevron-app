-- Extend orchestrator_logs routing_decision to include output agents

ALTER TABLE public.orchestrator_logs
  DROP CONSTRAINT IF EXISTS orchestrator_logs_routing_decision_check;

ALTER TABLE public.orchestrator_logs
  ADD CONSTRAINT orchestrator_logs_routing_decision_check
  CHECK (routing_decision IN (
    'agent3',
    'agent3b_develop',
    'agent3b_explore',
    'held',
    'agent4',
    'validator',
    'executor',
    'advisor',
    'analyst',
    'explainer',
    'signal'
  ));
