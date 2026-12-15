-- Migration 006: archival and agent tracking (idempotent)

-- ideas: track which agent last touched the row and when
alter table public.ideas
  add column if not exists last_agent_run timestamptz,
  add column if not exists agent_version  text;

-- knowledge_graph_edges: soft-delete weak connections instead of hard-deleting
alter table public.knowledge_graph_edges
  add column if not exists archived_at timestamptz;
