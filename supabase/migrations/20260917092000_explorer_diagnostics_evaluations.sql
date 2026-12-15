-- Private metadata only. No transcript, prompts, provider errors, or hidden reasoning.
create table public.explorer_turn_diagnostics (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.exploration_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  assistant_message_id uuid not null references public.session_messages(id) on delete cascade,
  attempt integer not null check (attempt > 0),
  metadata jsonb not null,
  created_at timestamptz not null default now(),
  unique (assistant_message_id, attempt)
);
create index explorer_turn_diagnostics_session_idx on public.explorer_turn_diagnostics(session_id);
alter table public.explorer_turn_diagnostics enable row level security;
create policy explorer_diagnostics_owner on public.explorer_turn_diagnostics for all to authenticated
using (user_id = auth.uid() and exists (
  select 1 from public.exploration_sessions s where s.id = session_id and s.user_id = auth.uid() and s.deleted_at is null
)) with check (user_id = auth.uid() and exists (
  select 1 from public.exploration_sessions s join public.session_messages m on m.session_id = s.id
  where s.id = explorer_turn_diagnostics.session_id and s.user_id = auth.uid() and s.deleted_at is null
    and m.id = assistant_message_id and m.role = 'assistant'
));

create table public.explorer_private_evaluations (
  id uuid primary key default gen_random_uuid(),
  source_session_id uuid not null references public.exploration_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  evaluator_version text not null,
  report jsonb not null,
  created_at timestamptz not null default now()
);
create index explorer_private_evaluations_session_idx on public.explorer_private_evaluations(source_session_id);
alter table public.explorer_private_evaluations enable row level security;
create policy explorer_evaluation_owner on public.explorer_private_evaluations for all to authenticated
using (user_id = auth.uid() and exists (
  select 1 from public.exploration_sessions s where s.id = source_session_id and s.user_id = auth.uid() and s.deleted_at is null
)) with check (user_id = auth.uid() and exists (
  select 1 from public.exploration_sessions s where s.id = source_session_id and s.user_id = auth.uid() and s.deleted_at is null
));
