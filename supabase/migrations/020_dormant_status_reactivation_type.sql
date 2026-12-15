-- Applied out of band on linked Supabase project before this migration file was added.

alter table public.ideas drop constraint if exists ideas_status_check;
alter table public.ideas add constraint ideas_status_check
  check (status in (
    'raw', 'tagging', 'tagged',
    'connecting', 'connected',
    'developing', 'developed',
    'dormant'
  ));

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'new_development',
    'new_version',
    'contradiction',
    'pattern',
    'reactivation'
  ));
