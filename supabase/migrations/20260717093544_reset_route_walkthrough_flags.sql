-- The initial route walkthrough backfill marked existing profiles as seen
-- before the provider could render. Reset once so every completed profile
-- receives each new route tour on its next visit.
update public.user_profiles
set
  has_seen_graph_walkthrough = false,
  has_seen_synthesis_walkthrough = false,
  has_seen_exploration_walkthrough = false
where onboarding_completed = true;
