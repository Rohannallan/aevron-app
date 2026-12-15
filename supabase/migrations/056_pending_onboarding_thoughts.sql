-- Guest thoughts captured before email confirmation (cross-device safe).
create table if not exists public.pending_onboarding_thoughts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  thoughts text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pending_onboarding_thoughts enable row level security;

drop policy if exists "Users can view own pending onboarding thoughts"
  on public.pending_onboarding_thoughts;
create policy "Users can view own pending onboarding thoughts"
  on public.pending_onboarding_thoughts for select
  using (auth.uid() = user_id);

drop policy if exists "Users can delete own pending onboarding thoughts"
  on public.pending_onboarding_thoughts;
create policy "Users can delete own pending onboarding thoughts"
  on public.pending_onboarding_thoughts for delete
  using (auth.uid() = user_id);

-- Inserts happen via service role during signup (no session before email confirm).
revoke insert, update on public.pending_onboarding_thoughts from anon, authenticated;

comment on table public.pending_onboarding_thoughts is
  'Guest onboarding thoughts stashed at signup so finish works after verify on another device';
