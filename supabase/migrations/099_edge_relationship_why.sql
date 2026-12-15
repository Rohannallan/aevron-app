-- Pair-specific explanation of why a typed relationship applies (Connector-generated).
alter table public.knowledge_graph_edges
  add column if not exists relationship_why text;
