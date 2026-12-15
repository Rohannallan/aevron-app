-- Add embedding column to ideas
alter table public.ideas add column if not exists embedding vector(1536);

-- HNSW index for fast cosine similarity search
create index if not exists ideas_embedding_hnsw_idx
  on public.ideas using hnsw (embedding vector_cosine_ops);

-- Unique constraint on edges so we can upsert safely
alter table public.knowledge_graph_edges
  add constraint knowledge_graph_edges_source_target_unique
  unique (source_idea_id, target_idea_id);

-- Similarity search function
-- match_idea_id: exclude this idea from results (pass NULL for search)
create or replace function find_similar_ideas(
  query_embedding vector(1536),
  match_user_id   uuid,
  match_count     int  default 5,
  match_idea_id   uuid default null
)
returns table (id uuid, raw_content text, similarity float)
language sql stable
as $$
  select
    i.id,
    i.raw_content,
    1 - (i.embedding <=> query_embedding) as similarity
  from public.ideas i
  where
    i.user_id = match_user_id
    and i.embedding is not null
    and (match_idea_id is null or i.id != match_idea_id)
    and 1 - (i.embedding <=> query_embedding) > 0.1
  order by i.embedding <=> query_embedding
  limit match_count;
$$;
