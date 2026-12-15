-- Allow agent pipeline statuses (tagger → connector → developer)
alter table public.ideas drop constraint if exists ideas_status_check;
alter table public.ideas add constraint ideas_status_check
  check (status in ('raw', 'processing', 'tagged', 'connected', 'developed', 'published'));
