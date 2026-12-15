-- Re-enable pg_cron jobs after manual pause or schedule drift.
-- SUPERSEDED for schedule content by 052_daily_cron_production.sql (daily production jobs).
-- Safe to re-run 052 or scripts/reenable-cron.sh instead of this migration.
--
-- Brain agents (pick one production pattern — usually connector + developer, or run-brain-agents):
--   run-brain-agents       → Edge run-connector (005)
--   run-brain-connector    → POST /api/agents/connector (018)
--   run-brain-developer    → POST /api/agents/developer (018)
--
-- Writer model (029):
--   linguistic-extractor-weekly
--   writer-model-synthesiser-weekly
--
-- If a job row no longer exists, recreate it via docs/operations.md or scripts/reenable-cron.sh.
-- Note: direct UPDATE on cron.job is not permitted on hosted Supabase; use cron.schedule only.

-- 1) Restore 6-hour brain-agent cadence (preserve stored net.http_post command)
do $$
declare
  j_agents bigint;
  cmd_agents text;
  j_connector bigint;
  cmd_connector text;
  j_developer bigint;
  cmd_developer text;
begin
  select jobid, command into j_agents, cmd_agents
  from cron.job
  where jobname = 'run-brain-agents'
  limit 1;

  if j_agents is not null and cmd_agents is not null then
    perform cron.unschedule(j_agents);
    perform cron.schedule('run-brain-agents', '0 */6 * * *', cmd_agents);
  end if;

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

-- 2) Restore weekly writer-model cadence (preserve stored command)
do $$
declare
  r record;
  sched text;
begin
  for r in
    select jobid, jobname, command
    from cron.job
    where jobname in ('linguistic-extractor-weekly', 'writer-model-synthesiser-weekly')
  loop
    sched := case r.jobname
      when 'linguistic-extractor-weekly' then '0 2 * * 0'
      when 'writer-model-synthesiser-weekly' then '0 3 * * 0'
      else null
    end;

    if sched is not null and r.command is not null then
      perform cron.unschedule(r.jobid);
      perform cron.schedule(r.jobname, sched, r.command);
    end if;
  end loop;
exception
  when others then null;
end $$;
