# Corrective Plan: Dashboard Skeleton & Empty Graph

Fallback behaviors shipped so users never stay stuck on a loading skeleton, and missing graph edges repair in the background.

## Failure modes → automatic fallbacks

| Failure | User-facing symptom (before) | Fallback (now) |
|---------|------------------------------|----------------|
| Edge retry set `loadState=idle` | Skeleton overlay forever | Bootstrap always ends `ready`; silent delayed edge retries (max 4) |
| Hung `bootstrapApp` (no timeout) | Skeleton / “Loading…” forever | Client bootstrap times out at **25s** → show data if any, else error + Try again |
| Stuck `idle`/`loading` | MotionRoot skeleton | **LoadStateWatchdog** clears after **12s** → `ready` if ideas exist, else error |
| Auth/session race (RLS empty) | Empty then hang | `waitForAuthenticatedUser` (10s) + timeout/watchdog; Prefer keep prior rows |
| Ideas hydrated, edges missing | Skeleton during repair | UI stays usable via `isStoreUsableForUser`; MotionRoot skips skeleton when ideas exist |
| Hard bootstrap failure | Stuck loading | Error screen with **Try again** (re-bootstrap) and **Reload page** |

## Code map

| Piece | Path |
|-------|------|
| Bootstrap timeout / constants | `lib/stores/bootstrap-guards.ts` |
| Usability gate (don’t block on skeleton) | `lib/stores/load-usability.ts` |
| Store bootstrap + silent edge retry | `lib/stores/app-store.ts` |
| Watchdog | `components/LoadStateWatchdog.tsx` |
| Skeleton only when empty | `components/MotionRoot.tsx` |
| Dashboard / graph consumers | `DashboardClient.tsx`, `GraphPageClient.tsx` |

## Empty graph (data plane — not skeleton)

If the UI loads but connections are 0, the store fallbacks above will not invent edges. Use:

```bash
npx tsx scripts/verify-connections-pipeline.ts <USER_ID>
npx tsx scripts/diagnose-connections.ts   # needs BOOTSTRAP_BENCH_USER_ID
npm run audit:agents
npm run backfill   # missing embeddings → tagger edges
```

Then trigger connector cron (`POST /api/agents/connector` with `x-cron-secret`) if edges exist but are unscored.

## Support script (if a user still reports a hang)

1. Confirm hard refresh / re-login.
2. Ask for console lines filtered to `[app-store]`, `[load-watchdog]`.
3. Run `verify-connections-pipeline.ts` for their user id.
4. If DB has edges and anon RLS is empty → session issue.
5. If DB has 0 edges → embeddings/tagger/connector (not bootstrap).

## Verification

```bash
npm run audit:perf
npm run audit:agents
```

Manual: throttle network to Slow 3G, reload `/dashboard` with an account that has ideas — skeleton must clear within the watchdog window and ideas must remain visible while edges repair.
