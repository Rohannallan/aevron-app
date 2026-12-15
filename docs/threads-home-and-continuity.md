# Threads Home & Agent Continuity (UI + Injection)

**Status:** Locked for V1  
**Depends on:** [`pre-capture-thread-design.md`](./pre-capture-thread-design.md), [`post-capture-thread-design.md`](./post-capture-thread-design.md)

## Product surfaces

1. **Trailing confirm** under CaptureBar (dashboard) — route this capture  
2. **Threads home** — sidebar Collections → **Threads** → `/threads` — browse arcs; inquiry-first detail when `THREADS_RESEARCH_MODEL_V1=1` (working question, entailed C, subproblems, evidence roles)  
3. **Shared activity brief** — same continuity state agents + Explorer read (not UI-only)

## V1 activity brief

Injected into all brain agents and Explorer (P2). Built in P0 lib.

- `active` / `quiet` / `archived_count` / `hottest_thread_id`  
- Entry: title, **working_question** (research model) or legacy `live_question`, open subproblems / legacy open_tensions (short), capture_count, last_activity_at, activity_score  
- Explorer: primary capture-arc continuity; exploration projects remain session-work only  
- Thinker Model / Linguistic: read-only calibration (ranking/phrasing); deepen in **V2/V3**

## Research model (flag on)

When `THREADS_RESEARCH_MODEL_V1=1`:

- Thread detail: header chips + 2×2 inquiry grid + evidence accordion (no live-claim sidebar)  
- List cards: working question + research chips (pending C, subproblems, conjectures)  
- `/threads/manage`: PM table unchanged; working question shown under title  
- Backfill: `scripts/backfill-thread-working-questions.ts` (capture-first; low-overlap live claims flagged for review)

## V2 / V3 (do not block V1)

Return after V1 is solid:

- Richer activity scoring (δ boost, frontier boost from cognitive map)  
- Drift-proportional λ from logged δ  
- Deeper Threads home ranking via Thinker/Linguistic  
- Silence synthesis; thread forking  

## Phase audit

After each implementation phase: audit trail, failure modes, optimistic corrective plan with fallback so capture/agents never brick on thread errors.
