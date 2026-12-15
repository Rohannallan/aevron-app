-- Phase 3: The Brain — schema additions (idempotent)

-- New columns on ideas
alter table public.ideas
  add column if not exists contradiction_flag boolean not null default false,
  add column if not exists themes text[] not null default '{}';

-- New columns on developments
alter table public.developments
  add column if not exists opening_paragraph text,
  add column if not exists questions_to_explore text[];

-- Unique constraint on developments.idea_id so agents can upsert
-- ADD CONSTRAINT has no IF NOT EXISTS before PG17, so guard with a DO block
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'developments_idea_id_unique'
  ) then
    alter table public.developments
      add constraint developments_idea_id_unique unique (idea_id);
  end if;
end
$$;

-- RLS for developments insert/update
-- DROP IF EXISTS before CREATE avoids "already exists" on re-runs
drop policy if exists "Users insert own developments" on public.developments;
create policy "Users insert own developments"
  on public.developments for insert
  with check (
    exists (
      select 1 from public.ideas
      where ideas.id = developments.idea_id
        and ideas.user_id = auth.uid()
    )
  );

drop policy if exists "Users update own developments" on public.developments;
create policy "Users update own developments"
  on public.developments for update
  using (
    exists (
      select 1 from public.ideas
      where ideas.id = developments.idea_id
        and ideas.user_id = auth.uid()
    )
  );

-- Track when each user last visited the dashboard
create table if not exists public.user_sessions (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  last_visited_at timestamptz not null default now()
);

alter table public.user_sessions enable row level security;

drop policy if exists "Users select own session" on public.user_sessions;
create policy "Users select own session"
  on public.user_sessions for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own session" on public.user_sessions;
create policy "Users insert own session"
  on public.user_sessions for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own session" on public.user_sessions;
create policy "Users update own session"
  on public.user_sessions for update
  using (auth.uid() = user_id);
