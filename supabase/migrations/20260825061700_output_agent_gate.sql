-- Tap Path B: hold capture output agents until Capture is chosen or
-- an Explorer session ends (explorer_live). Null on silent-mint / historical rows.

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS output_agent_gate jsonb;

COMMENT ON COLUMN public.ideas.output_agent_gate IS
  'Mint+reply tap gate. status=hold|release|session|released. CaptureMeta stashed while hold. Null means orchestrate immediately.';

NOTIFY pgrst, 'reload schema';
