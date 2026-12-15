-- Restore run-brain-agents schedule to every 6 hours (reverts any prior */30 change).
-- Keeps the existing net.http_post command from cron.job.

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
