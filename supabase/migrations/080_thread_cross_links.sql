-- Cross-thread links (Decision B / Fix 9)
-- Directed edge: source = new thread from a cross_thread_link confirm;
-- target = existing thread the classifier proposed as a semantic neighbor.
-- UNIQUE(source, target): one edge per pair; repeated triggers do not duplicate.

CREATE TABLE IF NOT EXISTS public.thread_cross_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  target_thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  trigger_idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  layer1_score float,
  layer2_score float,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT thread_cross_links_distinct CHECK (source_thread_id <> target_thread_id),
  CONSTRAINT thread_cross_links_pair_unique UNIQUE (source_thread_id, target_thread_id)
);

CREATE INDEX IF NOT EXISTS thread_cross_links_user_id_idx
  ON public.thread_cross_links(user_id);

CREATE INDEX IF NOT EXISTS thread_cross_links_target_idx
  ON public.thread_cross_links(target_thread_id);

CREATE INDEX IF NOT EXISTS thread_cross_links_trigger_idea_idx
  ON public.thread_cross_links(trigger_idea_id);

ALTER TABLE public.thread_cross_links ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users see own cross links"
    ON public.thread_cross_links FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users write own cross links"
    ON public.thread_cross_links FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Service-role pipeline writes; allow authenticated delete of own rows for manage later
DO $$ BEGIN
  CREATE POLICY "Users delete own cross links"
    ON public.thread_cross_links FOR DELETE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Allow proposal outcome 'link' (Decision B confirm path)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN (
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.thread_routing_proposals'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%outcome%'
  ) LOOP
    EXECUTE format(
      'ALTER TABLE public.thread_routing_proposals DROP CONSTRAINT %I',
      r.conname
    );
  END LOOP;
END $$;

ALTER TABLE public.thread_routing_proposals
  ADD CONSTRAINT thread_routing_proposals_outcome_check
  CHECK (outcome IS NULL OR outcome IN (
    'accept', 'override', 'new_thread', 'dismiss', 'timeout_accept', 'expired', 'link'
  ));

NOTIFY pgrst, 'reload schema';
