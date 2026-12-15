-- Production daily cron (replaces 6-hour brain sweeps and weekly writer-model jobs).
-- Requires extensions: pg_cron, pg_net (Database → Extensions).
--
-- Production jobs (UTC):
--   run-brain-connector              0 0 * * *  → POST /api/agents/connector
--   run-brain-synthesiser            0 1 * * *  → POST /api/agents/synthesiser
--   linguistic-extractor-daily       0 2 * * *  → Edge linguistic-extractor
--   writer-model-synthesiser-daily   0 3 * * *  → Edge writer-model-synthesiser
--
-- Developer is NOT scheduled — capture-time orchestrator routes to developer when appropriate.
-- Writer model: cron fires daily; Edge function skips users updated within the last 2 days.
--
-- Placeholders for net-new installs (same workflow as 005 / 029):
--   <YOUR_PROJECT_REF>  → Supabase project ref
--   <YOUR_ANON_KEY>     → NEXT_PUBLIC_SUPABASE_ANON_KEY
--   <YOUR_APP_URL>      → NEXT_PUBLIC_APP_URL (no trailing slash)
--   <YOUR_CRON_SECRET>  → CRON_SECRET

-- 1) Remove deprecated jobs
do $$
declare
  r record;
begin
  for r in
    select jobid from cron.job
    where jobname in (
      'run-brain-agents',
      'run-brain-developer',
      'linguistic-extractor-weekly',
      'writer-model-synthesiser-weekly'
    )
  loop
    perform cron.unschedule(r.jobid);
  end loop;
exception
  when others then null;
end $$;

-- 2) Connector: daily (preserve stored command when job already exists)
do $$
declare
  j bigint;
  cmd text;
begin
  select jobid, command into j, cmd
  from cron.job
  where jobname = 'run-brain-connector'
  limit 1;

  if j is not null and cmd is not null then
    perform cron.unschedule(j);
    perform cron.schedule('run-brain-connector', '0 0 * * *', cmd);
  end if;
exception
  when others then null;
end $$;

-- 3) Synthesiser: daily (preserve command, or create placeholder row)
do $$
declare
  j bigint;
  cmd text;
begin
  select jobid, command into j, cmd
  from cron.job
  where jobname = 'run-brain-synthesiser'
  limit 1;

  if j is not null and cmd is not null then
    perform cron.unschedule(j);
    perform cron.schedule('run-brain-synthesiser', '0 1 * * *', cmd);
  elsif not exists (select 1 from cron.job where jobname = 'run-brain-synthesiser') then
    perform cron.schedule(
      'run-brain-synthesiser',
      '0 1 * * *',
      $cmd$
      select net.http_post(
        url     := '<YOUR_APP_URL>/api/agents/synthesiser',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', '<YOUR_CRON_SECRET>'
        ),
        body    := '{}'::jsonb
      ) as request_id;
      $cmd$
    );
  end if;
exception
  when others then null;
end $$;

-- 4) Linguistic extractor: migrate weekly → daily (preserve command, or placeholder)
do $$
declare
  r record;
  j bigint;
  cmd text;
begin
  for r in
    select jobid, command from cron.job
    where jobname = 'linguistic-extractor-weekly'
  loop
    perform cron.unschedule(r.jobid);
    perform cron.schedule('linguistic-extractor-daily', '0 2 * * *', r.command);
  end loop;

  select jobid, command into j, cmd
  from cron.job
  where jobname = 'linguistic-extractor-daily'
  limit 1;

  if j is not null and cmd is not null then
    perform cron.unschedule(j);
    perform cron.schedule('linguistic-extractor-daily', '0 2 * * *', cmd);
  elsif not exists (select 1 from cron.job where jobname = 'linguistic-extractor-daily') then
    perform cron.schedule(
      'linguistic-extractor-daily',
      '0 2 * * *',
      $cmd$
      select net.http_post(
        url     := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/linguistic-extractor',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer <YOUR_ANON_KEY>',
          'x-cron-secret', '<YOUR_CRON_SECRET>'
        ),
        body    := '{}'::jsonb
      ) as request_id;
      $cmd$
    );
  end if;
exception
  when others then null;
end $$;

-- 5) Writer model: migrate weekly → daily (preserve command, or placeholder)
do $$
declare
  r record;
  j bigint;
  cmd text;
begin
  for r in
    select jobid, command from cron.job
    where jobname = 'writer-model-synthesiser-weekly'
  loop
    perform cron.unschedule(r.jobid);
    perform cron.schedule('writer-model-synthesiser-daily', '0 3 * * *', r.command);
  end loop;

  select jobid, command into j, cmd
  from cron.job
  where jobname = 'writer-model-synthesiser-daily'
  limit 1;

  if j is not null and cmd is not null then
    perform cron.unschedule(j);
    perform cron.schedule('writer-model-synthesiser-daily', '0 3 * * *', cmd);
  elsif not exists (select 1 from cron.job where jobname = 'writer-model-synthesiser-daily') then
    perform cron.schedule(
      'writer-model-synthesiser-daily',
      '0 3 * * *',
      $cmd$
      select net.http_post(
        url     := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/writer-model-synthesiser',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer <YOUR_ANON_KEY>',
          'x-cron-secret', '<YOUR_CRON_SECRET>'
        ),
        body    := '{}'::jsonb
      ) as request_id;
      $cmd$
    );
  end if;
exception
  when others then null;
end $$;

comment on column public.user_profiles.linguistic_profile is
  'Daily linguistic extraction output from linguistic-extractor. Kept separate from cognitive_map.';
