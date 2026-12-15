-- Phase 4a: Explorer live-session crystallization can author a developments
-- version (triggered_by = 'explorer_live'). Versioning stays application-side.
-- matching_agent on assistant session_messages is the durable 3d discipline
-- signal used to distinguish deliverable-shaped replies from short chat.
-- Additive only. Existing rows stay valid; no backfill.

ALTER TABLE public.developments
  DROP CONSTRAINT IF EXISTS developments_triggered_by_check;

ALTER TABLE public.developments
  ADD CONSTRAINT developments_triggered_by_check
    CHECK (
      triggered_by IN (
        'capture',
        'cron',
        'signal',
        'angle_rejection',
        'emerging',
        'solo',
        'explorer_live'
      )
      OR triggered_by IS NULL
    );

COMMENT ON COLUMN public.developments.triggered_by IS
  'What authored this version. explorer_live = crystallized Explorer session output (race-won deliverable or session-end commit). Async Developer continues to use capture/cron/signal/solo/emerging/angle_rejection.';

ALTER TABLE public.session_messages
  ADD COLUMN IF NOT EXISTS matching_agent text;

ALTER TABLE public.session_messages
  DROP CONSTRAINT IF EXISTS session_messages_matching_agent_check;

ALTER TABLE public.session_messages
  ADD CONSTRAINT session_messages_matching_agent_check
  CHECK (
    matching_agent IN (
      'executor',
      'advisor',
      'validator',
      'analyst',
      'explainer',
      'developer'
    )
  );

COMMENT ON COLUMN public.session_messages.matching_agent IS
  'Turn-plan matching_agent at generation time. Null when 3d discipline did not fire (conversational / no commitment). Null on historical rows.';

NOTIFY pgrst, 'reload schema';
