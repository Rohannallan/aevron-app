-- Bearer tokens for the layer read. The plaintext is never stored.
-- A request with no session looks the token up by hash using the service role.
-- Authenticated users can see and revoke only their own rows.

create table public.layer_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index layer_tokens_user_id_idx on public.layer_tokens (user_id);

alter table public.layer_tokens enable row level security;
alter table public.layer_tokens force row level security;

create policy layer_tokens_select on public.layer_tokens
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy layer_tokens_insert on public.layer_tokens
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy layer_tokens_update on public.layer_tokens
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.layer_tokens from public, anon;
grant select, insert, update on public.layer_tokens to authenticated;
