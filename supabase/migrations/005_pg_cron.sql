-- Run this in the Supabase SQL editor after deploying the Edge Function.
-- pg_cron and pg_net must be enabled in Database → Extensions first.
--
-- Replace the two placeholders before running:
--   <YOUR_PROJECT_REF>  → your Supabase project reference (e.g. abcdefghijklmnopqrst)
--   <YOUR_ANON_KEY>     → the value of NEXT_PUBLIC_SUPABASE_ANON_KEY from .env.local

select cron.schedule(
  'run-brain-agents',
  '0 */6 * * *',
  $$
  select net.http_post(
    url     := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/run-connector',
    headers := '{"Authorization": "Bearer <YOUR_ANON_KEY>", "Content-Type": "application/json"}'::jsonb,
    body    := '{}'::jsonb
  )
  $$
);
