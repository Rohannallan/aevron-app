# Explorer durable completion

Updated 2026-09-16. This tranche exists locally; no live migrations, scheduler changes, or deployment have been performed. The expanded integrity suite, TypeScript, targeted backend/review-panel lint, and production build pass. The build required network access for existing Google Fonts.

## Runtime contract

`begin_explorer_session_end` locks an owned, non-trashed session, refuses an active streaming response, and writes `ending` and its unique completion job in one transaction. Repeating end does not create a second job. The end route opportunistically dispatches one job; durable recovery depends on the scheduler, not on the HTTP request surviving.

`POST /api/agents/explorer-extraction` accepts the configured `x-cron-secret` through the existing cron authorization helper and returns HTTP 202 while the worker runs. Each dispatch claims at most three jobs. Claims use `SKIP LOCKED`, a fresh lease token, and a ten-minute lease. A lost process can be reclaimed after lease expiry; an old lease cannot checkpoint or commit over a replacement. Five attempts are allowed, with delays of one minute, five minutes, twenty minutes, and one hour after failed attempts. A crash on the final attempt is changed to a visible failure on recovery. An authenticated manual retry resets an eligible failed job to queued with zero attempts.

Extraction failures enter retry handling. If the supplementary continuation-summary model fails, the valid extracted thesis is used as the summary. A successful private checkpoint lets a subsequent attempt reuse model output instead of generating it again. Checkpoint extraction and summary columns are not granted to authenticated clients; the completion GET exposes only status, attempts, and next-attempt time. No request cookies, provider error content, or transcript fragments are stored in job errors. Final output is hidden until the session and job are completed; legacy completed sessions without a job still work.

The core `complete_explorer_extraction` RPC commits exact validated graph resolutions, final extraction, session summary, session count, development thesis, profile session patterns, and both completion states in one transaction. Rejected resolution candidates are excluded from final output. Pair-only strengthened-edge suggestions are cleared; exact audited reinforcement remains separate work. A failed commit rolls back these core effects together. Completion clears the now-redundant private checkpoint.

Explorer Live, artifact extraction, project finalization, and tagging are awaited as best-effort enrichment after the core commit. Their failures do not revert completion and they do not have durable retry guarantees. The immediate request retains the existing short-session email attempt after successful completion, with request authentication only. Cron recovery does not send that optional email, and no cookie is stored for later use. Notification and correction failures cannot change the accepted end response.

## Retention and deletion

The accepted direction is retention until user deletion. The existing session-delete route moves sessions to recoverable trash rather than permanently deleting transcripts and all derived material. The new deletion trigger purges the completion job and its private checkpoint when the session is trashed, fencing further core work. Restoring an unfinished session queues a fresh extraction from the restored conversation. Hard session/account deletion also cascades to the job. This is not a claim that permanent deletion of every transcript, revision, source, or derived artifact has been implemented or audited. That broader scope remains open.

## Migration and scheduler setup

Apply in order, first in staging:

For the completion cutover, pause new end requests and drain existing completion workers before migration 4. Deploy the new application after migration 4, then apply migration 5 and validate recovery before reopening end requests. An old worker running the former non-transactional apply path must not overlap a new durable worker for the same session. Do not leave the recovery schedule active during an application rollback to the old completion code.

1. `20260912090000_explorer_revision_integrity.sql`
2. `20260912091000_import_source_preservation.sql`
3. `20260914090000_explorer_graph_resolution.sql`
4. `20260916090000_explorer_extraction_jobs.sql`
5. `20260916091000_explorer_extraction_schedule.sql`

Four later migrations (`20260917090000` layout sync, `20260917091000` provenance retention, `20260917092000` diagnostics and private evaluations, `20260917093000` graph reinforcement) belong to the following tranche and apply after these. Only the reinforcement RPC touches completion: it records an exact, owned, session-referenced reinforcement during session end and refuses invented edge ids, stale snapshots, and open contradictions. It depends on the resolution marker from migration 3, so apply them in filename order. Their status is tracked in [the researcher-feedback progress record](explorer-researcher-feedback-progress.md).

The jobs migration queues existing non-trashed `ending` sessions without trusting potentially provisional extraction output. Review the backlog before enabling recovery.

The schedule migration creates an every-minute `explorer-extraction-recovery` job only by copying an already configured `run-brain-connector` command and substituting `/api/agents/explorer-extraction` for `/api/agents/connector`. It does not invent a deployment URL or secret. If `cron.job` or a matching non-placeholder connector command is missing, it emits a notice and schedules nothing. Even a copied command requires validation: it may contain an obsolete host or incompatible authentication. No live scheduling has been performed as part of this local implementation.

## Deployment acceptance checks

The expanded `node --import tsx scripts/test-explorer-integrity.ts` suite passes with the actual graph/jobs SQL migrations in PGlite. It exercises rollback after graph/count writes, duplicate commit, stale/reclaimed tokens, checkpoint reuse, retry intervals/cap, final-attempt crash recovery, owner-only retry/status access, inaccessible checkpoint columns, null core ideas, trash/restore, and source deletion. A simulated cron schema checks conditional configuration and idempotent endpoint substitution; it does not prove live cron delivery. These fixtures are synthetic and contain no researcher transcripts.

An isolated headless Chrome smoke check with actual React components and mocked APIs passes: header and inbox retry, refocus after another-device retry, preserved loaded review during status-fetch failure, session-switch isolation, and no mobile horizontal overflow or browser errors. The temporary harness and screenshot are under `/tmp/aevron-completion-ui.TIVcMC/`. This is not an authenticated production end-to-end test.

- Confirm migrations and service/authenticated RPC grants on the full staging schema. Check foreign-user, anonymous, and trashed-session access; checkpoint payloads must remain inaccessible to clients.
- Confirm the deployed endpoint receives the expected `x-cron-secret` and returns HTTP 202. A 202 acknowledges dispatch, not job completion. Invalid/missing secrets must be denied.
- Inspect `cron.job` for an active every-minute `explorer-extraction-recovery` entry and verify actual HTTP responses and job progress. Do not print secrets in diagnostics or commit them to source control.
- Exercise end during streaming, repeated end, simultaneous worker claims, repeated completion, retry ownership, and deletion races with multiple real PostgreSQL clients. Embedded SQL tests do not establish actual PostgreSQL concurrency behavior.
- Kill a worker after claim and after checkpoint. Verify ten-minute lease expiry/reclaim, stale-token rejection, checkpoint reuse, one core commit, and final-attempt failure. Confirm retry delays and manual recovery after the fifth failed attempt.
- Inject model and commit failures; verify no provisional review output and no partial graph/session effects. Confirm optional enrichment failures leave the core completion intact.
- Verify the visible processing, automatic retry, failed, manual retry, and completed states on desktop/mobile. Check refresh/network failures and recovery without exposing backend error text.
- Record current TypeScript, lint, integrity, and build results only after they run against this tranche. Complete staging/backfill/lock-load checks and rollout monitoring before declaring it deployed.

The remaining accepted programme is tracked in [the researcher-feedback progress record](explorer-researcher-feedback-progress.md), including server-synchronized Map layout, private evaluations, retention/deletion work, and explicitly deferred product/workspace changes.
