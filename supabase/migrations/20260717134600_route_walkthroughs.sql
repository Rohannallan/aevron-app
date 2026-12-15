alter table public.user_profiles
  add column if not exists has_seen_graph_walkthrough boolean not null default false,
  add column if not exists has_seen_synthesis_walkthrough boolean not null default false,
  add column if not exists has_seen_exploration_walkthrough boolean not null default false;
