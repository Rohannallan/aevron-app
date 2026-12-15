-- Business-rule Explorer conflicts are not serialization failures. Clients that
-- auto-retry 40001 must not loop on "already ended" / "still streaming".

CREATE OR REPLACE FUNCTION public.begin_explorer_session_end(p_session_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE current_session public.exploration_sessions%ROWTYPE;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND user_id = auth.uid() AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  IF current_session.status NOT IN ('active','ending') THEN
    RAISE EXCEPTION 'Session already ended' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.session_messages WHERE session_id = p_session_id AND stream_status = 'streaming') THEN
    RAISE EXCEPTION 'Wait for the current response to finish before ending the session.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.exploration_sessions SET status = 'ending', ended_at = COALESCE(ended_at, now())
    WHERE id = p_session_id;
  INSERT INTO public.explorer_extraction_jobs(session_id,user_id)
    VALUES (p_session_id,current_session.user_id) ON CONFLICT (session_id) DO NOTHING;
  RETURN current_session.status = 'active';
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_explorer_graph_edge(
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
  ) THEN RAISE EXCEPTION 'Session is not ready for extraction' USING ERRCODE = 'P0001'; END IF;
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
  UPDATE public.knowledge_graph_edges SET archived_at = now(), contradiction = false,
    contradiction_reason = NULL, resolution_id = resolution WHERE id = p_edge_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_explorer_extraction(p_session_id uuid, p_lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_session public.exploration_sessions%ROWTYPE;
  job public.explorer_extraction_jobs%ROWTYPE;
  item jsonb;
  applied jsonb := '[]'::jsonb;
  final_output jsonb;
  pattern_summary text;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND OR current_session.deleted_at IS NOT NULL OR current_session.status <> 'ending' THEN RETURN false; END IF;
  SELECT * INTO job FROM public.explorer_extraction_jobs WHERE session_id = p_session_id FOR UPDATE;
  IF NOT FOUND OR job.user_id <> current_session.user_id OR job.status <> 'running'
    OR job.lease_token IS DISTINCT FROM p_lease_token OR job.lease_expires_at <= clock_timestamp() THEN RETURN false; END IF;
  IF job.extraction IS NULL OR job.session_summary IS NULL THEN
    RAISE EXCEPTION 'Extraction checkpoint missing' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.session_messages WHERE session_id = p_session_id AND stream_status = 'streaming') THEN
    RAISE EXCEPTION 'Session response still streaming' USING ERRCODE = 'P0001';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(job.extraction->'resolved_contradictions') LOOP
    IF public.resolve_explorer_graph_edge(p_session_id,job.user_id,(item->>'edge_id')::uuid,
      item->>'resolution_note',(item->>'evidence_turn')::integer,item->>'evidence_quote',item->'snapshot') THEN
      applied := applied || jsonb_build_array(item - 'snapshot');
    END IF;
  END LOOP;
  final_output := jsonb_set(job.extraction,'{resolved_contradictions}',applied);
  applied := '[]'::jsonb;
  FOR item IN SELECT value FROM jsonb_array_elements(job.extraction->'strengthened_edges') LOOP
    IF public.reinforce_explorer_graph_edge(p_session_id,job.user_id,item) THEN
      applied := applied || jsonb_build_array(item - 'snapshot');
    END IF;
  END LOOP;
  final_output := jsonb_set(final_output,'{strengthened_edges}',applied);
  IF current_session.idea_id IS NOT NULL THEN
    UPDATE public.ideas SET session_count = COALESCE(session_count,0) + 1
      WHERE id = current_session.idea_id AND user_id = job.user_id;
    UPDATE public.developments d SET session_thesis = final_output->>'session_thesis'
      WHERE d.idea_id = current_session.idea_id AND d.is_latest = true
        AND EXISTS (SELECT 1 FROM public.ideas i WHERE i.id = d.idea_id AND i.user_id = job.user_id);
  END IF;
  SELECT string_agg('[' || (value->>'pattern_type') || '] ' || (value->>'description'),' | ')
    INTO pattern_summary FROM jsonb_array_elements(final_output->'thinker_pattern_notes');
  IF pattern_summary IS NOT NULL THEN
    UPDATE public.user_profiles SET style_fingerprint = COALESCE(style_fingerprint,'{}'::jsonb)
      || jsonb_build_object('session_patterns',pattern_summary) WHERE user_id = job.user_id;
  END IF;
  UPDATE public.exploration_sessions SET status = 'completed', session_summary = job.session_summary,
    extraction_output = final_output WHERE id = p_session_id;
  UPDATE public.explorer_extraction_jobs SET status = 'completed', lease_token = NULL,
    lease_expires_at = NULL, last_error_code = NULL, extraction = NULL, session_summary = NULL,
    updated_at = clock_timestamp() WHERE session_id = p_session_id;
  RETURN true;
END;
$$;
