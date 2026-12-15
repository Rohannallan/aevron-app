-- Angle rejection creates a new development version without a maturity score jump.

ALTER TABLE public.developments
  DROP CONSTRAINT IF EXISTS developments_triggered_by_check;

ALTER TABLE public.developments
  ADD CONSTRAINT developments_triggered_by_check
    CHECK (triggered_by IN (
      'capture',
      'cron',
      'solo',
      'emerging',
      'orchestrator',
      'angle_rejection'
    ));
