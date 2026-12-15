-- Agent 2 (connector) + Agent 3 (developer) are invoked together by Edge Function
-- `run-connector`, scheduled as pg_cron job `run-brain-agents`.
-- Re-apply a 6-hour cadence so a manually edited job (e.g. */30) cannot keep burning API quota.

do $$
declare
  jid bigint;
  cmd text;
begin
  select jobid, command into jid, cmd
  from cron.job
  where jobname = 'run-brain-agents'
  limit 1;

  if jid is not null and cmd is not null then
    perform cron.unschedule(jid);
    perform cron.schedule('run-brain-agents', '0 */6 * * *', cmd);
  end if;
end $$;

