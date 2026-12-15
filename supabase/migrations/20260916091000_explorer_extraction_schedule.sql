-- Reuse the deployed pg_cron/pg_net integration and its configured secret.
-- No production URL or secret is introduced into source control.
DO $$
DECLARE command_text text;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'Explorer completion recovery requires pg_cron and a configured worker schedule; see docs/explorer-completion-jobs.md';
    RETURN;
  END IF;
  SELECT command INTO command_text FROM cron.job
    WHERE jobname = 'run-brain-connector' AND command LIKE '%/api/agents/connector%'
      AND command NOT LIKE '%<YOUR_%' LIMIT 1;
  IF command_text IS NULL THEN
    RAISE NOTICE 'Configure Explorer completion recovery before enabling durable completion; see docs/explorer-completion-jobs.md';
    RETURN;
  END IF;
  PERFORM cron.schedule('explorer-extraction-recovery','* * * * *',
    replace(command_text,'/api/agents/connector','/api/agents/explorer-extraction'));
END;
$$;
