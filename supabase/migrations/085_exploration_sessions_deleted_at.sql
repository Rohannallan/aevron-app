-- Soft-delete for exploration sessions (recoverable; no hard delete).
-- Does not cascade to session_messages, ideas, or thread_memberships.

ALTER TABLE public.exploration_sessions
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

COMMENT ON COLUMN public.exploration_sessions.deleted_at IS
  'Soft-delete timestamp. NULL = visible in Explorer. Set = listed under Deleted; clear to restore.';

CREATE INDEX IF NOT EXISTS exploration_sessions_user_active_updated_idx
  ON public.exploration_sessions (user_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS exploration_sessions_user_deleted_idx
  ON public.exploration_sessions (user_id, deleted_at DESC)
  WHERE deleted_at IS NOT NULL;
