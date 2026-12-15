-- Spatial metadata only; auth.uid() owns every read/write, including RPCs.
create table public.graph_layout_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  epoch bigint not null default 0 check (epoch >= 0)
);
create table public.graph_layout_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  x double precision not null check (abs(x) <= 10000000),
  y double precision not null check (abs(y) <= 10000000),
  ratio double precision,
  angle double precision,
  version bigint not null check (version > 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, key),
  check ((key = 'camera' and ratio between 0.2 and 20 and angle between -100 and 100 and ratio is not null and angle is not null)
    or (key ~ '^[0-9a-fA-F-]{36}$' and ratio is null and angle is null))
);
alter table public.graph_layout_state enable row level security;
alter table public.graph_layout_items enable row level security;
create policy own_layout_state on public.graph_layout_state for select to authenticated using (user_id = auth.uid());
create policy own_layout_items on public.graph_layout_items for select to authenticated using (user_id = auth.uid());
grant select on public.graph_layout_state, public.graph_layout_items to authenticated;
revoke insert, update, delete on public.graph_layout_state, public.graph_layout_items from anon, authenticated;

create function public.read_graph_layout() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('epoch', coalesce((select epoch from graph_layout_state where user_id = auth.uid()), 0),
    'items', coalesce((select jsonb_agg(jsonb_build_object('key', i.key, 'x', i.x, 'y', i.y, 'ratio', i.ratio, 'angle', i.angle, 'version', i.version, 'updated_at', i.updated_at))
      from graph_layout_items i where i.user_id = auth.uid() and (i.key = 'camera' or exists (select 1 from ideas where id::text = i.key and user_id = auth.uid()))), '[]'::jsonb))
$$;

create function public.write_graph_layout(p_write jsonb, p_reset boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare owner_id uuid := auth.uid(); current_epoch bigint; current_version bigint; item_key text;
begin
  if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  insert into graph_layout_state(user_id) values(owner_id) on conflict do nothing;
  select epoch into current_epoch from graph_layout_state where user_id = owner_id for update;
  if (p_write->>'epoch')::bigint is distinct from current_epoch then
    return read_graph_layout() || '{"conflict":true}'::jsonb;
  end if;
  if p_reset then
    delete from graph_layout_items where user_id = owner_id;
    update graph_layout_state set epoch = epoch + 1 where user_id = owner_id;
  else
    item_key := p_write->>'key';
    if item_key is null or (item_key <> 'camera' and not exists(select 1 from ideas where id::text = item_key and user_id = owner_id)) then
      raise exception 'Idea not owned' using errcode = '42501';
    end if;
    select version into current_version from graph_layout_items where user_id = owner_id and key = item_key;
    if (p_write->>'version')::bigint is distinct from coalesce(current_version,0) then
      return read_graph_layout() || '{"conflict":true}'::jsonb;
    end if;
    insert into graph_layout_items(user_id,key,x,y,ratio,angle,version)
    values(owner_id,item_key,(p_write->>'x')::double precision,(p_write->>'y')::double precision,
      (p_write->>'ratio')::double precision,(p_write->>'angle')::double precision,coalesce(current_version,0)+1)
    on conflict(user_id,key) do update set x=excluded.x,y=excluded.y,ratio=excluded.ratio,angle=excluded.angle,version=excluded.version,updated_at=clock_timestamp();
  end if;
  return read_graph_layout() || '{"conflict":false}'::jsonb;
end $$;
revoke all on function public.read_graph_layout() from public, anon;
revoke all on function public.write_graph_layout(jsonb,boolean) from public, anon;
grant execute on function public.read_graph_layout() to authenticated;
grant execute on function public.write_graph_layout(jsonb,boolean) to authenticated;

create function public.delete_idea_layout() returns trigger language plpgsql security definer set search_path='' as $$
begin delete from public.graph_layout_items where user_id=OLD.user_id and key=OLD.id::text; return OLD; end $$;
create trigger delete_idea_layout after delete on public.ideas for each row execute function public.delete_idea_layout();
revoke all on function public.delete_idea_layout() from public;
