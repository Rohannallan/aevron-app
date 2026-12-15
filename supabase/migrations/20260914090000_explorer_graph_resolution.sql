-- Resolution is an audited relation transition, not a blanket node-flag clear.
CREATE TABLE public.explorer_graph_resolutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edge_id uuid NOT NULL REFERENCES public.knowledge_graph_edges(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.exploration_sessions(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resolution_note text NOT NULL CHECK (length(btrim(resolution_note)) > 0),
  evidence_turn integer NOT NULL CHECK (evidence_turn > 0),
  evidence_quote text NOT NULL CHECK (length(btrim(evidence_quote)) > 0),
  previous_edge jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, edge_id)
);
ALTER TABLE public.explorer_graph_resolutions ENABLE ROW LEVEL SECURITY;
CREATE POLICY explorer_graph_resolutions_read_own ON public.explorer_graph_resolutions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
GRANT SELECT ON public.explorer_graph_resolutions TO authenticated;
CREATE INDEX explorer_graph_resolutions_edge_idx ON public.explorer_graph_resolutions(edge_id);
CREATE INDEX explorer_graph_resolutions_user_idx ON public.explorer_graph_resolutions(user_id, created_at DESC);
ALTER TABLE public.knowledge_graph_edges ADD COLUMN resolution_id uuid
  REFERENCES public.explorer_graph_resolutions(id) ON DELETE SET NULL;
CREATE INDEX knowledge_graph_edges_resolution_idx ON public.knowledge_graph_edges(resolution_id)
  WHERE resolution_id IS NOT NULL;

-- Lock endpoints before a relation changes, so competing relation changes
-- cannot leave a node's cached flag reflecting only one writer's snapshot.
-- A resolution marker freezes relation semantics. Explicit user agency clears
-- it in the same update that restores/rewires the edge; the audit survives.
CREATE FUNCTION public.guard_graph_resolution() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE endpoint_ids uuid[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    endpoint_ids := ARRAY[OLD.source_idea_id, OLD.target_idea_id];
  ELSIF TG_OP = 'INSERT' THEN
    endpoint_ids := ARRAY[NEW.source_idea_id, NEW.target_idea_id];
  ELSE
    IF OLD.resolution_id IS NOT NULL AND NEW.resolution_id = OLD.resolution_id THEN
      NEW.source_idea_id := OLD.source_idea_id;
      NEW.target_idea_id := OLD.target_idea_id;
      NEW.user_id := OLD.user_id;
      NEW.archived_at := OLD.archived_at;
      NEW.relationship_type := OLD.relationship_type;
      NEW.contradiction := OLD.contradiction;
      NEW.contradiction_reason := OLD.contradiction_reason;
      -- Feedback, visibility, and edited insight metadata remain user-editable.
      -- Automatic writes cannot reinterpret or reactivate the resolved relation.
      RETURN NEW;
    END IF;
    IF ROW(OLD.source_idea_id, OLD.target_idea_id, OLD.user_id, OLD.archived_at, OLD.contradiction, OLD.relationship_type, OLD.resolution_id)
      IS NOT DISTINCT FROM ROW(NEW.source_idea_id, NEW.target_idea_id, NEW.user_id, NEW.archived_at, NEW.contradiction, NEW.relationship_type, NEW.resolution_id) THEN
      RETURN NEW;
    END IF;
    endpoint_ids := ARRAY[OLD.source_idea_id, OLD.target_idea_id, NEW.source_idea_id, NEW.target_idea_id];
  END IF;
  PERFORM id FROM public.ideas WHERE id = ANY(endpoint_ids) ORDER BY id FOR UPDATE;
  IF TG_OP <> 'DELETE' AND NEW.resolution_id IS NOT NULL THEN
    IF NEW.archived_at IS NULL OR NEW.contradiction OR NOT EXISTS (
      SELECT 1 FROM public.explorer_graph_resolutions r
      WHERE r.id = NEW.resolution_id AND r.edge_id = NEW.id AND r.user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION 'Invalid graph resolution marker' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER graph_resolution_guard BEFORE INSERT OR UPDATE OR DELETE
  ON public.knowledge_graph_edges FOR EACH ROW EXECUTE FUNCTION public.guard_graph_resolution();

CREATE FUNCTION public.refresh_graph_contradiction_flags() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE endpoint_ids uuid[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    endpoint_ids := ARRAY[OLD.source_idea_id, OLD.target_idea_id];
  ELSIF TG_OP = 'INSERT' THEN
    endpoint_ids := ARRAY[NEW.source_idea_id, NEW.target_idea_id];
  ELSE
    IF ROW(OLD.source_idea_id, OLD.target_idea_id, OLD.user_id, OLD.archived_at, OLD.contradiction, OLD.relationship_type)
      IS NOT DISTINCT FROM ROW(NEW.source_idea_id, NEW.target_idea_id, NEW.user_id, NEW.archived_at, NEW.contradiction, NEW.relationship_type) THEN
      RETURN NULL;
    END IF;
    endpoint_ids := ARRAY[OLD.source_idea_id, OLD.target_idea_id, NEW.source_idea_id, NEW.target_idea_id];
  END IF;
  WITH flags AS MATERIALIZED (SELECT i.id, EXISTS (
    SELECT 1 FROM public.knowledge_graph_edges e
    JOIN public.ideas a ON a.id = e.source_idea_id
    JOIN public.ideas b ON b.id = e.target_idea_id
    WHERE (e.source_idea_id = i.id OR e.target_idea_id = i.id)
      AND e.user_id = i.user_id AND a.user_id = i.user_id AND b.user_id = i.user_id
      AND e.archived_at IS NULL AND (e.contradiction OR e.relationship_type = 'contradicts')
  ) AS flagged FROM public.ideas i WHERE i.id = ANY(endpoint_ids))
  UPDATE public.ideas i SET contradiction_flag = flags.flagged FROM flags
    WHERE i.id = flags.id AND i.contradiction_flag IS DISTINCT FROM flags.flagged;
  RETURN NULL;
END;
$$;
CREATE TRIGGER graph_contradiction_flags AFTER INSERT OR UPDATE OR DELETE
  ON public.knowledge_graph_edges FOR EACH ROW EXECUTE FUNCTION public.refresh_graph_contradiction_flags();

CREATE FUNCTION public.resolve_explorer_graph_edge(
  p_session_id uuid, p_user_id uuid, p_edge_id uuid, p_note text,
  p_evidence_turn integer, p_evidence_quote text, p_snapshot jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_session public.exploration_sessions%ROWTYPE;
  edge public.knowledge_graph_edges%ROWTYPE;
  content_a text;
  content_b text;
  resolution uuid;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND user_id = p_user_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  IF current_session.status <> 'ending' OR EXISTS (
    SELECT 1 FROM public.session_messages WHERE session_id = p_session_id AND stream_status = 'streaming'
  ) THEN RAISE EXCEPTION 'Session is not ready for extraction' USING ERRCODE = '40001'; END IF;
  IF COALESCE(length(btrim(p_note)), 0) = 0 OR COALESCE(length(btrim(p_evidence_quote)), 0) = 0 OR
    NOT EXISTS (
      SELECT 1 FROM public.session_messages u
      JOIN public.session_messages a ON a.session_id = u.session_id AND a.turn_number = u.turn_number
      WHERE u.session_id = p_session_id AND u.user_id = p_user_id AND u.role = 'user'
        AND u.turn_number = p_evidence_turn AND position(p_evidence_quote in u.content) > 0
        AND COALESCE(u.stream_status, 'complete') = 'complete'
        AND a.role = 'assistant' AND COALESCE(a.stream_status, 'complete') = 'complete'
    ) THEN RAISE EXCEPTION 'Resolution needs retained user evidence' USING ERRCODE = '22023'; END IF;

  SELECT * INTO edge FROM public.knowledge_graph_edges
    WHERE id = p_edge_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Repeated application is a no-op, including after an explicit user restore.
  SELECT id INTO resolution FROM public.explorer_graph_resolutions
    WHERE session_id = p_session_id AND edge_id = p_edge_id;
  IF FOUND THEN RETURN edge.resolution_id IS NOT DISTINCT FROM resolution; END IF;
  IF edge.archived_at IS NOT NULL OR NOT (edge.contradiction OR edge.relationship_type = 'contradicts') THEN
    RETURN false;
  END IF;
  PERFORM id FROM public.ideas WHERE id IN (edge.source_idea_id, edge.target_idea_id) ORDER BY id FOR UPDATE;
  SELECT raw_content INTO content_a FROM public.ideas WHERE id = edge.source_idea_id AND user_id = p_user_id;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT raw_content INTO content_b FROM public.ideas WHERE id = edge.target_idea_id AND user_id = p_user_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_snapshot IS DISTINCT FROM jsonb_build_object(
    'edge_id', edge.id, 'idea_id_a', edge.source_idea_id, 'idea_id_b', edge.target_idea_id,
    'content_a', content_a, 'content_b', content_b, 'relationship_type', edge.relationship_type,
    'contradiction', edge.contradiction, 'contradiction_reason', edge.contradiction_reason
  ) THEN RETURN false; END IF;
  IF EXISTS (
    SELECT endpoint FROM unnest(ARRAY[edge.source_idea_id, edge.target_idea_id]) endpoint
    WHERE endpoint IS DISTINCT FROM current_session.idea_id AND NOT EXISTS (
      SELECT 1 FROM public.session_messages m
      JOIN public.session_messages a ON a.session_id = m.session_id AND a.turn_number = m.turn_number
      WHERE m.session_id = p_session_id AND endpoint = ANY(m.retrieved_idea_ids)
        AND COALESCE(m.stream_status, 'complete') = 'complete'
        AND a.role = 'assistant' AND COALESCE(a.stream_status, 'complete') = 'complete'
    )
  ) THEN RETURN false; END IF;

  INSERT INTO public.explorer_graph_resolutions(edge_id, session_id, user_id,
    resolution_note, evidence_turn, evidence_quote, previous_edge)
    VALUES (p_edge_id, p_session_id, p_user_id, p_note, p_evidence_turn, p_evidence_quote,
      jsonb_build_object('edge', to_jsonb(edge), 'source_content', content_a, 'target_content', content_b))
    RETURNING id INTO resolution;
  -- Retain the original relation type in the archive; invent no replacement.
  UPDATE public.knowledge_graph_edges SET archived_at = now(), contradiction = false,
    contradiction_reason = NULL, resolution_id = resolution WHERE id = p_edge_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_explorer_graph_edge(uuid, uuid, uuid, text, integer, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_explorer_graph_edge(uuid, uuid, uuid, text, integer, text, jsonb) TO service_role;

-- Share the reservation lock: ending must never race an unfinished response.
CREATE FUNCTION public.begin_explorer_session_end(p_session_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE current_session public.exploration_sessions%ROWTYPE;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND user_id = auth.uid() AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  IF current_session.status = 'ending' THEN RETURN false; END IF;
  IF current_session.status <> 'active' THEN
    RAISE EXCEPTION 'Session already ended' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.session_messages WHERE session_id = p_session_id AND stream_status = 'streaming') THEN
    RAISE EXCEPTION 'Wait for the current response to finish before ending the session.' USING ERRCODE = '40001';
  END IF;
  UPDATE public.exploration_sessions SET status = 'ending', ended_at = now() WHERE id = p_session_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_explorer_session_end(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.begin_explorer_session_end(uuid) TO authenticated;

-- Correct pre-existing aggregate flags once; future edge writes maintain them.
WITH flags AS MATERIALIZED (SELECT i.id, EXISTS (
  SELECT 1 FROM public.knowledge_graph_edges e
  JOIN public.ideas a ON a.id = e.source_idea_id
  JOIN public.ideas b ON b.id = e.target_idea_id
  WHERE (e.source_idea_id = i.id OR e.target_idea_id = i.id)
    AND e.user_id = i.user_id AND a.user_id = i.user_id AND b.user_id = i.user_id
    AND e.archived_at IS NULL AND (e.contradiction OR e.relationship_type = 'contradicts')
) AS flagged FROM public.ideas i)
UPDATE public.ideas i SET contradiction_flag = flags.flagged FROM flags
  WHERE i.id = flags.id AND i.contradiction_flag IS DISTINCT FROM flags.flagged;
