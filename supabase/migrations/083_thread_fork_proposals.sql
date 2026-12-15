-- Phase 8: pending fork proposals (propose-only; never auto-split)
CREATE TABLE IF NOT EXISTS public.thread_fork_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  first_pivot_idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  first_pivot_position int NOT NULL,
  pivot_count int NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'dismissed')),
  new_thread_id uuid REFERENCES public.threads(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

-- At most one pending proposal per source thread
CREATE UNIQUE INDEX IF NOT EXISTS thread_fork_proposals_pending_thread_uidx
  ON public.thread_fork_proposals(thread_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS thread_fork_proposals_user_status_idx
  ON public.thread_fork_proposals(user_id, status, created_at DESC);

ALTER TABLE public.thread_fork_proposals ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users view own fork proposals"
    ON public.thread_fork_proposals FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users insert own fork proposals"
    ON public.thread_fork_proposals FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users update own fork proposals"
    ON public.thread_fork_proposals FOR UPDATE
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

NOTIFY pgrst, 'reload schema';
