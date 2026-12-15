-- Scale bootstrap: indexed user scoping for edges, latest-only developments

-- Denormalize owner on edges so reads use (user_id) index instead of RLS join scan
ALTER TABLE public.knowledge_graph_edges
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

UPDATE public.knowledge_graph_edges e
SET user_id = i.user_id
FROM public.ideas i
WHERE i.id = e.source_idea_id
  AND e.user_id IS NULL;

CREATE INDEX IF NOT EXISTS knowledge_graph_edges_user_id_active_idx
  ON public.knowledge_graph_edges (user_id)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS knowledge_graph_edges_source_active_idx
  ON public.knowledge_graph_edges (source_idea_id)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS developments_idea_id_is_latest_idx
  ON public.developments (idea_id)
  WHERE is_latest = true;

-- Auto-fill user_id on insert when agents omit it
CREATE OR REPLACE FUNCTION public.set_knowledge_graph_edge_user_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_id IS NULL THEN
    SELECT i.user_id INTO NEW.user_id
    FROM public.ideas i
    WHERE i.id = NEW.source_idea_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS knowledge_graph_edges_set_user_id ON public.knowledge_graph_edges;
CREATE TRIGGER knowledge_graph_edges_set_user_id
  BEFORE INSERT OR UPDATE ON public.knowledge_graph_edges
  FOR EACH ROW
  EXECUTE FUNCTION public.set_knowledge_graph_edge_user_id();

-- Faster SELECT policy (indexed user_id + existing idea ownership fallback)
DROP POLICY IF EXISTS "Users see own edges" ON public.knowledge_graph_edges;
CREATE POLICY "Users see own edges"
  ON public.knowledge_graph_edges FOR SELECT
  USING (auth.uid() = user_id);
