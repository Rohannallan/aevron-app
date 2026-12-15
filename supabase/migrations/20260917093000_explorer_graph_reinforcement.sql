CREATE TABLE public.explorer_graph_reinforcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES public.exploration_sessions(id) ON DELETE SET NULL,
  edge_id uuid NOT NULL REFERENCES public.knowledge_graph_edges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL, evidence_turn integer NOT NULL, evidence_quote text NOT NULL,
  source_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(session_id,edge_id)
);
ALTER TABLE public.explorer_graph_reinforcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.explorer_graph_reinforcements FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.explorer_graph_reinforcements TO authenticated;
CREATE POLICY reinforcement_owner ON public.explorer_graph_reinforcements FOR SELECT TO authenticated USING(user_id=auth.uid());

CREATE FUNCTION public.reinforce_explorer_graph_edge(p_session_id uuid,p_user_id uuid,p_item jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.exploration_sessions%ROWTYPE; e public.knowledge_graph_edges%ROWTYPE; a text; b text;
BEGIN
  SELECT * INTO s FROM public.exploration_sessions WHERE id=p_session_id AND user_id=p_user_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR s.status<>'ending' THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM public.session_messages WHERE session_id=s.id AND stream_status='streaming') THEN RETURN false; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.session_messages u JOIN public.session_messages v
    ON v.session_id=u.session_id AND v.turn_number=u.turn_number AND v.role='assistant'
    WHERE u.session_id=s.id AND u.user_id=p_user_id AND u.role='user'
      AND u.turn_number=(p_item->>'evidence_turn')::integer
      AND length(btrim(p_item->>'evidence_quote'))>0 AND position(p_item->>'evidence_quote' in u.content)>0
      AND coalesce(u.stream_status,'complete')='complete' AND coalesce(v.stream_status,'complete')='complete') THEN RETURN false; END IF;
  SELECT * INTO e FROM public.knowledge_graph_edges WHERE id=(p_item->>'edge_id')::uuid AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND OR e.archived_at IS NOT NULL OR e.resolution_id IS NOT NULL OR e.contradiction OR e.relationship_type='contradicts' THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM public.explorer_graph_reinforcements WHERE session_id=s.id AND edge_id=e.id) THEN RETURN true; END IF;
  PERFORM id FROM public.ideas WHERE id IN(e.source_idea_id,e.target_idea_id) ORDER BY id FOR UPDATE;
  SELECT raw_content INTO a FROM public.ideas WHERE id=e.source_idea_id AND user_id=p_user_id;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT raw_content INTO b FROM public.ideas WHERE id=e.target_idea_id AND user_id=p_user_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_item->'snapshot' IS DISTINCT FROM jsonb_build_object('edge_id',e.id,'idea_id_a',e.source_idea_id,'idea_id_b',e.target_idea_id,
    'content_a',a,'content_b',b,'relationship_type',e.relationship_type,'contradiction',e.contradiction,'contradiction_reason',e.contradiction_reason) THEN RETURN false; END IF;
  IF EXISTS(SELECT endpoint FROM unnest(ARRAY[e.source_idea_id,e.target_idea_id]) endpoint
    WHERE endpoint IS DISTINCT FROM s.idea_id AND NOT EXISTS(SELECT 1 FROM public.session_messages m
      JOIN public.session_messages v ON v.session_id=m.session_id AND v.turn_number=m.turn_number AND v.role='assistant'
      WHERE m.session_id=s.id AND endpoint=ANY(m.retrieved_idea_ids)
        AND coalesce(m.stream_status,'complete')='complete' AND coalesce(v.stream_status,'complete')='complete')) THEN RETURN false; END IF;
  IF coalesce(length(btrim(p_item->>'reason')),0)=0 THEN RETURN false; END IF;
  INSERT INTO public.explorer_graph_reinforcements(session_id,edge_id,user_id,reason,evidence_turn,evidence_quote)
    VALUES(s.id,e.id,p_user_id,p_item->>'reason',(p_item->>'evidence_turn')::integer,p_item->>'evidence_quote');
  UPDATE public.knowledge_graph_edges SET session_reinforced=true WHERE id=e.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.reinforce_explorer_graph_edge(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reinforce_explorer_graph_edge(uuid,uuid,jsonb) TO service_role;
CREATE FUNCTION public.redact_reinforcement_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN UPDATE public.explorer_graph_reinforcements SET reason='source_deleted',evidence_quote='source_deleted',source_deleted=true WHERE session_id=OLD.id; RETURN OLD; END $$;
CREATE TRIGGER redact_reinforcement_source BEFORE DELETE ON public.exploration_sessions FOR EACH ROW EXECUTE FUNCTION public.redact_reinforcement_source();
REVOKE ALL ON FUNCTION public.redact_reinforcement_source() FROM PUBLIC;
