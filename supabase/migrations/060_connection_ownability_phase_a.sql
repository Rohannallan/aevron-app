-- Phase A: connection ownability — dismiss that sticks + learnable events/priors.
-- Autonomy remains default; user_archived / priors prevent system revive of dismissed pairs.

-- ─── knowledge_graph_edges: ownership flags ───────────────────────────────────

ALTER TABLE public.knowledge_graph_edges
  ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'tagger',
  ADD COLUMN IF NOT EXISTS user_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS user_pinned boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_graph_edges_origin_check'
  ) THEN
    ALTER TABLE public.knowledge_graph_edges
      ADD CONSTRAINT knowledge_graph_edges_origin_check
      CHECK (origin IN ('tagger', 'connector', 'explorer', 'user', 'family'));
  END IF;
END $$;

COMMENT ON COLUMN public.knowledge_graph_edges.origin IS
  'How the edge was created: tagger | connector | explorer | user | family';
COMMENT ON COLUMN public.knowledge_graph_edges.user_archived IS
  'True when the thinker dismissed this connection. Connector/Tagger must not clear archived_at or recreate the pair during cooldown.';
COMMENT ON COLUMN public.knowledge_graph_edges.user_pinned IS
  'True when the thinker pinned this connection. Connector must not auto-archive (Phase B UI).';

CREATE INDEX IF NOT EXISTS knowledge_graph_edges_user_archived_idx
  ON public.knowledge_graph_edges (user_id)
  WHERE user_archived = true;

-- Backfill structural family edges
UPDATE public.knowledge_graph_edges
SET origin = 'family'
WHERE relationship_type IN ('parent-child', 'child-parent', 'sibling', 'co-capture')
  AND origin = 'tagger';

-- ─── connection agency events (append-only learning log) ──────────────────────

CREATE TABLE IF NOT EXISTS public.connection_agency_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  edge_id uuid REFERENCES public.knowledge_graph_edges(id) ON DELETE SET NULL,
  source_idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  target_idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  action text NOT NULL,
  themes text[] DEFAULT '{}',
  meta jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'connection_agency_events_action_check'
  ) THEN
    ALTER TABLE public.connection_agency_events
      ADD CONSTRAINT connection_agency_events_action_check
      CHECK (action IN (
        'connection.helpful',
        'connection.dismiss',
        'connection.restore',
        'connection.form',
        'connection.pin',
        'connection.unpin'
      ));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS connection_agency_events_user_id_created_at_idx
  ON public.connection_agency_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS connection_agency_events_user_id_action_idx
  ON public.connection_agency_events (user_id, action);

ALTER TABLE public.connection_agency_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users see own connection agency events" ON public.connection_agency_events;
CREATE POLICY "Users see own connection agency events"
  ON public.connection_agency_events FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own connection agency events" ON public.connection_agency_events;
CREATE POLICY "Users insert own connection agency events"
  ON public.connection_agency_events FOR INSERT
  WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.connection_agency_events IS
  'Append-only log of thinker connection agency (dismiss/form/pin/…). Feeds thinker model + priors.';

-- ─── connection priors on user_profiles (T+0 Connector/Tagger taste) ──────────

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS connection_priors jsonb DEFAULT NULL;

COMMENT ON COLUMN public.user_profiles.connection_priors IS
  'Per-user connection taste: dismissed_pairs[{key,until,themes}], updated_at. Read by Tagger/Connector.';
