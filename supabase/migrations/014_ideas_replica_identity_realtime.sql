-- Full row replica identity helps postgres_changes UPDATE payloads include complete row data for Realtime filters.
alter table public.ideas replica identity full;
