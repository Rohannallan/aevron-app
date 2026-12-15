# Pre-Capture Thread Design

**Status:** Locked  
**Name:** Pre-Capture Thread Design  
**Scope:** Continuity primitive, classify → confirm → Layer 3 spine, schema, bootstrap (not exploration sessions)  
**Companion:** [`post-capture-thread-design.md`](./post-capture-thread-design.md) (agent envelope, thread synthesis, invariants, post-submit product frame)

These two documents are **one implementation**. This doc locks the thread primitive and pre-agent classify/confirm path. The post-capture companion locks agent interpretation, drift-proportional centroid detail, thread synthesis, and session-open surfacing. Changes require an explicit design update.

---

## What This Solves

Every idea in Aevron arrives as an isolated node. The graph finds connections and contradictions but has no **temporal intentionality**. Idea A describing a sport federation session and Idea B describing how to improve it get flagged as contradictions, because the system sees competing claims, not sequential states of the same evolving thing.

This architecture adds one structural primitive: a **thread** — a declared temporal arc with direction, not a category or folder. Threads don't just accumulate captures. They compound them.

---

## Primitive

A **thread** is continuity of a series of thoughts over time.

| Is | Is not |
|----|--------|
| Ordered membership of captures | Exploration session / project |
| Live centroid of “what this is about now” | Parent/child decomposition structure |
| Single primary home per capture | Dual membership across threads |

**Exploration:** Out of scope. Do not reuse `exploration_projects` or exploration-derived threads.

**Parent/child:** Separate structure, coupled membership. If a parent joins a thread, its direct children join the same thread by default. Children already on another thread are left alone (semantic split — later). Decomposer stays thread-agnostic and may run in parallel.

**Cross-thread:** A link between threads, not dual membership.

**Naming:** Product and schema language is `threads`.

---

## Architecture Overview

Three layers run in sequence on every capture. Each has a single, non-overlapping job. Agents never receive a raw isolated node again.

```
CAPTURE INPUT
    ↓
[LAYER 1] Semantic Fingerprinting
    ↓  candidate thread set (top 3–5)
[LAYER 2] Vocabulary Confirmation
    ↓  confirmed match + score, or ambiguous state
CONFIRMATION WINDOW (pipeline hold ＞ intent picker; decide then agents run)
    ↓
[LAYER 3] Thread Centroid + Vocab Update (fixed λ v1; log δ; drift-proportional later)
    ↓
AGENT PIPELINE (thread-contextualized capture)
    ↓
THREAD SYNTHESIS (post-capture companion — non-blocking)
```

Pipeline placement:

```
INSERT idea (raw)
  → embed                          (required for Layer 1)
  → Layers 1–2                     (classify)
  → confirmation window            (explicit until 85% gate; then default-accept)
  → Layer 3 on confirm             (fixed λ centroid + vocab; persist δ)
  → Tagger → Connector → …         (with thread packet)
  → Thread synthesis               (resolved / open / live question; non-blocking)

Decomposer: parallel, no thread dependency
```

By the time a capture reaches the Connector, Tagger, or contradiction path, it already carries a thread identity. The Connector asks “what moved?” not “do these conflict?” Full agent + synthesis behavior: post-capture companion.

---

## Layer 1 — Semantic Fingerprinting

**Job:** Narrow the full thread list to a candidate set of 3–5 by conceptual intent.

**Mechanism:**

- Use the capture embedding as the semantic fingerprint (v1). Escalate to an LLM intent-fingerprint rewrite only if match accuracy is insufficient.
- Compare against each active thread’s live centroid with cosine similarity.
- Return top 3–5 candidates with scores. Candidates are not routing decisions.

**Does not:** Pick the thread. Eliminates irrelevant threads so Layer 2 is not working against noise.

**Failure mode to guard:** Semantic overlap across unrelated domains (e.g. sport performance vs medical advice both near “health”). Layer 1 is narrowing only.

**Output:** Ranked candidate set with cosine similarity scores.

---

## Layer 2 — Vocabulary Confirmation

**Job:** Discriminate semantically similar candidates using domain-specific vocabulary.

**Mechanism:**

- Compare the current capture against **cached** `domain_terms` on each candidate thread (derived from prior captures in that thread — not labels, not tags).
- Score vocabulary co-occurrence. The winning thread must win on both centroid proximity (Layer 1) and vocabulary (Layer 2).
- Combined score example (tunable): `0.55 * layer1 + 0.45 * layer2`.

**Edge case — high semantics, low vocabulary:** Signal, not failure. Interpret as:

- Seed for a **new thread**, or
- **Cross-thread link** (not routed into either thread; linked between them)

Surface as a distinct classifier state rather than forcing a mismatch into the closest thread.

**Classifier states:**

| State | Meaning |
|-------|---------|
| `matched` | Confirmed thread + combined score |
| `new_thread` | Below minimum combined threshold (~0.6 starting point; calibrate later) |
| `cross_thread_link` | High Layer 1, low Layer 2 |
| `ambiguous` | Close scores, no clear winner; centroid kept available as fallback context |

**Output:** Confirmed match with combined score, or flagged ambiguous / new / cross-link state.

---

## Layer 3 — Thread Centroid Update

**Job:** Maintain a live semantic representation of what each thread is about *now*, not at its first capture.

**Long-term design (locked intent):** Drift-proportional recency — see post-capture companion for the full `δ` / baseline / `f()` formula.

**Ship-now (v1):** **Fixed λ** as a measurement instrument, not a permanent design.

```
Thread Centroid = Σ (weight_i × embedding_i)
weight_i = e^(−λ × age_i)

age_i = captures since membership i
λ     = fixed prior for v1 (start in 0.1–0.15; recommended 0.12)
```

**Required from day one — log δ on every confirm:**

1. After confirming capture into thread T, compute `C_n` from all memberships including the new one  
2. `δ = ||C_n − C_{n-1}||` (Euclidean move of the centroid)  
3. Persist `δ` (and enough history for a rolling baseline) even while λ stays fixed  

Without logged `δ`, the drift-proportional upgrade cannot be calibrated. Logging costs nothing and is mandatory in v1.

**Upgrade path (not ship-now):** After ~30 days of real thread data, set `λ_min`, `λ_max`, and baseline window **K** from empirical drift distributions. Starting heuristic for K when upgrading: **K = 5**. Formula:

```
λ = λ_min + (λ_max − λ_min) × min(δ / δ_baseline, 1)
δ_baseline = rolling mean of δ over last K confirms
```

**Update trigger:** Incremental recompute each time a capture is confirmed — not a full historical recompute on every query (implementation may recompute `C_n` from memberships for correctness while still treating the update as confirm-triggered).

Also on confirm: refresh cached `domain_terms`.

**Output:** Updated centroid + vocab on the thread; `δ` logged for calibration.

---

## Open Tensions

**Job:** Named unfinished business in the arc for agents — distinct from graph `contradiction_reason`.

**Source of truth:** Last completed **thread synthesis** (resolved fronts / open tensions / live question). Specified in the post-capture companion. Agent packet `prior_open_tensions` reads from that synthesis — not from a separate light-derive on Layer 3 alone.

| Contradiction (edges) | Open tension (synthesis → thread) |
|-----------------------|-----------------------------------|
| Two claims cannot both be true now | Unfinished fork + *why* it remains open |
| `knowledge_graph_edges.contradiction_reason` | Synthesis `open_tensions` / persisted thread fields |

---

## Data Model

```
threads
  id uuid
  user_id uuid
  title text
  centroid vector(1536)
  domain_terms text[]          -- cached vocabulary
  open_tensions text[]         -- from last synthesis (see post-capture)
  resolved_fronts text[]       -- from last synthesis
  live_question text           -- from last synthesis; must sharpen each confirm
  synthesis_updated_at timestamptz
  capture_count int
  status text                  -- active | archived
  -- calibration (v1): persist centroid move history even while λ is fixed
  -- e.g. last_centroid, or thread_centroid_moves(thread_id, δ, created_at)
  created_at, updated_at

thread_memberships
  thread_id uuid
  idea_id uuid
  position int
  assignment_source text       -- classifier | override | new_thread | batch
  layer1_score float
  layer2_score float
  combined_score float
  confirmed_at timestamptz
  confirmed_by text            -- explicit | timeout | override | batch
```

Optional: versioned `thread_syntheses` with `is_latest` if history of synthesis outputs is required. Cross-thread links are separate from membership (link/edge, not a second `thread_id` on the idea).

---

## Interaction Design — Confirmation Window

**Goal:** Aevron proposes; the thinker only corrects exceptions.

**Default flow:**

```
Capture submitted
  → Layers 1–2 (near-instant, parallel to other capture work)
  → Pre-populated confirmation window
  → [Thread: Sport Federation Improvement ✓]  [Override]
  → Thinker ignores → behavior depends on ship phase (below)
  → Thinker overrides → override screen
```

**Constraints:**

- Non-blocking for the next capture
- Optimistic display — show best guess immediately; refine if needed
- No modals, no forms, no blank fields
- Ambient — visible, dismissable, completable without breaking flow
- Agent hold: **12 seconds** (longer than intent picker at 8s); decide then agents run — not a long stall

**Ship phases for accept behavior:**

| Phase | Behavior |
|-------|----------|
| **V1** | Explicit accept required. No silent routing. |
| **V2** | Default-accept on timeout — **gated** until classifier accuracy ≥ **85%** on real threads |

Default-accept below threshold silently corrupts threads. Monitor accuracy before enabling V2 as the default.

### Override Screen

- Active threads ranked by combined score (Layer 1 + Layer 2)
- Semantic / vocab keywords from the current capture surfaced inline per thread
- Hard cutoff: max **5** threads above the fold
- Threads with **zero vocabulary overlap** excluded entirely
- Search behind one extra tap for full list
- One-tap selection; second-best preselected (Aevron proposes, thinker redirects)

### New Thread Detection

- Combined score below minimum threshold (~**0.6** starting point) → propose “Start a new thread?”
- Pre-populated title from fingerprint — editable, not required
- Thinker accepts, edits, or dismisses — never a blank name modal

---

## Bootstrap — Offline Batch Propose

Cold start for users with existing ideas is solved by **offline batch propose** before relying on live matching alone.

1. Cluster existing ideas (embeddings + vocabulary heuristics in the spirit of Layers 1–2)
2. Propose thread groupings and titles — do not silently rewrite history as gospel
3. Thinker review and/or soft-assign with undo
4. Write `threads`, memberships, centroids, cached `domain_terms`; initial synthesis fields if batch can seed them
5. Live capture path then matches against real centroids from day one of interactive use

**Brand-new user / empty thread list:** Always `new_thread` until the first threads exist. That is expected, not a failure mode.

**Delivery order:** Offline batch propose first, then live classify + confirm, then agents + thread synthesis (full arc in post-capture companion).

---

## What the Agents Receive

```json
{
  "capture_text": "...",
  "thread_id": "sport_federation_improvement",
  "thread_position": 14,
  "thread_centroid": [],
  "prior_open_tensions": [
    "athlete communication vs. drill load",
    "metric selection unresolved"
  ],
  "thread_direction": "forward_move"
}
```

- **Connector:** “What moved between position 13 and 14?” given open tensions — not “Do these two ideas conflict?”
- **Contradiction path:** Receives `thread_direction` (e.g. `forward_move`) as upstream context. Sequential improvement in-thread is not contradiction unless claims are mutually exclusive at the same time.
- Centroid remains available as fallback context, especially for `ambiguous` / `cross_thread_link`.

False positives dissolve at the source via thread identity + position + direction + tensions — not via exception handling downstream alone.

---

## Delivery Phases (One Implementation With Post-Capture)

| Phase | Ships |
|-------|--------|
| **P0** | Schema + L1/L2/L3 (fixed λ + log δ) + offline batch propose + **activity brief builder** |
| **P1** | Live classify + confirm UX + Threads home shell |
| **P2** | Agent packet + **activity brief injection** (all agents + Explorer) |
| **P3** | Thread synthesis + session-open last completed |
| **P4** | Default-accept behind ≥85% gate |
| **V2 / V3** | Drift-proportional λ, richer activity/Thinker ranking, silence synthesis, forking — **after V1 is OK** |

After each phase: audit trail → failure modes → optimistic corrective plan with fallback.
---

## Decision Log

| Decision | Choice | Load-bearing assumption |
|----------|--------|-------------------------|
| Doc pair | Pre-capture + post-capture = one build | — |
| Confirmation model | Target: default-accept; rail: explicit until ≥85% | Silent mis-thread destroys trust |
| Override | One-tap, non-blocking | No modals, no forms — never a blank field |
| Override list | Combined score, keyword-highlighted, max 3–5 | Zero-overlap threads excluded |
| Classifier | Two-stage: fingerprint → vocabulary | Stage 2 is the domain discriminator |
| Vocabulary | Cached `domain_terms` on thread | Latency for confirmation window |
| Fingerprint | Capture embedding first | Intent rewrite only if accuracy fails |
| Centroid (intent) | Drift-proportional via δ / δ_baseline (see post-capture) | Fixed λ is not the permanent design |
| Centroid (v1 ship) | Fixed λ (~0.12) + **mandatory δ logging** | δ dataset enables calibration; no log → no upgrade |
| K | Deferred; heuristic 5 when upgrading | Calibrate from ~30 days real threads |
| Ambiguous / cross-link | First-class states; centroid as fallback | Do not force-match |
| New thread threshold | Combined ≲ 0.6 → propose new | Calibrate against real usage |
| Open tensions | From last thread synthesis | Distinct from edge `contradiction_reason` |
| Agent context | Thread packet upstream of agents | Retrieval before interpretation |
| Exploration | Out of scope | Do not conflate chat with capture lineage |
| Decomposer | Parallel, thread-agnostic; parent membership inherits children | Structure ≠ temporal arc; membership follows parent |
| Parent/child | Separate from threads | One thread, many structural projects |
| Bootstrap | Offline batch propose, then live | Need centroids before live matching quality |
| Naming | `threads` | — |
| Agent hold | 12s (＞ intent 8s) | Decide before output agents; not a long stall |

---

## Out of Scope (This Document)

Covered in post-capture companion or deferred:

- Thread synthesis behavior, falsifiers, session-open serving  
- Silence synthesis; thread forking  
- Exploration session / project reuse  
- Merging threads with parent/child structure  
- Intent-fingerprint LLM rewrite until Layer 1 accuracy proves insufficient  
- Default-accept before the 85% accuracy gate  
- Dual thread membership for a single capture  
