# Threads P3 Audit & Corrective Plan

**Phase:** P3 — thread synthesis (resolved / open / live question) + serve last completed  
**Audit:** `node --import tsx scripts/audit-threads-p3.ts` / `npm run audit:threads-p3`

## What shipped

| Piece | Path |
|-------|------|
| History table | `supabase/migrations/071_thread_syntheses.sql` |
| Synthesis agent | `lib/threads/synthesis.ts` |
| Trigger on confirm | `lib/threads/proposals.ts` → `scheduleThreadSynthesis` |
| Trigger after agents | `lib/agents/capture-pipeline.ts` → `scheduleThreadSynthesisForIdea` |
| State API | `GET /api/threads/[threadId]` |
| Threads home | live question / tensions / timeline + 8s refresh |

## Behavior

- Within-arc state op — **not** graph Synthesiser  
- Non-blocking; never blocks confirm or next capture  
- Persists to `threads.*` + `thread_syntheses` (`is_latest`)  
- **Falsifier:** if `live_question` unchanged vs prior → `sharpenIfUnchanged` rewrites from latest capture  
- Home / API always serve **last completed** state; poll for updates  

## Failure modes → fallbacks

| ID | Failure | Fallback |
|----|---------|----------|
| FM1 | LLM parse fail | Keep prior state; capture OK |
| FM2 | Static live question | Forced sharpen rewrite |
| FM3 | In-flight at open | Last completed + poll |
| FM4 | History table missing | Mirror to `threads.*` still attempted |
| FM5 | Double schedule | Latest overwrite; OK for V1 |

## Next (P4)

Default-accept behind ≥85% accuracy gate.
