alter table public.user_profiles
  add column if not exists has_seen_dashboard_walkthrough boolean not null default false;

-- The walkthrough is only for people who complete profile setup after this ships.
-- Do not unexpectedly tour existing users on their next dashboard visit.
update public.user_profiles
set has_seen_dashboard_walkthrough = true
where onboarding_completed = true;
