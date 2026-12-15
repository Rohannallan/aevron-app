-- Synthesiser agent output: hidden theses from idea clusters

create table if not exists public.syntheses (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  cluster_hash      text not null,
  cluster_idea_ids  uuid[] not null,
  bridge_idea_id    uuid references public.ideas(id) on delete set null,
  is_bridge_result  boolean not null default false,
  hidden_thesis     text,
  writing_angle     text,
  confidence_score  float4 not null default 0 check (confidence_score between 0 and 1),
  status            text not null check (status in ('complete', 'failed', 'superseded')),
  created_at        timestamptz not null default now()
);

create index if not exists syntheses_user_cluster_hash_idx
  on public.syntheses (user_id, cluster_hash);

create index if not exists syntheses_user_status_created_idx
  on public.syntheses (user_id, status, created_at desc);

alter table public.syntheses enable row level security;

drop policy if exists "Users see own syntheses" on public.syntheses;
create policy "Users see own syntheses"
  on public.syntheses for select
  using (auth.uid() = user_id);
