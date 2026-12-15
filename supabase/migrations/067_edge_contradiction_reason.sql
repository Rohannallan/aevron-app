-- Why a contradiction was flagged (Connector-generated explanation).
-- Null when contradiction is false, or for edges scored before this column existed.
alter table public.knowledge_graph_edges
  add column if not exists contradiction_reason text;
