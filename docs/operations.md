# Operations Runbook

## Required Environment Variables

App/runtime:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_APP_URL`
- `CRON_SECRET`
- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `DOMAIN_EXPERTISE_V1` — optional; default **ON**. Emergency only: set to `0` / `false` / `off` when agents are not performing (not for routine stance/quality fixes). See [domain-expertise-ops.md](./domain-expertise-ops.md).

Development only (not required in production):
- `DEV_TEST_USER_ID` — user ID used by the dev-only `POST /api/dev/run-agents` helper

Supabase Edge Function `run-connector`:
- `APP_URL`
- `CRON_SECRET`

Supabase Edge Function `analyze-expression-style`:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ANTHROPIC_API_KEY`

## Local Development

1. `npm install`
2. configure `.env.local`
3. run `npm run dev`
4. run migrations against your Supabase DB

## Migrations and DB State

Migrations are under `supabase/migrations/`.

Operationally important migrations:
- `002_embeddings.sql` -> vector column, index, similarity RPC
- `006_agent_tracking.sql` -> `last_agent_run`, `agent_version`, edge archival column
- `012_ideas_status_pipeline.sql` -> expanded status check constraint
- `052_daily_cron_production.sql` -> **production** daily pg_cron jobs (connector, synthesiser, linguistic extractor, thinker model)
- `059_composition_lens.sql` -> `user_profiles.domain_frame` / `audience_level`, `agent_output_feedback` table (Analyst composition lens). Seed demo: `UPDATE user_profiles SET domain_frame = 'football_coach' WHERE user_id = '<uuid>';`
- `075_specialist_roles.sql` -> live specialist taxonomy + `ideas.specialist_stance`
- `076_syntheses_specialist_stance.sql` -> `syntheses.specialist_stance` (cluster audit)

Domain expertise failure modes and corrective actions: [domain-expertise-ops.md](./domain-expertise-ops.md). Kill switch is emergency-only when agents are not performing.

Legacy migrations (`005`, `013`, `017`, `018`, `029`, `032`) describe older 6-hour / weekly schedules; `052` supersedes them in production.

## Scheduled Agent Execution

Production uses **four daily pg_cron jobs** (UTC). Developer is **not** scheduled — it runs at capture via the orchestrator.

| Job | Schedule | Target |
|-----|----------|--------|
| `run-brain-connector` | `0 0 * * *` (00:00) | `POST {APP_URL}/api/agents/connector` |
| `run-brain-synthesiser` | `0 1 * * *` (01:00) | `POST {APP_URL}/api/agents/synthesiser` |
| `linguistic-extractor-daily` | `0 2 * * *` (02:00) | Edge `linguistic-extractor` |
| `thinker-model-synthesiser-daily` | `0 3 * * *` (03:00) | Edge `thinker-model-synthesiser` |

**Writer model cadence:** cron fires daily; the Edge function skips users whose `cognitive_map_updated_at` is within the last **2 days** (unless no map exists). On-demand `POST` with `{ "user_id": "..." }` still processes one user.

**Connector sweep:** density-gated flagged users only (`needs_agent_sweep`, debounce, return-visitor, 7-day activity). Maintains graph edges — does not run Developer.

**Synthesiser:** also runs after capture when the orchestrator fires `runSynthesiser` (non-blocking).

Verify in SQL:

```sql
select jobname, schedule, active
from cron.job
where jobname in (
  'run-brain-connector',
  'run-brain-synthesiser',
  'linguistic-extractor-daily',
  'thinker-model-synthesiser-daily'
)
order by jobname;
```

Deprecated job names (removed by `052`): `run-brain-agents`, `run-brain-developer`, `linguistic-extractor-weekly`, `thinker-model-synthesiser-weekly`.

### Dead-man's-switch health pings (optional)

Each of the four daily jobs fires a fire-and-forget `POST` to a healthcheck URL after a successful run, controlled by one env var per job. All four are **no-ops if unset** — zero behavior change — and a failed ping never affects the job or its response.

| Env var | Job | Where it's read |
|---------|-----|-----------------|
| `CRON_HEALTHCHECK_URL_CONNECTOR` | `run-brain-connector` | Next.js runtime (Vercel) |
| `CRON_HEALTHCHECK_URL_SYNTHESISER` | `run-brain-synthesiser` | Next.js runtime (Vercel) |
| `CRON_HEALTHCHECK_URL_LINGUISTIC_EXTRACTOR` | `linguistic-extractor-daily` | Edge Function secrets |
| `CRON_HEALTHCHECK_URL_THINKER_MODEL` | `thinker-model-synthesiser-daily` | Edge Function secrets |

To get alerted when a job silently stops running (pg_cron has broken before — see migrations `005`–`052`): create a free check per job on [healthchecks.io](https://healthchecks.io) (or cronitor.io) with a daily expected period, copy its ping URL into the matching env var, and the service alerts you if the ping stops arriving — no code changes needed.

### Re-enable cron after pause or unschedule

1. **Jobs still exist** (wrong schedule): apply migration `052_daily_cron_production.sql` (`supabase db push` or SQL editor). It preserves stored `net.http_post` commands where possible.
2. **Jobs were fully removed**: run `bash scripts/reenable-cron.sh`, review the generated SQL, then `bash scripts/reenable-cron.sh --apply` or paste into the SQL editor.
3. Confirm extensions **pg_cron** and **pg_net** are enabled (Database → Extensions).

## Scripts

- `npm run backfill`  
  backfills missing embeddings and similarity edges.

- `npm run test:contracts`  
  pure contract assertions for parser/validator functions.

- `npm run audit:agents`  
  DB-level audit for versions, thresholds, handoff shape, and drift checks.

- `npm run audit:perf`  
  static checks that shell bootstrap / cache invalidation / loading shells stay wired.

- `npx tsx scripts/verify-connections-pipeline.ts [userId]`  
  layer-by-layer audit: DB → bootstrap → view model → RLS.

- `npm run test:agent2`  
  connector test harness and edge rescoring path.

- `npm run test:agent3 <idea_id>`  
  developer test harness for a specific idea.

## Dashboard / graph load fallbacks

See **[corrective-plan-loading.md](./corrective-plan-loading.md)** for the full failure-mode matrix.

In short: client bootstrap has a **25s** timeout; a **12s** watchdog clears stuck `idle`/`loading`; missing edges never flip the UI back to skeleton — they repair silently (max 4 attempts). Users see **Try again** instead of an infinite skeleton when load fails with no cached ideas.

## Known Operational Nuances

- `notifications` are marked read when `/api/notifications` is called.
- URL capture fetches arbitrary public URLs with a 10s timeout. URL ideas are tagged immediately; Connector runs on the next **daily** sweep. Developer is capture-time only (orchestrator), not cron.
- Writing sample uploader and capture bar attach share `UPLOADED_DOCUMENT_ACCEPT` (documents, captions, images, audio; max 25MB, 5 files). Everything except `.txt/.md/.vtt/.srt` is extracted server-side via `/api/extract-expression-sample`; audio goes to Whisper there with language auto-detected, and files above 25MB are rejected because V1 has no chunking.
- `captureIdea` can succeed from the user perspective while downstream agent steps fail (insert is preserved; failures logged).

## Security Notes

- `/api/agents/*` endpoints are protected by header secret, not session auth.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` in client code.
- RLS should remain enabled for all user-owned tables.

## Recommended Verification Checklist

After deploy:
- verify auth redirects (`/dashboard` unauthenticated -> `/login`)
- verify onboarding redirect (`/dashboard` without `user_profiles` -> `/onboarding/welcome`)
- capture a new idea and confirm:
  - `ideas` row inserted
  - embedding populated
  - edges created
  - status transitions to connected/developed as expected
- confirm pg_cron jobs exist (`run-brain-connector`, `run-brain-synthesiser`, `linguistic-extractor-daily`, `thinker-model-synthesiser-daily`), schedules are daily UTC, and last runs succeeded
