create table if not exists public.finance_retrieval_runs (
  id uuid primary key default gen_random_uuid(),
  trace_id text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  idea_id uuid references public.ideas(id) on delete set null,
  entity text not null,
  finance_mode text not null,
  started_at timestamptz not null,
  created_at timestamptz not null default now(),
  elapsed_ms integer not null check (elapsed_ms >= 0),
  queries jsonb not null default '[]'::jsonb,
  source_attempts jsonb not null default '[]'::jsonb,
  fields_found jsonb not null default '[]'::jsonb,
  fields_unresolved jsonb not null default '[]'::jsonb,
  search_passes integer not null default 0,
  page_fetches integer not null default 0,
  pdf_fetches integer not null default 0,
  vision_fetches integer not null default 0,
  cache_status text not null default 'not_applicable',
  diagnostics jsonb not null default '{}'::jsonb,
  pack_version text not null,
  evidence_timestamp timestamptz not null
);

create index if not exists finance_retrieval_runs_user_created_idx
  on public.finance_retrieval_runs (user_id, created_at desc);
create index if not exists finance_retrieval_runs_entity_created_idx
  on public.finance_retrieval_runs (entity, created_at desc);

alter table public.finance_retrieval_runs enable row level security;

drop policy if exists "Users select own finance retrieval runs" on public.finance_retrieval_runs;
create policy "Users select own finance retrieval runs"
  on public.finance_retrieval_runs for select using (auth.uid() = user_id);

drop policy if exists "Users insert own finance retrieval runs" on public.finance_retrieval_runs;
create policy "Users insert own finance retrieval runs"
  on public.finance_retrieval_runs for insert with check (auth.uid() = user_id);
