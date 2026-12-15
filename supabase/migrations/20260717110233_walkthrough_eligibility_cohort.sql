-- Walkthrough cohort:
-- - New accounts (default false columns) see each route tour once.
-- - Accounts created within the last 2 days are re-opened for the tours.
-- - Older accounts are marked seen so they are never prompted.

update public.user_profiles as up
set
  has_seen_dashboard_walkthrough = true,
  has_seen_graph_walkthrough = true,
  has_seen_synthesis_walkthrough = true,
  has_seen_exploration_walkthrough = true
from auth.users as au
where up.user_id = au.id
  and au.created_at < (now() - interval '2 days');

update public.user_profiles as up
set
  has_seen_dashboard_walkthrough = false,
  has_seen_graph_walkthrough = false,
  has_seen_synthesis_walkthrough = false,
  has_seen_exploration_walkthrough = false
from auth.users as au
where up.user_id = au.id
  and au.created_at >= (now() - interval '2 days');
