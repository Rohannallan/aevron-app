# Threads P2 Audit & Corrective Plan

**Phase:** P2 — thread packet + activity brief into Connector / agents / Explorer  
**Audit:** `node --import tsx scripts/audit-threads-p2.ts` / `npm run audit:threads-p2`

## What shipped

| Piece | Path |
|-------|------|
| Agent continuity helpers | `lib/threads/agent-context.ts` |
| `ThinkerContext.threadContinuityInjection` | `lib/agents/cognitive-map-context.ts` |
| Connector pair notes + sequential ≠ contradiction | `app/agents/connector.ts` |
| `ConnectorCaptureMeta` thread fields | `lib/agents/contracts.ts` |
| Explorer static + serialize | `explorer-types.ts`, `explorer-context.ts` |
| Brain agents | developer, advisor, analyst, explainer, executor, validator, signal, meridian, synthesiser |

## Behavior

- **Activity brief** (active / quiet / hottest) injected via `fetchThinkerContext` for all consumers that fold `threadContinuityInjection` into prompts.
- **Connector** additionally loads per-idea packets + same-thread pair note; asks “what moved?” for in-thread pairs.
- **Explorer** freezes brief at session open (not exploration projects).
- Kill switch: `THREADS_CLASSIFY_ENABLED=false` → no continuity injection.

## Failure modes → fallbacks

| ID | Failure | Fallback |
|----|---------|----------|
| FM1 | Brief/DB load fails | `null` injection; agents = pre-P2 |
| FM2 | Capture unthreaded | No packet; brief may still help |
| FM3 | Edge `run-connector` not yet mirrored | App path covers capture; Edge follow-up |
| FM4 | Legacy Explorer static_context | Optional field; serialize skips |
| FM5 | Kill switch | Explicit no-op |

## Corrective plan

1. Never throw from thread context load into agent runs.  
2. If Connector FPs remain: tighten `THREAD_CONNECTOR_INSTRUCTIONS` / require shared `thread_id` before suppressing contradiction.  
3. Mirror injection into `supabase/functions/run-connector` in a follow-up if cron sweeps lack continuity.  
4. P3 adds synthesis → fills `live_question` / `open_tensions` that packets already read.

## Next (P3)

Thread synthesis agent (resolved / open / live question) + session-open serve last completed.
