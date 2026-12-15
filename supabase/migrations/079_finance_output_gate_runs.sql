create table if not exists public.finance_output_gate_runs (
  id uuid primary key default gen_random_uuid(),
  gate_run_id text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  idea_id uuid references public.ideas(id) on delete set null,
  agent text not null,
  policy_version text not null,
  deployment_sha text not null,
  retrieval_trace_id text,
  primary_authority_state text not null,
  ok boolean not null,
  violation_codes text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists finance_output_gate_runs_user_created_idx
  on public.finance_output_gate_runs (user_id, created_at desc);
create index if not exists finance_output_gate_runs_policy_idx
  on public.finance_output_gate_runs (policy_version, deployment_sha, created_at desc);

alter table public.finance_output_gate_runs enable row level security;

drop policy if exists "Users select own finance output gate runs" on public.finance_output_gate_runs;
create policy "Users select own finance output gate runs"
  on public.finance_output_gate_runs for select using (auth.uid() = user_id);

drop policy if exists "Users insert own finance output gate runs" on public.finance_output_gate_runs;
create policy "Users insert own finance output gate runs"
  on public.finance_output_gate_runs for insert with check (auth.uid() = user_id);
