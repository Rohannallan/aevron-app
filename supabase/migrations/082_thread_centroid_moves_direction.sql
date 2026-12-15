-- Phase 8: persist Decision C direction on each centroid move (forking trigger needs history)
ALTER TABLE public.thread_centroid_moves
  ADD COLUMN IF NOT EXISTS direction text
  CHECK (
    direction IS NULL
    OR direction IN ('forward_move', 'pivot', 'consolidation')
  );

COMMENT ON COLUMN public.thread_centroid_moves.direction IS
  'Decision C classification at confirm time. Nullable for pre-Phase-8 rows.';

CREATE INDEX IF NOT EXISTS thread_centroid_moves_thread_direction_idx
  ON public.thread_centroid_moves(thread_id, direction)
  WHERE direction IS NOT NULL;
