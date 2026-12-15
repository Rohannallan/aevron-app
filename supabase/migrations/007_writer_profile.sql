-- writer_profiles: stores writing samples and voice analysis per user
create table if not exists public.writer_profiles (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null unique references auth.users(id) on delete cascade,
  writing_samples text not null default '',
  voice_analysis  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.writer_profiles enable row level security;

drop policy if exists "Users select own profile" on public.writer_profiles;
create policy "Users select own profile"
  on public.writer_profiles for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own profile" on public.writer_profiles;
create policy "Users insert own profile"
  on public.writer_profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own profile" on public.writer_profiles;
create policy "Users update own profile"
  on public.writer_profiles for update
  using (auth.uid() = user_id);

-- source_url on ideas for URL capture attribution
alter table public.ideas add column if not exists source_url text;
