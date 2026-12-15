-- Writer Model weekly cron: linguistic extraction (Sun 02:00 UTC), then cognitive synthesiser (Sun 03:00 UTC).
-- Requires extensions: pg_cron, pg_net (Database → Extensions).
--
-- Replace placeholders before running (same workflow as 005_pg_cron.sql):
--   <YOUR_PROJECT_REF>  → Supabase project ref (e.g. abcdefghijklmnopqrst)
--   <YOUR_ANON_KEY>     → NEXT_PUBLIC_SUPABASE_ANON_KEY (Edge Function gateway auth)
--   <YOUR_CRON_SECRET>  → CRON_SECRET (Edge Function x-cron-secret; must match app/Edge secrets)

-- Idempotent: remove prior schedules if this migration is re-applied
do $$
declare
  r record;
begin
  for r in
    select jobid from cron.job
    where jobname in ('linguistic-extractor-weekly', 'writer-model-synthesiser-weekly')
  loop
    perform cron.unschedule(r.jobid);
  end loop;
exception
  when others then null;
end $$;

-- Job 1: linguistic-extractor — all active users (ideas in last 30 days), empty body
select cron.schedule(
  'linguistic-extractor-weekly',
  '0 2 * * 0',
  $$
  select net.http_post(
    url     := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/linguistic-extractor',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <YOUR_ANON_KEY>',
      'x-cron-secret', '<YOUR_CRON_SECRET>'
    ),
    body    := '{}'::jsonb
  ) as request_id;
  $$
);

-- Job 2: writer-model-synthesiser — all active users, one hour after linguistic extraction
select cron.schedule(
  'writer-model-synthesiser-weekly',
  '0 3 * * 0',
  $$
  select net.http_post(
    url     := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/writer-model-synthesiser',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <YOUR_ANON_KEY>',
      'x-cron-secret', '<YOUR_CRON_SECRET>'
    ),
    body    := '{}'::jsonb
  ) as request_id;
  $$
);
