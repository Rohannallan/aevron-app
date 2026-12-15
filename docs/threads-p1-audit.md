# Threads P1 Audit & Corrective Plan

**Phase:** P1 — live classify + confirm UX + Threads home shell  
**Audit:** `node --import tsx scripts/audit-threads-p1.ts` / `npm run audit:threads-p1`

## What shipped

| Piece | Path |
|-------|------|
| Proposal table | `supabase/migrations/070_thread_routing_proposals.sql` |
| Propose + await + resolve | `lib/threads/proposals.ts` |
| Pipeline hook | `lib/agents/capture-pipeline.ts` (`proposeAndAwaitThreadRouting` after embed) |
| API | `app/api/ideas/[ideaId]/thread/route.ts` |
| Trailing confirm UI | `ThreadConfirmPanel.tsx` + `CaptureBar.tsx` |
| Nav | Sidebar **Threads** → `/threads` |
| Home shell | `app/(main)/threads/` |

**V1 confirm rule:** Explicit Confirm / Override / New thread / Skip. Hold **30s** (longer than intent picker’s 8s); if unresolved → proposal **expired** (or default-accept if P4 gate open), agents continue accordingly.

## Failure modes → fallbacks

| ID | Failure | Fallback |
|----|---------|----------|
| FM1 | Migrations not applied | Classify/await no-op path; page shows error banner; set `THREADS_CLASSIFY_ENABLED=false` |
| FM2 | No confirm in 6s | Expire → standalone agents (safe for V1) |
| FM3 | Confirm before embedding ready | 409 + retry; UI keeps polling |
| FM4 | Threads list query fails | `loadError` + dashboard link |
| FM5 | +6s connector latency | Temporary; tune hold in P2 if needed |

## Corrective plan

1. **Optimistic:** Capture never fails because of threads — all hooks try/catch.  
2. **Kill switch:** `THREADS_CLASSIFY_ENABLED=false` skips propose/await.  
3. **Mis-thread recovery:** Override on next related capture; batch propose for backfill.  
4. **Do not enable default-accept** until ≥85% (P4).

## Next (P2)

Inject `thread_activity_brief` + per-capture thread packet into Connector / Orchestrator / Explorer.
