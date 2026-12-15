# Threads P0 Audit & Corrective Plan

**Phase:** P0 — schema + `lib/threads` + batch propose + activity brief builder  
**Audit command:** `npx tsx scripts/audit-threads-p0.ts`

## What shipped

| Piece | Path |
|-------|------|
| Migration | `supabase/migrations/069_threads.sql` |
| Types / constants / math / vocab | `lib/threads/*` |
| Classify L1+L2 | `lib/threads/classify.ts` |
| Confirm + fixed λ centroid + δ log | `confirmThreadAssignment` |
| Activity brief (V1 builder) | `lib/threads/activity-brief.ts` |
| Offline batch propose / commit | `lib/threads/batch-propose.ts` |
| Design | `docs/pre-capture-thread-design.md`, `post-capture-thread-design.md`, `threads-home-and-continuity.md` |

**Not in P0:** live capture hook, confirm UI, agent injection, Threads home route, thread synthesis agent.

## Failure modes → optimistic fallbacks

| ID | Failure | Impact | Fallback (shipped / planned) |
|----|---------|--------|------------------------------|
| FM1 | `match_thread_centroids` missing | Always `new_thread` | Classify catches RPC error → empty candidates → `new_thread`; **never throws into capture** |
| FM2 | Confirm DB error | Idea unthreaded | `ok: false`; P1+ agents use **standalone envelope**; retry via override/batch |
| FM3 | δ insert fails | Lose calibration sample | Log only; membership + centroid already saved |
| FM4 | Activity brief query fails | No continuity inject | Empty brief / `""` injection; agents identical to pre-threads |
| FM5 | Batch over-clustering | Bad proposals | Propose ≠ commit; review before `commitBatchThreadProposals` |
| FM6 | Unique `idea_id` membership conflict | Second assign fails | Confirm short-circuits if membership exists |
| FM7 | Migration not applied in env | All thread writes fail | Capture pipeline must treat threads as **optional** (P1 wiring rule) |

## Corrective plan (if audit or runtime fails)

1. **Optimistic path:** Keep capture → embed → tagger → connector unchanged; thread calls wrapped in try/catch.  
2. **If classify flaky:** Feature-flag `THREADS_CLASSIFY_ENABLED=false` → skip to agents (P1).  
3. **If batch pollutes:** Soft-delete proposed threads (`status=archived`) without deleting ideas.  
4. **δ gaps:** Backfill δ as `0` for historical confirms later; does not block V1.  
5. **V2/V3 reminder:** Richer activity brief, drift-proportional λ, Thinker ranking — **after V1 OK** (`docs/threads-home-and-continuity.md`).

## Next phase (P1)

Live classify in capture pipeline (non-blocking on failure) + confirmation UX + `/threads` shell + Collections → Threads rename.
