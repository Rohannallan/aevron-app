-- Exclude multiple idea IDs from similarity search (e.g. co-captured siblings).
create or replace function find_similar_ideas(
  query_embedding vector(1536),
  match_user_id   uuid,
  match_count     int  default 5,
  match_idea_id   uuid default null,
  exclude_idea_ids uuid[] default null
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
    and i.deletion_scheduled_at is null
    and (match_idea_id is null or i.id != match_idea_id)
    and (
      exclude_idea_ids is null
      or cardinality(exclude_idea_ids) = 0
      or not (i.id = any (exclude_idea_ids))
    )
    and 1 - (i.embedding <=> query_embedding) > 0.1
  order by i.embedding <=> query_embedding
  limit match_count;
$$;
