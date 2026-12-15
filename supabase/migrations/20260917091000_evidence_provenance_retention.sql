-- Source material has no time-based expiry. Trash remains recoverable.
ALTER TABLE public.imported_idea_candidates ADD COLUMN evidence_refs jsonb NOT NULL DEFAULT '[]';
CREATE TABLE public.idea_provenance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  approval_source_key text NOT NULL,
  source_session_id uuid REFERENCES public.exploration_sessions(id) ON DELETE SET NULL,
  import_session_id uuid REFERENCES public.import_sessions(id) ON DELETE SET NULL,
  evidence_refs jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(evidence_refs) = 'array'),
  source_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, approval_source_key)
);
ALTER TABLE public.idea_provenance ENABLE ROW LEVEL SECURITY;
CREATE POLICY provenance_read_own ON public.idea_provenance FOR SELECT TO authenticated USING(user_id = auth.uid());
GRANT SELECT ON public.idea_provenance TO authenticated;

-- Server-only approval: one transaction prevents retry/concurrent duplicate ideas.
CREATE FUNCTION public.approve_evidenced_idea(p_user_id uuid, p_key text, p_content text,
  p_refs jsonb, p_session_id uuid DEFAULT NULL, p_import_id uuid DEFAULT NULL,
  p_candidate_id uuid DEFAULT NULL, p_gate text DEFAULT 'SILENT') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE result uuid;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || p_key, 0));
  SELECT idea_id INTO result FROM idea_provenance WHERE user_id = p_user_id AND approval_source_key = p_key;
  IF FOUND THEN RETURN result; END IF;
  IF p_session_id IS NOT NULL THEN
    PERFORM 1 FROM exploration_sessions WHERE id = p_session_id AND user_id = p_user_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Source not found'; END IF;
  ELSIF p_import_id IS NOT NULL THEN
    PERFORM 1 FROM import_sessions WHERE id = p_import_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Source not found'; END IF;
    PERFORM 1 FROM imported_idea_candidates WHERE id = p_candidate_id AND import_session_id = p_import_id AND user_id = p_user_id AND status = 'pending' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Candidate not found'; END IF;
  ELSE RAISE EXCEPTION 'Source required'; END IF;
  INSERT INTO ideas(user_id, raw_content, status, themes, session_count, source, import_session_id, output_agent_gate)
    VALUES(p_user_id,p_content,'raw','{}',0,CASE WHEN p_import_id IS NULL THEN 'exploration' ELSE 'import' END,p_import_id,jsonb_build_object('status',p_gate)) RETURNING id INTO result;
  INSERT INTO idea_provenance(user_id,idea_id,approval_source_key,source_session_id,import_session_id,evidence_refs)
    VALUES(p_user_id,result,p_key,p_session_id,p_import_id,p_refs);
  IF p_candidate_id IS NOT NULL THEN
    UPDATE imported_idea_candidates SET status='approved',idea_id=result WHERE id=p_candidate_id AND user_id=p_user_id;
    UPDATE import_sessions SET ideas_approved=ideas_approved+1 WHERE id=p_import_id AND user_id=p_user_id;
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.approve_evidenced_idea(uuid,text,text,jsonb,uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_evidenced_idea(uuid,text,text,jsonb,uuid,uuid,uuid,text) TO service_role;

ALTER TABLE public.explorer_graph_resolutions ADD COLUMN source_deleted boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.redact_deleted_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE idea_provenance p SET source_deleted=true, evidence_refs=(
    SELECT coalesce(jsonb_agg((ref - 'quote' - 'locator' - 'contentHash') ||
      '{"quote":"","locator":{},"contentHash":"","sourceDeleted":true}'::jsonb),'[]'::jsonb)
    FROM jsonb_array_elements(p.evidence_refs) ref)
    WHERE (TG_TABLE_NAME='exploration_sessions' AND p.source_session_id=OLD.id)
       OR (TG_TABLE_NAME='import_sessions' AND p.import_session_id=OLD.id);
  IF TG_TABLE_NAME='exploration_sessions' THEN
    UPDATE explorer_graph_resolutions SET resolution_note='source_deleted', evidence_quote='source_deleted',
      previous_edge='{"source_deleted":true}', source_deleted=true WHERE session_id=OLD.id;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER redact_session_source BEFORE DELETE ON public.exploration_sessions FOR EACH ROW EXECUTE FUNCTION public.redact_deleted_source();
CREATE TRIGGER redact_import_source BEFORE DELETE ON public.import_sessions FOR EACH ROW EXECUTE FUNCTION public.redact_deleted_source();

CREATE FUNCTION public.permanently_delete_sources(p_ids uuid[], p_kind text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE removed integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_kind='session' THEN
    DELETE FROM exploration_sessions WHERE id=ANY(p_ids) AND user_id=auth.uid() AND deleted_at IS NOT NULL;
  ELSIF p_kind='import' THEN
    DELETE FROM import_sessions WHERE id=ANY(p_ids) AND user_id=auth.uid();
  ELSE RAISE EXCEPTION 'Invalid source kind'; END IF;
  GET DIAGNOSTICS removed=ROW_COUNT;
  RETURN removed;
END $$;
REVOKE ALL ON FUNCTION public.permanently_delete_sources(uuid[],text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.permanently_delete_sources(uuid[],text) TO authenticated;
NOTIFY pgrst, 'reload schema';
