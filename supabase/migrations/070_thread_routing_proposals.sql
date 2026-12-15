-- Pending thread routing proposals for post-capture confirmation (P1)

CREATE TABLE IF NOT EXISTS public.thread_routing_proposals (
  idea_id uuid PRIMARY KEY REFERENCES public.ideas(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  state text NOT NULL
    CHECK (state IN ('matched', 'new_thread', 'cross_thread_link', 'ambiguous')),
  proposed_thread_id uuid REFERENCES public.threads(id) ON DELETE SET NULL,
  proposed_title text,
  candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
  second_best_thread_id uuid REFERENCES public.threads(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'dismissed', 'expired')),
  layer1_score float,
  layer2_score float,
  combined_score float,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS thread_routing_proposals_user_status_idx
  ON public.thread_routing_proposals(user_id, status, created_at DESC);

ALTER TABLE public.thread_routing_proposals ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users can view their own thread routing proposals"
    ON public.thread_routing_proposals FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own thread routing proposals"
    ON public.thread_routing_proposals FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can update their own thread routing proposals"
    ON public.thread_routing_proposals FOR UPDATE
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

NOTIFY pgrst, 'reload schema';
