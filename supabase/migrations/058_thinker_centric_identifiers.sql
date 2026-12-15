-- Thinker-centric identifier cleanup.
-- Renames writer-branded columns and migrates the thinker-model cron job.
-- Deploy edge function thinker-model-synthesiser before relying on the new cron URL in production.

-- 1) user_profiles.writing_samples → expression_samples
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'user_profiles'
      and column_name = 'writing_samples'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'user_profiles'
      and column_name = 'expression_samples'
  ) then
    alter table public.user_profiles
      rename column writing_samples to expression_samples;
  end if;
end $$;

comment on column public.user_profiles.expression_samples is
  'Optional expression/voice samples used to seed style_fingerprint. Writing is one subset of thinking.';

-- 2) syntheses.writing_angle → development_angle
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'syntheses'
      and column_name = 'writing_angle'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'syntheses'
      and column_name = 'development_angle'
  ) then
    alter table public.syntheses
      rename column writing_angle to development_angle;
  end if;
end $$;

comment on column public.syntheses.development_angle is
  'How to advance the hidden thesis — form follows the thinker (decision, paper, strategy, piece, etc.).';

-- 3) Cognitive map column comments
comment on column public.user_profiles.cognitive_map is
  'Thinker cognitive profile synthesised by thinker-model-synthesiser (Pass 1).';

comment on column public.user_profiles.thought_evolution is
  'Thinker thought-evolution synthesised by thinker-model-synthesiser (Pass 2).';

-- 4) Migrate writer-model cron → thinker-model cron (preserve working command when possible)
do $$
declare
  r record;
  existing_cmd text;
  new_cmd text;
begin
  -- Capture current daily command before unscheduling
  select command into existing_cmd
  from cron.job
  where jobname = 'writer-model-synthesiser-daily'
  limit 1;

  if existing_cmd is null then
    select command into existing_cmd
    from cron.job
    where jobname = 'thinker-model-synthesiser-daily'
    limit 1;
  end if;

  -- Unschedule old and new names so we can recreate cleanly
  for r in
    select jobid from cron.job
    where jobname in (
      'writer-model-synthesiser-weekly',
      'writer-model-synthesiser-daily',
      'thinker-model-synthesiser-daily'
    )
  loop
    perform cron.unschedule(r.jobid);
  end loop;

  if existing_cmd is not null then
    new_cmd := replace(existing_cmd, 'writer-model-synthesiser', 'thinker-model-synthesiser');
    perform cron.schedule('thinker-model-synthesiser-daily', '0 3 * * *', new_cmd);
  else
    -- Placeholder — run scripts/reenable-cron.sh after deploying the edge function
    perform cron.schedule(
      'thinker-model-synthesiser-daily',
      '0 3 * * *',
      $cmd$
      select net.http_post(
        url     := 'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/thinker-model-synthesiser',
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
