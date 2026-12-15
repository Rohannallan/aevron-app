-- Finish an Explorer reply once. A second save of the same attempt is success.
-- "Already done" must never look like a serialization failure (40001), which
-- clients retry forever. Use P0001 for conflicts that must stop.

CREATE OR REPLACE FUNCTION public.truncate_explorer_session(
  p_session_id uuid,
  p_from_turn integer,
  p_expected_updated_at timestamptz,
  p_rebuilt_state jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_session public.exploration_sessions%ROWTYPE;
  removed_messages jsonb;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND user_id = auth.uid() AND deleted_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  IF current_session.status <> 'active' OR
     current_session.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'The conversation changed. Reload before editing.' USING ERRCODE = 'P0001';
  END IF;
  IF p_from_turn IS NULL OR p_from_turn < 1 OR jsonb_typeof(p_rebuilt_state) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid conversation revision' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.session_messages WHERE session_id = p_session_id
      AND stream_status = 'streaming') THEN
    RAISE EXCEPTION 'Wait for the current response to finish before editing.' USING ERRCODE = 'P0001';
  END IF;

  SELECT jsonb_agg(to_jsonb(m) ORDER BY m.turn_number, m.created_at)
    INTO removed_messages FROM public.session_messages m
    WHERE m.session_id = p_session_id AND m.turn_number >= p_from_turn;
  IF removed_messages IS NULL THEN
    RAISE EXCEPTION 'The selected turn no longer exists.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.explorer_message_revisions(session_id, user_id, from_turn, messages, previous_state)
    VALUES (p_session_id, current_session.user_id, p_from_turn, removed_messages, current_session.state);
  DELETE FROM public.session_messages WHERE session_id = p_session_id AND turn_number >= p_from_turn;
  DELETE FROM public.explorer_turn_reconciliation WHERE session_id = p_session_id AND turn_number >= p_from_turn;
  UPDATE public.exploration_sessions SET
    state = p_rebuilt_state,
    turn_count = COALESCE((SELECT max(turn_number) FROM public.session_messages WHERE session_id = p_session_id), 0),
    last_message_preview = (SELECT left(content, 140) FROM public.session_messages
      WHERE session_id = p_session_id ORDER BY turn_number DESC, created_at DESC LIMIT 1)
    WHERE id = p_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.begin_explorer_turn(
  p_session_id uuid,
  p_turn_number integer,
  p_user_content text,
  p_retrieved_idea_ids uuid[],
  p_search jsonb
) RETURNS TABLE(user_message_id uuid, assistant_message_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_session public.exploration_sessions%ROWTYPE;
  user_row_id uuid := gen_random_uuid();
  assistant_row_id uuid := gen_random_uuid();
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND (user_id = auth.uid() OR auth.role() = 'service_role')
      AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  IF current_session.status <> 'active' OR p_turn_number IS DISTINCT FROM current_session.turn_count + 1 OR
     EXISTS (SELECT 1 FROM public.session_messages WHERE session_id = p_session_id AND
       (stream_status = 'streaming' OR turn_number >= p_turn_number)) THEN
    RAISE EXCEPTION 'The conversation changed or a response is still in progress. Reload before retrying.' USING ERRCODE = 'P0001';
  END IF;
  IF p_user_content IS NULL OR length(btrim(p_user_content)) = 0 THEN
    RAISE EXCEPTION 'Message content is required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.session_messages(id, session_id, user_id, role, content, turn_number,
      retrieved_idea_ids, search_ran, search_query, search_results, stream_status, persist_decision)
    VALUES (user_row_id, p_session_id, current_session.user_id, 'user', p_user_content, p_turn_number,
      COALESCE(p_retrieved_idea_ids, '{}'), COALESCE((p_search->>'ran')::boolean, false),
      p_search->>'query', p_search->'results', 'complete',
      CASE WHEN p_turn_number = 1 THEN current_session.persist_decision ELSE NULL END);
  INSERT INTO public.session_messages(id, session_id, user_id, role, content, turn_number, stream_status)
    VALUES (assistant_row_id, p_session_id, current_session.user_id, 'assistant', '', p_turn_number, 'streaming');
  UPDATE public.exploration_sessions SET last_message_preview = left(p_user_content, 140) WHERE id = p_session_id;
  RETURN QUERY SELECT user_row_id, assistant_row_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_explorer_turn(
  p_session_id uuid,
  p_assistant_id uuid,
  p_state jsonb,
  p_response jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_session public.exploration_sessions%ROWTYPE;
  attempt public.session_messages%ROWTYPE;
  incoming_status text;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND (user_id = auth.uid() OR auth.role() = 'service_role')
      AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;

  incoming_status := p_response->>'stream_status';
  IF jsonb_typeof(p_state) IS DISTINCT FROM 'object' OR
     jsonb_typeof(p_response->'content') IS DISTINCT FROM 'string' OR
     incoming_status NOT IN ('complete', 'partial') THEN
    RAISE EXCEPTION 'Invalid response state' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO attempt FROM public.session_messages
    WHERE id = p_assistant_id AND session_id = p_session_id AND role = 'assistant'
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Response attempt was replaced' USING ERRCODE = 'P0001';
  END IF;

  -- Same attempt already complete: retries must succeed without rewriting.
  IF attempt.stream_status = 'complete' THEN
    RETURN;
  END IF;

  -- Same attempt already partial: ignore another partial; allow upgrade to complete.
  IF attempt.stream_status = 'partial' THEN
    IF incoming_status = 'partial' THEN
      RETURN;
    END IF;
    UPDATE public.session_messages SET
      content = p_response->>'content',
      state_delta = p_response->'state_delta',
      stream_status = 'complete',
      grounding_outcome = COALESCE(p_response->>'grounding_outcome', grounding_outcome),
      position_bearing_precheck = COALESCE(p_response->>'position_bearing_precheck', position_bearing_precheck),
      matching_agent = COALESCE(p_response->>'matching_agent', matching_agent)
      WHERE id = p_assistant_id;
    UPDATE public.exploration_sessions SET
      state = p_state,
      last_message_preview = left(p_response->>'content', 140)
      WHERE id = p_session_id;
    RETURN;
  END IF;

  IF attempt.stream_status IS DISTINCT FROM 'streaming'
     OR attempt.turn_number <> current_session.turn_count + 1 THEN
    RAISE EXCEPTION 'Response attempt was replaced' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.session_messages SET
    content = p_response->>'content',
    state_delta = p_response->'state_delta',
    stream_status = incoming_status,
    grounding_outcome = COALESCE(p_response->>'grounding_outcome', grounding_outcome),
    position_bearing_precheck = COALESCE(p_response->>'position_bearing_precheck', position_bearing_precheck),
    matching_agent = COALESCE(p_response->>'matching_agent', matching_agent)
    WHERE id = p_assistant_id;
  UPDATE public.exploration_sessions SET state = p_state, turn_count = attempt.turn_number,
    last_message_preview = left(p_response->>'content', 140)
    WHERE id = p_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.recover_stale_explorer_turn(p_session_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_session public.exploration_sessions%ROWTYPE;
  attempt public.session_messages%ROWTYPE;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND user_id = auth.uid() AND deleted_at IS NULL
      AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  SELECT * INTO attempt FROM public.session_messages
    WHERE session_id = p_session_id AND role = 'assistant' AND stream_status = 'streaming'
    ORDER BY turn_number DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN 'idle'; END IF;
  IF attempt.created_at > clock_timestamp() - interval '10 minutes' THEN RETURN 'running'; END IF;
  IF attempt.turn_number <> current_session.turn_count + 1 THEN
    RAISE EXCEPTION 'Inconsistent response attempt; reload before retrying.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.session_messages SET stream_status = 'partial', state_delta = NULL
    WHERE id = attempt.id;
  UPDATE public.exploration_sessions SET turn_count = attempt.turn_number
    WHERE id = p_session_id;
  RETURN 'recovered';
END;
$$;
