alter table public.knowledge_graph_edges
  add column if not exists contradiction boolean not null default false;
