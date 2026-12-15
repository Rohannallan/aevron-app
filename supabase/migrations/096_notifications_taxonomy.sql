-- 5f-i: eight-category notification taxonomy + deep-link columns.
-- 5f-0: users could SELECT/INSERT notifications but not UPDATE is_read
-- (no UPDATE policy; GET /api/notifications mark-all was a silent no-op).

alter table public.notifications
  add column if not exists thread_id uuid references public.threads(id) on delete set null,
  add column if not exists session_id uuid references public.exploration_sessions(id) on delete set null,
  add column if not exists payload jsonb not null default '{}'::jsonb;

create index if not exists notifications_user_unread_created_idx
  on public.notifications (user_id, is_read, created_at desc);

create index if not exists notifications_thread_id_idx
  on public.notifications (thread_id)
  where thread_id is not null;

create index if not exists notifications_session_id_idx
  on public.notifications (session_id)
  where session_id is not null;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in (
    'new_development',
    'new_version',
    'contradiction',
    'thought_evolution',
    'thread_formation',
    'thread_pm_update',
    'cross_thread',
    'explorer_session'
  ));

drop policy if exists "Users update own notifications" on public.notifications;
create policy "Users update own notifications"
  on public.notifications
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
