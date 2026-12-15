alter table public.user_profiles
add column if not exists has_seen_onboarding boolean not null default false;
