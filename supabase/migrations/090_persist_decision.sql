-- Persist decision: mint / strengthen_only / reply_only
-- Additive only. Existing rows stay null; no backfill.

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS persist_decision text;

ALTER TABLE public.ideas
  DROP CONSTRAINT IF EXISTS ideas_persist_decision_check;

ALTER TABLE public.ideas
  ADD CONSTRAINT ideas_persist_decision_check
  CHECK (persist_decision IN ('mint', 'strengthen_only', 'reply_only'));

COMMENT ON COLUMN public.ideas.persist_decision IS
  'Whether this capture minted a graph node, strengthened an existing edge only, or stayed reply-only. Null on historical rows.';

ALTER TABLE public.session_messages
  ADD COLUMN IF NOT EXISTS persist_decision text;

ALTER TABLE public.session_messages
  DROP CONSTRAINT IF EXISTS session_messages_persist_decision_check;

ALTER TABLE public.session_messages
  ADD CONSTRAINT session_messages_persist_decision_check
  CHECK (persist_decision IN ('reply_only', 'strengthen_only'));

COMMENT ON COLUMN public.session_messages.persist_decision IS
  'Durable record that this turn was reply_only or strengthen_only (no ideas row). Mint never appears here.';

ALTER TABLE public.exploration_sessions
  ADD COLUMN IF NOT EXISTS persist_decision text;

ALTER TABLE public.exploration_sessions
  DROP CONSTRAINT IF EXISTS exploration_sessions_persist_decision_check;

ALTER TABLE public.exploration_sessions
  ADD CONSTRAINT exploration_sessions_persist_decision_check
  CHECK (persist_decision IN ('reply_only', 'strengthen_only'));

COMMENT ON COLUMN public.exploration_sessions.persist_decision IS
  'Reply-axis outcome when decided before a user session_messages row exists (e.g. opening entry_angle).';

NOTIFY pgrst, 'reload schema';
