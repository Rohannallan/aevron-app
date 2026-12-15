# Threads — Research & Academics Model (Option C)

**Status:** Draft — decisions locked (v0.2)  
**Version:** 0.2  
**Date:** September 2026  
**Supersedes (UX only):** Live claim / open tensions as primary thread hero in [`post-capture-thread-design.md`](./post-capture-thread-design.md) § Thread Synthesis serving layer  
**Preserves:** Thread routing (classify → confirm), memberships, centroid, agent packet injection, developments

---

## 1. North star

Aevron’s first product direction for **research and academics** treats a thread as a **research line** — not a project status doc and not an AI reframing of what the user already said.

> **Working question (yours) + evidence (captures) + entailed C (proposed, killable) → artifact (optional)**

The map stays layout. Threads are where **continuity of inquiry** lives. New ideas appear only in the **entailed C lane**, under the same epistemic rules as the claims system — never auto-attributed to the user.

---

## 2. Who this is for

“Research and academics” is intentionally broad. The **UI primitives are domain-agnostic**; only examples and agent register change.

| Persona | Typical working question | Evidence | What “C” means |
|---------|-------------------------|----------|----------------|
| **Market / equity research analyst** | Investment or market thesis under test | Comps, transcripts, filings, channel checks | Variant perception, causal claim, falsifier |
| **Research analyst (ops / strategy)** | Decision or policy question | Interviews, internal data, benchmarks | Actionable implication with premises |
| **Science researcher** | Hypothesis or mechanism question | Lab notes, results, literature | Testable prediction or mechanism link |
| **Biology / life sciences** | Phenotype, pathway, or assay question | Experiments, controls, papers | Conditional claim with experimental hook |
| **Medical / clinical research** | Efficacy, safety, or adoption question | Trials, guidelines, real-world data | Claim with population / endpoint specificity |
| **Tech research** | Architecture, adoption, or capability question | Specs, benchmarks, product notes | Tradeoff or timeline claim |
| **Academic — student** | Concept or exam gap | Lectures, problem sets, readings | Examinable implication (“if A then B in this model”) |
| **Academic — teacher / designer** | Learning objective or misconception | Syllabus, assessments, student errors | Misconception to address or scaffold step |

**Go-to-market:** Teachers and academic workflows are the **first wedge** — students studying end-to-end, teachers designing inquiry arcs — but the same thread model must not break for a biotech analyst or market researcher on day one.

---

## 3. Core primitives (domain-agnostic)

These names are **product language**, not database column names (mapping in §8).

| Primitive | Definition | User owns? | System may infer? |
|-----------|------------|------------|------------------|
| **Working question** | What this line of inquiry is trying to answer | Yes | Default from latest question-like capture; never reframed without edit |
| **Evidence** | Ordered captures on the thread | Yes | Routing only |
| **Capture role** | How this capture functions in the arc | Label only | `support` · `test` · `literature` · `fragment` · `restates` |
| **Entailed C** | Thought that follows from 2+ captures; user did not write it | No — proposed | Generated; must pass glib filter |
| **Working conjecture** | A **kept** entailed C on the thread (0–n active) | User accepted | Only via explicit Keep |
| **Open subproblem** | Named gap with reason, linked to capture IDs | Provisional | Yes; short; no thesis voice |
| **Closed item** | Something the arc settled | — | Only with capture or kept-C provenance |
| **Falsifier** | What would kill working conjecture or C | Optional | On C card or Validator path |
| **Artifact** | Development output from kept C | User-triggered | Developer / explorer_live |

**Deprecated as hero (retained internally or removed):**

- `live_question` as auto-generated “live claim”
- `open_tensions` as glib diagnostic prose
- `resolved_fronts` without provenance
- `novelty` chip as primary signal (may remain as metadata)

### 3.1 Locked decisions (v0.2)

| # | Decision | Resolution |
|---|----------|------------|
| 1 | Multiple working conjectures | **Yes.** A thread may hold **0–n kept Cs** simultaneously. Pending queue is separate. User may pin one as primary for list cards / Explorer (optional). |
| 2 | Thread title vs working question | **Both.** `title` = short navigational label (e.g. “Aevron × Bizwit”). `working_question` = full inquiry in user words. Title does not auto-reframe. |
| 3 | Literature role | **Yes.** `literature` is a first-class capture role with distinct styling and optional citation fields (v1: role pill + source hint; v2: structured citation). |

### 3.2 Literature captures

When a capture is external source material (paper, report, lecture, filing, guideline):

| Field | v1 | v2 |
|-------|----|----|
| Role pill | `literature` | same |
| Source hint | URL or free-text “NEJM 2024” on capture | structured `citation` object |
| In entailed C | May be premise but **cannot alone** entail C — needs user fragment too | same |
| Connector | `elaborates` / `supports` toward user captures; insight null unless typed | same |

Literature rows in evidence timeline use a distinct left border or icon — not a different column layout.

### 3.3 Execution layer (PM attributes — preserved)

Threads already serve **research continuity** and **delivery tracking**. The redesign **does not remove** PM surfaces; it **reorders** them so research state is primary and execution is secondary.

**Execution / PM (keep from current UI):**

| Control | Purpose | Placement (new layout) |
|---------|---------|------------------------|
| **Merge** | Combine arcs | Header actions (unchanged) |
| **Mark delivered** | Close arc with completion note | Header actions |
| **Archive** | Deliberate archive with note | Header actions |
| **Edit** | Rename thread title | Header actions |
| **Priority** | high / normal / low | Right column — **Execution** block (top) |
| **Declare as project** | Promote to project track | Right column — Execution block |
| **Target date** | Optional deadline at declare | With project block |
| **Action items** | User-authored todos | Right column — Execution block (when declared) |
| **Update status** | Jump to priority / action items | Main column action row |
| **Continue this thread** | Explorer grounded in working question | Main column primary CTA |
| **Add action item** | Quick add todo | Main column secondary CTA |
| **At-risk badge** | Stale / quiet thread signal | Header chip |

**Removed from hero position only:** Live claim, open tensions prose, NOVEL as headline.

**Information architecture (right column, top → bottom):**

1. **Execution** — priority, project, target date, action items  
2. **Inquiry** — working question, working conjectures (kept), proposed C queue  
3. **Gaps** — open subproblems, closed items  
4. **Evidence links** — typed edge counts within arc  

PM attributes never overwrite working question or conjectures.

---

## 4. Epistemic rules (non-negotiable)

1. **No attributed conjecture without consent.** Until Keep, C is “might follow from your captures.”
2. **Working question ≠ entailed C.** Always separate visually and in API.
3. **Silence is valid.** Thin thread = question + one capture; no C; no subproblems. No filler.
4. **Same glib bar as claims** (`lib/claims/language.ts`) on any user-facing C or subproblem headline.
5. **Provenance everywhere.** C lists premise capture IDs; subproblems link captures; closed items cite what closed them.
6. **Kill stays dead.** Killed C is not re-surfaced on the thread.
7. **Keep is explicit.** Promoting C to working conjecture updates thread state only through verdict flow (existing `apply-verdict` pattern).

---

## 5. Research loop (product behavior)

```
Working question (user)
    ↓
Evidence accumulates (captures + typed edges)
    ↓
System proposes entailed C (0–n, queue)
    ↓
User Keep / Kill
    ↓
[Keep] → working conjecture(s) on thread + optional Develop / Explore
[Kill] → removed from queue permanently
```

Multiple kept Cs are allowed. Suggested UX: newest kept appears first; user may **pin** one as primary for thread list subtitle and Explorer seed (defaults to working question if none pinned).

**Parallel tracks (not sequential blockers):**

- **Connector** types edges (`supports`, `tests`, `contradicts`, …) — evidence graph on the arc, not thesis sentences.
- **Subproblems** update when new evidence opens gaps (light synthesis; no live_question rewrite).
- **Developments** attach to captures or kept C — not to reframed questions.

---

## 6. UI specification

### 6.1 Threads list (`/threads`)

**Card hierarchy:**

1. Thread title (short label; may differ from working question)
2. **Working question** (1–2 lines, user wording)
3. Status chips: `N proposed C` · `M open subproblems` · optional domain tag
4. `capture_count` · `last_activity_at`

**Remove from card:** live claim text, open tensions excerpt, NOVEL badge.

**Empty list:** orient to “start a research line” — capture a question, confirm thread.

### 6.2 Thread detail

**Layout:** two columns — evidence (left, dominant) · right stack (execution + inquiry).

| Zone | Content | Priority |
|------|---------|----------|
| **Header** | **Thread title**, Merge / Mark delivered / Archive / Edit, at-risk | — |
| **Main action row** | Continue this thread · Add action item · Update status | High |
| **Left — Evidence** | Timeline (chronological); literature rows visually distinct | Primary |
| **Right — Execution** | Priority, project, target date, action items (if declared) | Secondary |
| **Right — Inquiry** | Working question → kept conjectures → proposed C queue | Secondary |
| **Right — Gaps** | Subproblems, closed, evidence links | Tertiary |

**Header uses thread title** (e.g. “Aevron × Bizwit”), not working question. Working question lives in Inquiry block.

**Execution block** (maps to current screenshot right-rail top):

- Priority dropdown (high / normal / low)
- Project: declare + optional target date (`dd/mm/yyyy`)
- Action items checklist (declared threads only)
- Mark delivered / Archive prompt completion sentence (unchanged behavior)

**Main column action row** (maps to current “Continue / Add action item / Update status”):

- **Continue this thread** — Explorer opens on `working_question` or pinned conjecture
- **Add action item** — opens composer (requires declared project, same as today)
- **Update status** — scroll/focus Execution block (priority + todos)

**Evidence row:**

- Capture text (plain)
- Role pill: `support` | `test` | `literature` | `fragment` | `restates`
- **Literature:** optional source line under text (URL, DOI, or “Author et al., venue, year”)
- Optional: typed edge count to siblings in arc
- Actions: open idea, remove from thread, move

**Working question block:**

- Editable textarea or inline edit
- Footer: `From capture N` or `Edited by you`
- No AI rewrite button on v1 (avoid accidental attribution)

**Working conjectures (kept):**

- Section: **“Working conjectures”** (0–n cards)
- Each card: C text, premises, optional falsifier, **Unpin** / **Develop**
- At most one **pinned** for list/Explorer default; pin is user action

**Entailed C card (pending queue):**

- Label: **“Might follow from your captures”**
- Body: C sentence (≤25 words, glib-filtered)
- Premises: linked capture numbers (click scrolls evidence)
- Actions: **Keep** · **Kill** · **Why?** (shows premise reasoning, not new prose)
- Optional: **Falsifier** line when model supplies one (short)

**Open subproblems:**

- Bullet list, max ~120 chars each
- Each ends with `(captures 2, 5)` — not “because…” essay

**Closed:**

- Only items with `closed_by_capture_id` or `closed_by_claim_id`

**Evidence links:**

- Aggregated typed edges within arc: supports / tests / contradicts counts
- Click expands typed list without glib insight sentences (type + pair only)

### 6.3 Copy deck (replace thread jargon)

| Old | New |
|-----|-----|
| Live claim | Working question / Might follow from your captures |
| Open tensions | Open subproblems |
| Resolved fronts | Closed |
| The live claim of this arc | — (remove) |
| NOVEL | Capture role or hide |

---

## 7. Domain register (examples only — same UI)

Agents and empty-state examples may use domain-appropriate samples; **structure does not change**.

**Market:** “Are 8–10x ARR comps still valid for 40%+ growth B2B SaaS?”  
**Biology:** “Does knockout X recover phenotype Y only under heat shock?”  
**Medical:** “Is biomarker Z specific enough for stage I screening in population P?”  
**Tech:** “Does on-device 7B replace RAG for internal docs by 2027?”  
**Student:** “Why does backprop require chain rule order in this network?”  
**Teacher:** “What misconception blocks students on conditional probability?”

Domain packs (`research_methods`, finance, etc.) inform **C generation and artifacts**, not thread layout.

---

## 8. Data model (proposed)

### 8.1 `threads` table — changes

| Column | Action | Notes |
|--------|--------|-------|
| `title` | **Keep** | Short navigational label; separate from `working_question` |
| `live_question` | **Repurpose → `working_question`** | User-owned text; set from capture on thread create; editable |
| `working_question_source_idea_id` | **Add** | Provenance |
| `working_question_edited_at` | **Add** | null if never edited |
| `working_conjecture` | **Remove from threads row** | Move to `thread_working_conjectures` (0–n) |
| `pinned_conjecture_id` | **Add** | Optional FK for Explorer / list subtitle |
| `open_tensions` | **Deprecate UI** | Migrate to `thread_subproblems` or stop writing |
| `resolved_fronts` | **Deprecate UI** | Migrate to `thread_closed_items` |
| `synthesis_updated_at` | Keep | Last subproblem / role update |

| `priority` | **Keep** | high / normal / low |
| `declared` | **Keep** | Project track |
| `target_date` | **Keep** | Optional deadline |
| `status` | **Keep** | active / delivered / archived |
| `completion_note` | **Keep** | Delivered / archive sentence |

**PM tables (unchanged):** `thread_action_items` (or existing action-item storage), declare/deliver/archive API actions.

### 8.2 New tables (v1)

**`thread_subproblems`**

```sql
id, thread_id, user_id, text, capture_ids uuid[], created_at, closed_at, closed_by_capture_id
```

**`thread_closed_items`**

```sql
id, thread_id, user_id, text, closed_by_capture_id, closed_by_claim_id, created_at
```

**`thread_working_conjectures`**

```sql
id, thread_id, user_id, claim_text, premise_idea_ids uuid[], falsifier text,
claim_id uuid null, pinned boolean default false, kept_at timestamptz
```

**`thread_entailed_claims`** (pending queue; kept rows copy to working_conjectures)

```sql
id, thread_id, user_id, claim_text, premise_idea_ids uuid[], falsifier text,
status pending|kept|killed, created_at, resolved_at
```

### 8.3 `thread_memberships`

| Column | Action |
|--------|--------|
| `novelty` | Demote to debug / optional badge |
| `capture_role` | **Add** `support|test|literature|fragment|restates` |
| `literature_source` | **Add** optional text (v1); structured citation v2 |
| `resolved_tension` | Remove or repurpose |
| `judgment_reasoning` | Internal only |

### 8.4 Migration

1. Backfill `working_question` from first question-like capture or existing `live_question` **only if** similarity to captures > threshold; else flag for user review.
2. Stop `runThreadSynthesis` from writing `live_question`.
3. Archive historical `thread_syntheses` rows; do not delete.

---

## 9. Generation pipeline

### 9.1 What replaces `runThreadSynthesis`

Split into two jobs:

| Job | Trigger | Output |
|-----|---------|--------|
| **`runThreadEvidenceLabels`** | Confirm capture on thread | `capture_role` on membership |
| **`runThreadEntailedC`** | Confirm capture when ≥2 members | 0–1 new C in queue if premises exist and glib passes |
| **`runThreadSubproblems`** | Same trigger | 0–3 subproblems with capture IDs |

**Prompt rules (shared):**

- No banned phrases from `lib/claims/language.ts`
- Max 25 words for C
- Must cite premise capture IDs in JSON
- If no defensible C: return empty — **do not fill**
- Working question: **never** written by this job

### 9.2 C generation source

Prefer **claims pipeline** (`finalizeConnectorClaim` + cross-capture entailment) when graph edges exist between thread members. Fall back to lightweight Sonnet call with same glib filter when no typed edges yet.

### 9.3 Agent packet (`thread_activity_brief`)

Replace `live_question` / `open_tensions` injection with:

```ts
{
  title: string
  working_question: string
  working_conjectures: { id: string; claim_text: string; pinned: boolean }[]
  open_subproblems: { text: string; capture_ids: string[] }[]
  pending_entailed_c_count: number
  priority: string
  declared: boolean
  target_date: string | null
  open_action_items: string[]
}
```

Explorer **Continue this thread** seeds from `working_question`, not reframed live claim.

---

## 10. Teacher & academic wedge (GTM)

**Students**

- Thread = study line for a course or exam unit
- Working question = what they’re stuck on
- C = examinable implication or “if you understand X, you can derive Y”
- Integrate with Explorer for Socratic depth without reframing

**Teachers**

- Thread = module or unit design arc
- Working question = learning objective
- C = misconception or scaffold step inferred from syllabus + assessment fragments
- Export / share thread as reading path (future; not v1 blocker)

**Onboarding hint:** persona `researcher` or `student` defaults thread copy to academic examples; `founder` defaults to market — same engine.

---

## 11. Success metrics

| Metric | Target |
|--------|--------|
| Keep rate on entailed C | >15% (too high = glib; too low = useless) |
| Kill rate | Track; high kill on first C = generation quality issue |
| Working question edit rate | Low = good defaults from captures |
| User-reported “AI put words in my mouth” | → 0 for thread surface |
| Thread continue → capture within 7d | Up vs live-claim model |

---

## 12. Implementation phases

| Phase | Scope |
|-------|--------|
| **R0** | Design sign-off (this doc + wireframe) |
| **R1** | Schema: `working_question`, deprecate synthesis writes to `live_question` |
| **R2** | UI: thread list + detail per wireframe; hide live claim |
| **R3** | Entailed C queue + keep/kill wired to claims |
| **R4** | Evidence labels + subproblems jobs; glib filter |
| **R5** | Agent packet + Explorer continue path |
| **R6** | Migration + teacher/student copy pass |

---

## 13. Open questions (remaining)

1. **Cross-thread C** — when premises span threads, show C on both or only on thread with most premises?
2. **Structured citations** — BibTeX import, DOI resolve — v2 scope?
3. **Delivered threads** — hide proposed C queue, read-only conjectures?

## 13.1 Decided (do not re-litigate)

- Multiple working conjectures per thread — **yes**
- Thread title separate from working question — **yes**
- Literature as special capture role — **yes**
- PM / execution attributes — **keep**, demoted below inquiry on right rail

---

## 14. Relationship to existing docs

| Doc | Relationship |
|-----|--------------|
| [`post-capture-thread-design.md`](./post-capture-thread-design.md) | Routing, centroid, confirm — **unchanged** |
| [`product-overview.md`](./product-overview.md) | Thought C + keep/kill — **threads become primary surface for C on an arc** |
| [`threads-home-and-continuity.md`](./threads-home-and-continuity.md) | **Update** list entry fields when R2 ships |
| Claims / Connector glib work | **Required dependency** for R3–R4 |

---

## 15. Summary

Option C makes threads **research-native** across market, science, medical, tech, and academic use cases by separating **what you asked** from **what might follow**, while **preserving PM execution** (priority, project, deadlines, action items, delivered/archive). The wireframe is the visual contract; this doc is the behavioral and data contract.
