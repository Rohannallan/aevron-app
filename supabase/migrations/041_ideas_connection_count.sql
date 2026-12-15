-- Denormalized active-edge count per idea (non-archived edges touching this idea).
-- Maintained by triggers; backfilled on apply. UI cards use this for scale; popover/graph still load edges.

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS connection_count integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.ideas.connection_count IS
  'Count of knowledge_graph_edges where archived_at IS NULL and source_idea_id or target_idea_id = this idea.';

CREATE OR REPLACE FUNCTION public.bump_idea_connection_count(p_idea_id uuid, p_delta integer)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.ideas
  SET connection_count = GREATEST(0, connection_count + p_delta)
  WHERE id = p_idea_id;
$$;

CREATE OR REPLACE FUNCTION public.recalc_idea_connection_count(p_idea_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.ideas i
  SET connection_count = COALESCE(
    (
      SELECT COUNT(*)::integer
      FROM public.knowledge_graph_edges e
      WHERE e.archived_at IS NULL
        AND (e.source_idea_id = p_idea_id OR e.target_idea_id = p_idea_id)
    ),
    0
  )
  WHERE i.id = p_idea_id;
$$;

CREATE OR REPLACE FUNCTION public.knowledge_graph_edges_sync_connection_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  old_active boolean;
  new_active boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.archived_at IS NULL THEN
      PERFORM public.bump_idea_connection_count(NEW.source_idea_id, 1);
      PERFORM public.bump_idea_connection_count(NEW.target_idea_id, 1);
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.archived_at IS NULL THEN
      PERFORM public.bump_idea_connection_count(OLD.source_idea_id, -1);
      PERFORM public.bump_idea_connection_count(OLD.target_idea_id, -1);
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    old_active := OLD.archived_at IS NULL;
    new_active := NEW.archived_at IS NULL;

    IF OLD.source_idea_id IS DISTINCT FROM NEW.source_idea_id
       OR OLD.target_idea_id IS DISTINCT FROM NEW.target_idea_id THEN
      IF old_active THEN
        PERFORM public.bump_idea_connection_count(OLD.source_idea_id, -1);
        PERFORM public.bump_idea_connection_count(OLD.target_idea_id, -1);
      END IF;
      IF new_active THEN
        PERFORM public.bump_idea_connection_count(NEW.source_idea_id, 1);
        PERFORM public.bump_idea_connection_count(NEW.target_idea_id, 1);
      END IF;
      RETURN NEW;
    END IF;

    IF old_active AND NOT new_active THEN
      PERFORM public.bump_idea_connection_count(NEW.source_idea_id, -1);
      PERFORM public.bump_idea_connection_count(NEW.target_idea_id, -1);
    ELSIF NOT old_active AND new_active THEN
      PERFORM public.bump_idea_connection_count(NEW.source_idea_id, 1);
      PERFORM public.bump_idea_connection_count(NEW.target_idea_id, 1);
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS knowledge_graph_edges_connection_count ON public.knowledge_graph_edges;
CREATE TRIGGER knowledge_graph_edges_connection_count
  AFTER INSERT OR UPDATE OR DELETE ON public.knowledge_graph_edges
  FOR EACH ROW
  EXECUTE FUNCTION public.knowledge_graph_edges_sync_connection_count();

-- Backfill all ideas from current graph
UPDATE public.ideas i
SET connection_count = COALESCE(
  (
    SELECT COUNT(*)::integer
    FROM public.knowledge_graph_edges e
    WHERE e.archived_at IS NULL
      AND (e.source_idea_id = i.id OR e.target_idea_id = i.id)
  ),
  0
);
