-- Default CREATE FUNCTION grants EXECUTE to PUBLIC, which includes anon.
-- REVOKE FROM PUBLIC does not remove the separate anon/authenticated grants
-- Supabase still shows. Tighten Explorer RPCs to the roles the app actually uses.

-- Worker / service_role only
REVOKE ALL ON FUNCTION public.claim_explorer_extraction_jobs(integer, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.checkpoint_explorer_extraction(uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_explorer_extraction(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_explorer_extraction(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_explorer_graph_edge(uuid, uuid, uuid, text, integer, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reinforce_explorer_graph_edge(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_evidenced_idea(uuid, text, text, jsonb, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_explorer_extraction_jobs(integer, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.checkpoint_explorer_extraction(uuid, uuid, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_explorer_extraction(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_explorer_extraction(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_explorer_graph_edge(uuid, uuid, uuid, text, integer, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.reinforce_explorer_graph_edge(uuid, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_evidenced_idea(uuid, text, text, jsonb, uuid, uuid, uuid, text) TO service_role;

-- Signed-in owner RPCs. Never anon.
REVOKE ALL ON FUNCTION public.begin_explorer_session_end(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.retry_explorer_extraction(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.begin_explorer_turn(uuid, integer, text, uuid[], jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_explorer_turn(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recover_stale_explorer_turn(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.truncate_explorer_session(uuid, integer, timestamptz, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.permanently_delete_sources(uuid[], text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.read_graph_layout() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.write_graph_layout(jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_explorer_session_end(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.retry_explorer_extraction(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.begin_explorer_turn(uuid, integer, text, uuid[], jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.finalize_explorer_turn(uuid, uuid, jsonb, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.recover_stale_explorer_turn(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.truncate_explorer_session(uuid, integer, timestamptz, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.permanently_delete_sources(uuid[], text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_graph_layout() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.write_graph_layout(jsonb, boolean) TO authenticated, service_role;

-- Trigger bodies are not RPCs
REVOKE ALL ON FUNCTION public.delete_explorer_extraction_job() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_idea_layout() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redact_deleted_source() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redact_reinforcement_source() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_graph_resolution() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_graph_contradiction_flags() FROM PUBLIC, anon, authenticated;
