-- Phase 3c: per-turn grounding race outcome + same-session pipeline follow-up.
-- Additive only. Existing session_messages rows stay null; no backfill.

ALTER TABLE public.session_messages
  ADD COLUMN IF NOT EXISTS grounding_outcome text;

ALTER TABLE public.session_messages
  DROP CONSTRAINT IF EXISTS session_messages_grounding_outcome_check;

ALTER TABLE public.session_messages
  ADD CONSTRAINT session_messages_grounding_outcome_check
  CHECK (grounding_outcome IN ('tier1_caught', 'tier0_only', 'not_applicable'));

COMMENT ON COLUMN public.session_messages.grounding_outcome IS
  'Mint+reply checkpoint-2 race: Tier 1 similar edges landed (tier1_caught), reply proceeded on Tier 0 (tier0_only), or 3a did not apply (not_applicable). Null on historical rows.';

ALTER TABLE public.session_messages
  ADD COLUMN IF NOT EXISTS position_bearing_precheck text;

ALTER TABLE public.session_messages
  DROP CONSTRAINT IF EXISTS session_messages_position_bearing_precheck_check;

ALTER TABLE public.session_messages
  ADD CONSTRAINT session_messages_position_bearing_precheck_check
  CHECK (position_bearing_precheck IN ('skipped', 'no_match', 'folded', 'not_applicable'));

COMMENT ON COLUMN public.session_messages.position_bearing_precheck IS
  '3b-ii closed-posture pre-check: heuristic skipped, RPC found nothing, match was folded into the live reply, or the mechanism did not apply. Null on historical rows.';

CREATE TABLE IF NOT EXISTS public.explorer_turn_reconciliation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.exploration_sessions(id) ON DELETE CASCADE,
  turn_number integer NOT NULL,
  grounding_outcome text NOT NULL
    CHECK (grounding_outcome IN ('tier1_caught', 'tier0_only', 'not_applicable')),
  position_bearing_precheck text NOT NULL
    CHECK (position_bearing_precheck IN ('skipped', 'no_match', 'folded', 'not_applicable')),
  status text NOT NULL DEFAULT 'awaiting'
    CHECK (status IN ('awaiting', 'resolved')),
  followup_kind text
    CHECK (followup_kind IN ('reconciliation', 'retraction')),
  followup_body text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (idea_id, session_id, turn_number)
);

CREATE INDEX IF NOT EXISTS explorer_turn_reconciliation_idea_awaiting_idx
  ON public.explorer_turn_reconciliation (idea_id)
  WHERE status = 'awaiting';

CREATE INDEX IF NOT EXISTS explorer_turn_reconciliation_session_idx
  ON public.explorer_turn_reconciliation (session_id, turn_number);

COMMENT ON TABLE public.explorer_turn_reconciliation IS
  'Join from a race-lost Explorer turn to later Connector completion. Same-session follow-up only — not the dashboard notifications table.';

ALTER TABLE public.explorer_turn_reconciliation ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY explorer_turn_reconciliation_select_own
    ON public.explorer_turn_reconciliation FOR SELECT
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY explorer_turn_reconciliation_insert_own
    ON public.explorer_turn_reconciliation FOR INSERT
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY explorer_turn_reconciliation_update_own
    ON public.explorer_turn_reconciliation FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT SELECT, INSERT, UPDATE ON public.explorer_turn_reconciliation TO authenticated;
GRANT ALL ON public.explorer_turn_reconciliation TO service_role;

NOTIFY pgrst, 'reload schema';
