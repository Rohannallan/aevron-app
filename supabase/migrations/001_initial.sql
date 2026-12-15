-- Enable pgvector for future semantic search
create extension if not exists vector;

-- Ideas table
create table if not exists public.ideas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  raw_content text not null,
  status      text not null default 'raw' check (status in ('raw', 'processing', 'developed', 'published')),
  created_at  timestamptz not null default now()
);

-- Developments table
create table if not exists public.developments (
  id                uuid primary key default gen_random_uuid(),
  idea_id           uuid not null references public.ideas(id) on delete cascade,
  connections       text,
  research_notes    text,
  contradictions    text,
  suggested_angles  text,
  generated_at      timestamptz not null default now()
);

-- Knowledge graph edges
create table if not exists public.knowledge_graph_edges (
  id               uuid primary key default gen_random_uuid(),
  source_idea_id   uuid not null references public.ideas(id) on delete cascade,
  target_idea_id   uuid not null references public.ideas(id) on delete cascade,
  relationship_type text not null,
  strength_score   float4 not null default 0.5 check (strength_score between 0 and 1)
);

-- Row-level security: users can only see and modify their own ideas
alter table public.ideas enable row level security;

create policy "Users see own ideas"
  on public.ideas for select
  using (auth.uid() = user_id);

create policy "Users insert own ideas"
  on public.ideas for insert
  with check (auth.uid() = user_id);

create policy "Users update own ideas"
  on public.ideas for update
  using (auth.uid() = user_id);

create policy "Users delete own ideas"
  on public.ideas for delete
  using (auth.uid() = user_id);

-- RLS for developments (inherit through idea ownership)
alter table public.developments enable row level security;

create policy "Users see own developments"
  on public.developments for select
  using (
    exists (
      select 1 from public.ideas
      where ideas.id = developments.idea_id
        and ideas.user_id = auth.uid()
    )
  );

-- RLS for knowledge graph edges
alter table public.knowledge_graph_edges enable row level security;

create policy "Users see own edges"
  on public.knowledge_graph_edges for select
  using (
    exists (
      select 1 from public.ideas
      where ideas.id = knowledge_graph_edges.source_idea_id
        and ideas.user_id = auth.uid()
    )
  );

-- Index for fast per-user idea lookups
create index if not exists ideas_user_id_created_at_idx
  on public.ideas(user_id, created_at desc);
