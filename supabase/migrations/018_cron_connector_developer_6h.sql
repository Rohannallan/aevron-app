-- Production uses two pg_cron jobs that POST directly to the app (not run-brain-agents):
--   run-brain-connector  -> Agent 2
--   run-brain-developer -> Agent 3
-- This migration preserves each job's existing command and sets a 6-hour cadence
-- (connector on the hour, developer half an hour later).

do $$
declare
  j_connector bigint;
  cmd_connector text;
  j_developer bigint;
  cmd_developer text;
begin
  select jobid, command into j_connector, cmd_connector
  from cron.job
  where jobname = 'run-brain-connector'
  limit 1;

  if j_connector is not null and cmd_connector is not null then
    perform cron.unschedule(j_connector);
    perform cron.schedule('run-brain-connector', '0 */6 * * *', cmd_connector);
  end if;

  select jobid, command into j_developer, cmd_developer
  from cron.job
  where jobname = 'run-brain-developer'
  limit 1;

  if j_developer is not null and cmd_developer is not null then
    perform cron.unschedule(j_developer);
    perform cron.schedule('run-brain-developer', '30 */6 * * *', cmd_developer);
  end if;
end $$;
