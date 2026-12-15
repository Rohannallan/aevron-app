# Post-Capture Thread Design

**Status:** Locked  
**Name:** Post-Capture Thread Design  
**Scope:** What happens after a thinker completes a capture — classification, thread routing, confirmation, agent processing, and thread synthesis  
**Companion:** [`pre-capture-thread-design.md`](./pre-capture-thread-design.md) (primitive, layers, schema, bootstrap)

These two documents are **one implementation**. Pre-capture locks the continuity primitive and classify → confirm → Layer 3 spine. This document locks everything that follows capture submit through agent interpretation and within-thread synthesis. Changes require an explicit design update.

---

## What This Document Is

The formal design record for the post-capture pipeline. Every decision was derived from the session that identified the continuity gap as a **product problem**, not a usage error. The design closes one failure: a system that accumulates silently while the thinker experiences every session as a fresh start.

---

## The Problem This Design Solves

Aevron's graph accumulates. It does not compound. Every capture arrives as an isolated node. The Connector finds semantic proximity, identifies tension between sequentially related ideas, and flags contradiction — correctly by its own logic, incorrectly by the thinker's intent. A sport federation coach entering "what happened in session 1" and then "what to improve in session 2" sees a contradiction flag. Those two captures are not in tension. They are in sequence. The classifier had no way to know that. This design gives it one.

The second failure this closes: the **continuity-of-self** gap. Aevron's positioning — cognitive twin, not note-taking app — requires the system to **develop** thinking, not store it. A twin that holds history without surfacing it at the right moment is a vault. The post-capture pipeline converts vault behavior into twin behavior.

---

## Core Principle

**Retrieval must happen upstream of agents, not downstream.**

In the current architecture, retrieval happens after capture — it shapes how ideas get connected. In the thread architecture, retrieval happens **before** the agents run — it shapes how the new capture gets **interpreted**. That inversion is the load-bearing design decision everything else follows from.

Timing language:

- **Post-capture** = after the thinker submits (product moment)
- **Pre-agent** = classify + confirm complete before Tagger / Connector / output agents run (engineering placement)

---

## The Post-Capture Pipeline

### Stage 1 — Semantic Fingerprinting

Immediately after capture is submitted, the classifier extracts the semantic fingerprint of the new idea — conceptual intent underneath surface vocabulary, not keyword extraction.

The fingerprint runs against all active thread centroids. Each thread maintains a live semantic center of gravity derived from its prior captures. The classifier returns the top **three to four** candidate threads ranked by cosine similarity.

This stage narrows the field. It does not make the routing decision.

*Implementation detail (from pre-capture companion): start with the capture embedding as fingerprint; escalate to an intent rewrite only if accuracy is insufficient.*

### Stage 2 — Vocabulary Confirmation

Against Stage 1 candidates, the classifier runs domain vocabulary comparison: domain-specific terms from the new capture vs vocabulary patterns of prior captures inside each candidate (cached `domain_terms` on the thread).

This stage is the **domain discriminator**. Sports session improvement and medical advice can both cluster around health / performance / recovery at the fingerprint level. Their vocabularies do not cross. Vocabulary confirmation prevents a high semantic score from routing into the wrong thread.

**Output after Stage 2:** one proposed thread, ranked by **combined** score across both stages. A candidate that wins on semantic similarity but loses on vocabulary is **not** routed — it is flagged as a potential **connection between threads**, not a routing destination.

**New thread floor:** if the combined score falls below **~0.6** against all active threads, the default proposes a new thread (calibrate later). Do not use raw centroid cosine alone for this floor — vocabulary must participate so high-semantic / low-vocab cases become cross-link or new thread.

### Stage 3 — Thread Centroid Update

When a capture is confirmed into a thread, the thread's semantic centroid updates. Design intent and ship-now are deliberately split.

#### Long-term design (locked intent) — drift-proportional λ

On each confirmed capture into thread T:

1. Compute centroid `C_n` from all captures including the new one  
2. Compute `δ = ||C_n − C_{n-1}||` — Euclidean distance the centroid moved  
3. Maintain a rolling mean of `δ` over the last **K** captures as the thread's baseline drift rate (`δ_baseline`)  
4. `λ` for subsequent weighting = `f(δ / δ_baseline)` — scales recency weight by how much the centroid is moving relative to the thread's own history  

Behavior:

- **δ near baseline** → thread stable → **low λ** → new capture gets modest weight; centroid barely moves  
- **δ significantly above baseline** → active drift → **high λ** → recent captures carry more weight; centroid tracks live thinking, not the historical anchor  

**Ship `f()` as clipped linear** (no exotic math):

```
λ = λ_min + (λ_max − λ_min) × min(δ / δ_baseline, 1)
```

`λ_min` / `λ_max` are priors; the drift ratio fills the middle. This prevents both static averaging (dilutes recent thinking) and naive full-recency weighting (one anomalous capture destabilizes the centroid).

**K (open until calibrated):** Rolling window for `δ_baseline`. Too small (K=3) → volatile baseline; too large (K=15) → slow to detect real pivots. **Starting heuristic: K = 5** for daily-use threads. Real usage (especially dense evolving threads) will beat any prior within weeks.

#### Ship-now (v1) — fixed λ + mandatory δ logging

**Fixed λ is the correct v1 move**, treated as a **measurement instrument**, not a permanent design.

- Use fixed λ (e.g. **0.12**, band 0.1–0.15) for weighting while shipping  
- On **every** confirm: still compute and **store δ** (and prior centroid / history needed for baseline later)  
- After ~**30 days** of real thread data: read empirical drift distributions across thread types; set `λ_min`, `λ_max`, and K from signal rather than intuition  

**Shipping fixed λ without logging δ means you can never calibrate the upgrade.** Logging δ from day one costs nothing and is required.

Also on confirm: refresh cached `domain_terms`. Open tensions remain owned by **thread synthesis**; the agent packet reads the last completed synthesis.

---

## The Confirmation Interaction

The confirmation window is not a modal and not a blocking step. It is a **trailing proposal** the thinker can ratify, redirect, or ignore without breaking capture flow.

Immediately post-capture, a non-blocking window appears, **pre-populated** with Aevron's proposed thread (optimistic display — best guess immediately; background refine if needed). The window runs **30 seconds** — longer than the intent picker (8s) so override is not rushed.

**Target interaction model:** if no action is taken, inference is accepted and agents run with thread context. The thinker is not confirming continuation — they are only correcting mis-threading. Burden on the exception, not the rule.

**Safety rail (same invariant as companion):** default-accept is enabled only when classifier first-attempt routing accuracy **≥ 85%**. Below that threshold, require explicit accept. Silent mis-threading destroys trust faster than no thread architecture.

### Override

- Ranked list of active threads, gated by vocabulary confirmation — **zero domain overlap → excluded**
- Default view: **3–5** threads max; search behind one additional tap
- Each row shows keyword evidence from the current capture that drove ranking
- One-tap selection; second-best preselected — not a free-text field

### New thread option

Below the combined-score floor (~0.6), pre-populated default proposes a **new thread** (title from fingerprint, editable). Thinker can still pick an existing thread from the ranked list. A capture that does not belong anywhere yet is the beginning of something new, not a mis-classification.

---

## Agent Pipeline — What Changes

**Standalone envelope:** capture text alone. Connector asks whether the new idea conflicts with semantically proximate ideas.

**Thread-contextualized envelope:**

```json
{
  "capture_text": "...",
  "thread_id": "...",
  "thread_position": 14,
  "prior_open_tensions": ["...from last synthesis..."],
  "thread_direction": "forward_move"
}
```

Centroid may be available as fallback context (especially ambiguous / cross-link). Tagging, connection-finding, and development still run; artifact structure does not fundamentally change — **quality** changes because agents are not blind to sequence.

**Connector's job changes:** not “do these conflict?” but “what moved between the prior state and this one, and what remains unresolved?” The contradiction detector was not malfunctioning — it was answering the wrong question. The thread direction flag (plus open tensions from synthesis) gives it the right question.

---

## Thread Synthesis

Synthesis is a **state operation**, not a capture operation. It runs **after** capture confirmation, after centroid update, after agents have processed the thread-contextualized capture. It does **not** run inside the capture pipeline. It does **not** block the confirmation window or the next capture.

**Trigger:** confirmed thread capture (the confirmation event) — not a schedule, not the passage of time.

### What synthesis produces (not a summary)

| Field | Meaning |
|-------|---------|
| **Resolved fronts** | What has closed since the thread opened — tensions prior captures created that later captures answered |
| **Open tensions** | What remains unresolved **and specifically why** — named friction, not a topic label (e.g. "athlete communication vs. drill load unresolved because no decision on session structure sequencing has been confirmed") |
| **Live question** | The single most specific thing this thread is currently pointing toward — a concrete decision or tension the next capture should address |

The live question is where synthesis becomes a **cognitive** artifact rather than retrieval. It must **move** with each confirmed capture. If it is identical after capture eight and capture fourteen, synthesis is restating, not working.

**Falsifier:** does the third field sharpen with each new entry?

### Serving

- Synthesis output is served at **session-open** as the thread's current state: what closed, what is open, what it asks next — not a cold graph dump or a list of prior entries.
- **Do not block session-open** on synthesis completion. If the latest run is still in flight, open on the **most recently completed** synthesis; the new one arrives as an update. The thinker always sees a thread state, never a loading screen.

### Not the existing Synthesizer

Thread synthesis is **not** a mode of the graph Synthesizer agent. The existing Synthesizer finds hidden theses across a cluster (cross-graph). Thread synthesis tracks directional state of a **single arc** (within-thread). Different jobs, different output. Collapsing them produces graph synthesis when the thinker needs a thread status update.

### Schema implication

Persist synthesis output on the thread (or a versioned `thread_syntheses` table with `is_latest`), including at least:

- `resolved_fronts`
- `open_tensions`
- `live_question`
- `synthesized_at` / version

Agent packet `prior_open_tensions` = open tensions from the **last completed** synthesis for that thread.

---

## The Invariants

If any one fails, the system reverts to vault behavior.

1. **Classifier accuracy ≥ 85%** on first-attempt routing before default-accept is enabled. Below that, silent mis-threading corrupts threads and destroys trust faster than no threads.
2. **Confirmation feels like autocomplete**, not a decision gate. If it feels like interruption, it will be ignored — and ignored windows that default-accept mis-thread at scale.
3. **Live question must change** with each confirmed capture. A static live question is a summary with extra steps.
4. **Optimistic pre-population is near-instantaneous.** A blank state before the thread name appears breaks the model.
5. **Override list stays tight:** 3–5 threads, vocab-gated, search behind one tap. A longer list is a selection problem, not disambiguation.

---

## What This Design Does Not Yet Resolve

**Synthesis during silence.** If the thinker enters nothing for a week and returns, thread state is current as of the last confirmed synthesis. The system does not proactively advance the thread during inactivity. Whether a scheduled independent synthesis agent should maintain state during silence is an open architectural decision — roadmap, next unresolved fork.

**Thread forking.** When a capture falls below threshold for all threads, the design proposes a new thread. When a capture sits just above threshold while also being semantically distinct from the thread's recent direction, the classifier may route it in. Over many captures this can silently bifurcate a thread. A forking mechanism (surface the split, propose separating into two) is **not yet specified**.

---

## Implementation Arc (One Build)

Together with the pre-capture companion:

| Phase | Scope |
|-------|--------|
| **P0** | Schema (threads, memberships, centroid, domain_terms, synthesis fields, **δ history**) + L1/L2/L3 (**fixed λ** + **log δ**) + offline batch propose + **thread activity brief builder** (lib) |
| **P1** | Live classify + confirmation UX (explicit accept until 85% gate) + Threads home shell (`/threads`, Collections rename) |
| **P2** | Thread packet into Connector / Orchestrator + **inject `thread_activity_brief` into all agents + Explorer** + prompt rules |
| **P3** | Thread synthesis (resolved / open / live question) + session-open serve last completed |
| **P4** | Default-accept behind ≥85% accuracy gate |
| **V2 / V3 (deferred)** | Richer activity scoring, drift-proportional λ from logged δ, silence synthesis, thread forking, deeper Thinker/Linguistic ranking on Threads home — **return after V1 is solid** |

### Thread activity brief (V1 — required)

All agents and Explorer must know which threads are **active**, which are **quiet**, and which has the **most activity**. This is the continuity layer of the twin — not a Threads-home-only concern.

V1 shape (built in P0, injected in P2):

```ts
{
  active: ThreadActivityEntry[]   // recent membership/synthesis; not archived
  quiet: ThreadActivityEntry[]    // exists, outside activity window
  archived_count: number
  hottest_thread_id: string | null
}

// ThreadActivityEntry: thread_id, title, live_question, open_tensions (short),
// capture_count, last_activity_at, activity_score
```

`activity_score` (V1): recency of last membership/synthesis + weighted captures in a ~14-day window. Optional δ boost later (V2).

Explorer uses the brief as **primary capture-arc continuity** (exploration projects stay session-work only). Agents stay **read-only** on the thread store except confirm, synthesis, and archive writers.

**Audit rule:** After each phase, run an audit trail for failure modes. For each failure, propose an optimistic corrective plan with a fallback so the system never bricks capture or agents.

---

## Decision Log

| Decision | Choice | Load-bearing assumption |
|----------|--------|-------------------------|
| Retrieval timing | Upstream of agents | Interpretation before connection |
| Centroid (intent) | Drift-proportional λ via δ / δ_baseline, clipped linear f(), K≈5 | Fixed λ undershoots evolved threads or overreacts to anomalies |
| Centroid (v1 ship) | Fixed λ + **mandatory δ logging** | Without δ history, upgrade cannot be calibrated |
| K | Open; start heuristic 5 when enabling drift-proportional | Too small = noisy baseline; too large = slow pivots |
| New-thread floor | Combined score ≲ 0.6 | Vocab must participate; calibrate later |
| Confirmation target UX | Default-accept (autocomplete) | Only safe at ≥85% accuracy |
| Confirmation safety rail | Explicit accept until gate | Mis-thread worse than friction early |
| Open tensions source | Last **thread synthesis** | Distinct from edge contradiction_reason |
| Synthesis | Within-thread state op; confirm-triggered; non-blocking | Not graph Synthesizer; not a summary |
| Live question | Must sharpen each confirm | Falsifier for synthesis quality |
| Session-open | Last completed synthesis; never block | Twin surface, not loading vault |
| Activity brief | **V1** — active / quiet / hottest for all agents + Explorer | Continuity must be shared, not UI-only |
| Activity brief depth | Further ranking / Thinker fuse / δ boost → **V2/V3** | Ship thin brief first; deepen after V1 OK |
| Silence / forking | Out of scope for V1 | Roadmap |
| Doc pair | Pre-capture + this = one implementation | — |
| Phase audit | Audit + corrective fallback after each phase | Never brick capture on thread failures |
