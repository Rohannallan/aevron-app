-- Phase 3f-iii: persist whether the thinker has finished the §6.2 extraction review.
-- Null = still pending (including skip-all Confirm, and thesis-only Done).
-- Dismissing the review panel must not write this column.

ALTER TABLE public.exploration_sessions
  ADD COLUMN IF NOT EXISTS extraction_reviewed_at timestamptz;

CREATE INDEX IF NOT EXISTS exploration_sessions_pending_review_idx
  ON public.exploration_sessions (user_id, ended_at DESC)
  WHERE extraction_reviewed_at IS NULL
    AND deleted_at IS NULL
    AND status IN ('ending', 'completed');

COMMENT ON COLUMN public.exploration_sessions.extraction_reviewed_at IS
  'When the thinker confirmed or dismissed-as-done the extraction review. Null = still pending. Closing the panel does not set this.';

NOTIFY pgrst, 'reload schema';
