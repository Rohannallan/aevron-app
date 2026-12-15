-- Session completion is a durable, fenced transaction. Payloads are private and
-- retained until source deletion; no request cookies or provider errors are stored.
CREATE TABLE public.explorer_extraction_jobs (
  session_id uuid PRIMARY KEY REFERENCES public.exploration_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','retry_wait','failed','completed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  lease_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  extraction jsonb,
  session_summary text,
  last_error_code text CHECK (last_error_code IN ('processing_failed','lease_expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'running') = (lease_token IS NOT NULL AND lease_expires_at IS NOT NULL))
);
CREATE INDEX explorer_extraction_jobs_ready_idx ON public.explorer_extraction_jobs(next_attempt_at)
  WHERE status IN ('queued','retry_wait','running');
ALTER TABLE public.explorer_extraction_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.explorer_extraction_jobs FROM PUBLIC, authenticated, anon;
CREATE POLICY explorer_extraction_jobs_read_own ON public.explorer_extraction_jobs
  FOR SELECT TO authenticated USING (auth.uid() = user_id AND EXISTS (
    SELECT 1 FROM public.exploration_sessions s WHERE s.id = session_id AND s.deleted_at IS NULL
  ));
GRANT SELECT (session_id,user_id,status,attempts,next_attempt_at,last_error_code,created_at,updated_at)
  ON public.explorer_extraction_jobs TO authenticated;
GRANT ALL ON public.explorer_extraction_jobs TO service_role;

CREATE OR REPLACE FUNCTION public.begin_explorer_session_end(p_session_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE current_session public.exploration_sessions%ROWTYPE;
BEGIN
  SELECT * INTO current_session FROM public.exploration_sessions
    WHERE id = p_session_id AND user_id = auth.uid() AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  IF current_session.status NOT IN ('active','ending') THEN
    RAISE EXCEPTION 'Session already ended' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.session_messages WHERE session_id = p_session_id AND stream_status = 'streaming') THEN
    RAISE EXCEPTION 'Wait for the current response to finish before ending the session.' USING ERRCODE = '40001';
  END IF;
  UPDATE public.exploration_sessions SET status = 'ending', ended_at = COALESCE(ended_at, now())
    WHERE id = p_session_id;
  INSERT INTO public.explorer_extraction_jobs(session_id,user_id)
    VALUES (p_session_id,current_session.user_id) ON CONFLICT (session_id) DO NOTHING;
  RETURN current_session.status = 'active';
END;
$$;

-- Recover previously stranded sessions on deployment, without trusting an old
-- provisional extraction_output that may have been written before graph apply.
INSERT INTO public.explorer_extraction_jobs(session_id,user_id)
  SELECT id,user_id FROM public.exploration_sessions WHERE status = 'ending' AND deleted_at IS NULL;

CREATE FUNCTION public.claim_explorer_extraction_jobs(p_limit integer DEFAULT 3, p_session_id uuid DEFAULT NULL)
RETURNS SETOF public.explorer_extraction_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- A crash on the final attempt must become a visible, manually retryable failure.
  UPDATE public.explorer_extraction_jobs j SET status = 'failed', lease_token = NULL,
    lease_expires_at = NULL, last_error_code = 'lease_expired', updated_at = clock_timestamp()
    WHERE j.status = 'running' AND j.lease_expires_at <= clock_timestamp() AND j.attempts >= 5
      AND (p_session_id IS NULL OR j.session_id = p_session_id);
  RETURN QUERY
    WITH ready AS (
      SELECT j.session_id FROM public.explorer_extraction_jobs j
      JOIN public.exploration_sessions s ON s.id = j.session_id AND s.user_id = j.user_id
      WHERE s.status = 'ending' AND s.deleted_at IS NULL AND j.attempts < 5
        AND (p_session_id IS NULL OR j.session_id = p_session_id)
        AND ((j.status IN ('queued','retry_wait') AND j.next_attempt_at <= clock_timestamp())
          OR (j.status = 'running' AND j.lease_expires_at <= clock_timestamp()))
      ORDER BY j.next_attempt_at,j.session_id
      LIMIT greatest(1,least(COALESCE(p_limit,3),3)) FOR UPDATE OF j SKIP LOCKED
    )
    UPDATE public.explorer_extraction_jobs j SET status = 'running', attempts = attempts + 1,
      lease_token = gen_random_uuid(), lease_expires_at = clock_timestamp() + interval '10 minutes',
      updated_at = clock_timestamp()
    FROM ready WHERE j.session_id = ready.session_id RETURNING j.*;
END;
$$;

CREATE FUNCTION public.checkpoint_explorer_extraction(
  p_session_id uuid, p_lease_token uuid, p_extraction jsonb, p_session_summary text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF jsonb_typeof(p_extraction) IS DISTINCT FROM 'object' OR p_session_summary IS NULL THEN
    RAISE EXCEPTION 'Invalid extraction checkpoint' USING ERRCODE = '22023';
  END IF;
  UPDATE public.explorer_extraction_jobs j SET extraction = p_extraction,
    session_summary = p_session_summary, updated_at = clock_timestamp()
    WHERE session_id = p_session_id AND status = 'running' AND lease_token = p_lease_token
      AND lease_expires_at > clock_timestamp()
      AND EXISTS (SELECT 1 FROM public.exploration_sessions s
        WHERE s.id = j.session_id AND s.deleted_at IS NULL AND s.status = 'ending');
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fail_explorer_extraction(p_session_id uuid, p_lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.explorer_extraction_jobs SET
    status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'retry_wait' END,
    next_attempt_at = clock_timestamp() + CASE attempts
      WHEN 1 THEN interval '1 minute' WHEN 2 THEN interval '5 minutes'
      WHEN 3 THEN interval '20 minutes' ELSE interval '1 hour' END,
    lease_token = NULL, lease_expires_at = NULL, last_error_code = 'processing_failed',
    updated_at = clock_timestamp()
    WHERE session_id = p_session_id AND status = 'running' AND lease_token = p_lease_token
      AND lease_expires_at > clock_timestamp();
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.retry_explorer_extraction(p_session_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM id FROM public.exploration_sessions
    WHERE id = p_session_id AND user_id = auth.uid() AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found' USING ERRCODE = '42501'; END IF;
  UPDATE public.explorer_extraction_jobs j SET status = 'queued', attempts = 0,
    next_attempt_at = clock_timestamp(), last_error_code = NULL, updated_at = clock_timestamp()
    WHERE session_id = p_session_id AND status = 'failed'
      AND EXISTS (SELECT 1 FROM public.exploration_sessions s WHERE s.id = j.session_id AND s.status = 'ending');
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.complete_explorer_extraction(p_session_id uuid, p_lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_session public.exploration_sessions%ROWTYPE;
  job public.explorer_extraction_jobs%ROWTYPE;
  item jsonb;
  applied jsonb := '[]'::jsonb;
  final_output jsonb;
  pattern_summary text;
BEGIN
  -- Same lock order as end/retry/delete. Everything below commits or rolls back together.
  SELECT * INTO current_session FROM public.exploration_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND OR current_session.deleted_at IS NOT NULL OR current_session.status <> 'ending' THEN RETURN false; END IF;
  SELECT * INTO job FROM public.explorer_extraction_jobs WHERE session_id = p_session_id FOR UPDATE;
  IF NOT FOUND OR job.user_id <> current_session.user_id OR job.status <> 'running'
    OR job.lease_token IS DISTINCT FROM p_lease_token OR job.lease_expires_at <= clock_timestamp() THEN RETURN false; END IF;
  IF job.extraction IS NULL OR job.session_summary IS NULL THEN
    RAISE EXCEPTION 'Extraction checkpoint missing' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.session_messages WHERE session_id = p_session_id AND stream_status = 'streaming') THEN
    RAISE EXCEPTION 'Session response still streaming' USING ERRCODE = '40001';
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

-- Soft deletion must fence the worker and erase the private checkpoint as well.
CREATE FUNCTION public.delete_explorer_extraction_job() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    DELETE FROM public.explorer_extraction_jobs WHERE session_id = NEW.id;
  ELSIF OLD.deleted_at IS NOT NULL AND NEW.status = 'ending' THEN
    -- Restoring recoverable trash also restores pending completion, with fresh
    -- extraction from the restored conversation rather than a discarded payload.
    INSERT INTO public.explorer_extraction_jobs(session_id,user_id)
      VALUES (NEW.id,NEW.user_id) ON CONFLICT (session_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER explorer_extraction_job_source_deleted AFTER UPDATE OF deleted_at
  ON public.exploration_sessions FOR EACH ROW EXECUTE FUNCTION public.delete_explorer_extraction_job();

REVOKE ALL ON FUNCTION public.claim_explorer_extraction_jobs(integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.checkpoint_explorer_extraction(uuid,uuid,jsonb,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fail_explorer_extraction(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_explorer_extraction(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.retry_explorer_extraction(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.begin_explorer_session_end(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_explorer_extraction_job() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.begin_explorer_session_end(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_explorer_extraction_jobs(integer,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.checkpoint_explorer_extraction(uuid,uuid,jsonb,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_explorer_extraction(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_explorer_extraction(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.retry_explorer_extraction(uuid) TO authenticated;
