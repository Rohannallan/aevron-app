-- Phase 9: per-capture resolution / novelty attribution on memberships
ALTER TABLE public.thread_memberships
  ADD COLUMN IF NOT EXISTS resolved_tension text,
  ADD COLUMN IF NOT EXISTS novelty text,
  ADD COLUMN IF NOT EXISTS judgment_reasoning text;

ALTER TABLE public.thread_memberships
  DROP CONSTRAINT IF EXISTS thread_memberships_novelty_check;

ALTER TABLE public.thread_memberships
  ADD CONSTRAINT thread_memberships_novelty_check
  CHECK (
    novelty IS NULL OR novelty IN ('novel', 'reinforcing', 'redundant')
  );

NOTIFY pgrst, 'reload schema';
