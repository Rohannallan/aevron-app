# Threads P4 Audit & Corrective Plan

**Phase:** P4 — default-accept on timeout, gated at ≥85% first-attempt accuracy  
**Audit:** `node --import tsx scripts/audit-threads-p4.ts` / `npm run audit:threads-p4`

## What shipped

| Piece | Path |
|-------|------|
| Outcome columns | `supabase/migrations/072_thread_routing_accuracy.sql` |
| Accuracy + gate | `lib/threads/accuracy.ts` |
| Timeout default-accept | `maybeDefaultAcceptOnTimeout` in `lib/threads/proposals.ts` |
| API gate payload | `GET /api/ideas/[ideaId]/thread` → `defaultAccept` |
| UI hint | `ThreadConfirmPanel` — auto-accept vs explicit |

## Gate rules

- **Enable** when `accuracy ≥ 0.85` AND `sampleSize ≥ 10` scored outcomes (last 50).  
- **Scored:** accept / override / new_thread / timeout_accept with `first_attempt_correct` set.  
- **Unscored:** dismiss, expired (excluded from denominator).  
- **On timeout + gate open:** auto-confirm matched/new_thread proposals (`confirmed_by=timeout`).  
- **Never auto-route** `cross_thread_link` (expire instead).  
- **On timeout + gate closed:** expire (V1 rail) — agents continue unthreaded.  
- **Force:** `THREADS_FORCE_DEFAULT_ACCEPT=true|false`

## Failure modes → fallbacks

| ID | Failure | Fallback |
|----|---------|----------|
| FM1 | Tiny sample luck | Min 10 scored outcomes |
| FM2 | Accuracy drops | Gate rechecked each timeout |
| FM3 | Auto-confirm fails | Expire; unthreaded agents |
| FM4 | Cross-link force | Explicitly skipped |
| FM5 | Ops need override | Env force flag |

## Status

P0–P4 continuity spine complete. V2/V3 follow-ups (drift-proportional λ, richer activity ranking, silence synthesis, forking) remain deferred per design.
