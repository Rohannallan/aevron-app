-- Soft-delete (grace period): idea row kept until purge; agents and live graph exclude these rows.
-- App filters: lib/ideas/active-queries.ts (IDEAS_PENDING_DELETE_AT, excludePendingDeleteIdeas).
alter table public.ideas
  add column if not exists deletion_scheduled_at timestamptz null;

comment on column public.ideas.deletion_scheduled_at is
  'When set, idea is pending permanent delete until this time; excluded from agents and default UX. Purge job deletes the row after this instant.';

create index if not exists ideas_deletion_scheduled_at_idx
  on public.ideas (deletion_scheduled_at)
  where deletion_scheduled_at is not null;

-- Tagger similarity must not match ideas pending deletion.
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
    and i.deletion_scheduled_at is null
    and (match_idea_id is null or i.id != match_idea_id)
    and 1 - (i.embedding <=> query_embedding) > 0.1
  order by i.embedding <=> query_embedding
  limit match_count;
$$;
