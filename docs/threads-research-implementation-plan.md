# Threads Research Model — Implementation Plan

**Status:** Implementation plan (v1.0)  
**Date:** September 2026  
**Design:** [`threads-research-model.md`](./threads-research-model.md)  

---

## 0. Executive summary

Replace thread **live claim / open tensions** (interpretive synthesis hero) with a **research-native model**:

- **Working question** — user-owned, from their captures  
- **Entailed C queue** — proposed thoughts, keep/kill, glib-filtered  
- **Working conjectures** — 0–n kept Cs, optional pin  
- **Evidence timeline** — captures with roles (`support`, `test`, `literature`, `fragment`, `restates`)  
- **Open subproblems** — short, capture-linked gaps  
- **Execution layer preserved** — priority, project, target date, action items, delivered/archive  

**Non-goals for v1:** structured BibTeX/DOI citations, cross-thread C UI, redesign of thread routing/classify/confirm, changes to PM mutation semantics.

**Estimated effort:** 4–6 engineering weeks (1 engineer), phased with feature flag and backward-compatible API fields during transition.

---

## 1. Scope

### 1.1 In scope

| Area | Work |
|------|------|
| Schema | `working_question`, `thread_entailed_claims`, `thread_working_conjectures`, `thread_subproblems`, `thread_closed_items`, membership `capture_role` + `literature_source` |
| Pipeline | Replace `runThreadSynthesis` user-facing outputs; split into evidence labels, entailed C, subproblems jobs |
| API | Extend `GET/PATCH /api/threads/[threadId]`; new verdict endpoints for thread-scoped C |
| UI | Refactor `ThreadsHomeClient`, `ThreadHomeCard`; reorder right rail (execution → inquiry) |
| Agents | Update `activity-brief`, `prep-grounding`, `agent-context`, Explorer continue seed |
| Migration | Backfill `working_question` from captures; stop writing `live_question` |
| Tests | Phase scripts + contract tests for glib filter, keep/kill, API shape |

### 1.2 Out of scope (v1)

- Thread list ranking algorithm changes (activity_score stays)  
- `match_thread_centroids` RPC signature change (may still return `live_question` internally until RPC v2)  
- Dashboard thread cards beyond `/threads` (follow-up)  
- Silence synthesis / fork proposal UX changes  
- Removing `thread_syntheses` history table (archive only)  
- Literature structured citation object (v2)  

### 1.3 Locked product decisions (do not re-litigate)

1. Multiple working conjectures per thread  
2. Thread `title` ≠ `working_question`  
3. `literature` as first-class capture role  
4. PM attributes stay; demoted below inquiry on right rail  

---

## 2. Prerequisites

| Dependency | Why | Status |
|------------|-----|--------|
| Claims glib filter (`lib/claims/language.ts`) | All entailed C must pass `rejectClaimLanguage` | Exists |
| `applyClaimVerdict` + `/api/claims/verdict` | Keep/kill pattern | Exists; extend for `thread` source |
| `lib/threads/pm.ts` | declare, priority, action items, delivered | Exists — **no semantic changes** |
| Connector typed edges | Premises for C generation | Exists |
| Feature flag pattern | Safe rollout | Add `THREADS_RESEARCH_MODEL_V1` |

**Blocker check:** Ship glib-hardened Connector before entailed C generation goes live (already in progress from insight rewire work).

---

## 3. Target architecture

```
Capture confirmed on thread
        │
        ├─► [unchanged] centroid, domain_terms, spine, direction
        │
        ├─► runThreadEvidenceLabels ──► thread_memberships.capture_role
        │
        ├─► runThreadSubproblems ─────► thread_subproblems rows
        │
        ├─► runThreadEntailedC ───────► thread_entailed_claims (pending)
        │         ▲
        │         └── claims pipeline when typed edges exist
        │
        └─► [deprecated] runThreadSynthesis live_question / open_tensions writes

User Keep on entailed C
        │
        ├─► thread_working_conjectures insert
        ├─► connection priors (agency) — extend keys for thread C
        └─► optional pin → threads.pinned_conjecture_id

GET /api/threads/[id]
        │
        └─► { execution, inquiry, evidence, gaps, links }
```

---

## 4. Phase breakdown

### Phase R0 — Prep & flag (0.5 week)

**Goal:** Land scaffolding without user-visible change.

| Task | Files | Details |
|------|-------|---------|
| R0.1 Feature flag | `lib/threads/constants.ts`, `.env.example` | `THREADS_RESEARCH_MODEL_V1=0` default off |
| R0.2 Types | `lib/threads/types.ts` | Add `CaptureRole`, `ThreadEntailedClaim`, `ThreadWorkingConjecture`, `ThreadSubproblem`, `ThreadClosedItem`, extend `ThreadListItem` with optional new fields (additive) |
| R0.3 Shared helpers | `lib/threads/working-question.ts` (new) | `extractWorkingQuestionFromCapture(text)`, `defaultWorkingQuestionFromThread(memberships, ideas)` |
| R0.4 Audit script | `scripts/audit-threads-research-r0.ts` | Assert flag, types, helpers compile |

**Exit criteria:** `npm run build` passes; flag read in one place; no UI change.

---

### Phase R1 — Schema & migration (1 week)

**Goal:** Database ready; dual-write optional fields.

#### R1.1 Migration `097_threads_research_model.sql`

```sql
-- threads: working question (user-owned)
ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS working_question text,
  ADD COLUMN IF NOT EXISTS working_question_source_idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS working_question_edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS pinned_conjecture_id uuid; -- FK added after conjectures table

ALTER TABLE public.threads
  DROP CONSTRAINT IF EXISTS threads_working_question_length;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_working_question_length CHECK (
    working_question IS NULL OR char_length(working_question) <= 500
  );

-- thread_entailed_claims (pending queue)
CREATE TABLE IF NOT EXISTS public.thread_entailed_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  claim_text text NOT NULL,
  premise_idea_ids uuid[] NOT NULL DEFAULT '{}',
  falsifier text,
  reasoning text, -- short, for "Why?" panel only
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'kept', 'killed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CONSTRAINT thread_entailed_claims_text_length CHECK (char_length(claim_text) <= 280)
);

-- thread_working_conjectures (kept Cs)
CREATE TABLE IF NOT EXISTS public.thread_working_conjectures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entailed_claim_id uuid REFERENCES public.thread_entailed_claims(id) ON DELETE SET NULL,
  claim_text text NOT NULL,
  premise_idea_ids uuid[] NOT NULL DEFAULT '{}',
  falsifier text,
  pinned boolean NOT NULL DEFAULT false,
  kept_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT thread_working_conjectures_text_length CHECK (char_length(claim_text) <= 280)
);

ALTER TABLE public.threads
  DROP CONSTRAINT IF EXISTS threads_pinned_conjecture_fk;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_pinned_conjecture_fk
  FOREIGN KEY (pinned_conjecture_id) REFERENCES public.thread_working_conjectures(id) ON DELETE SET NULL;

-- subproblems & closed items
CREATE TABLE IF NOT EXISTS public.thread_subproblems (...);
CREATE TABLE IF NOT EXISTS public.thread_closed_items (...);

-- memberships
ALTER TABLE public.thread_memberships
  ADD COLUMN IF NOT EXISTS capture_role text,
  ADD COLUMN IF NOT EXISTS literature_source text;

ALTER TABLE public.thread_memberships
  DROP CONSTRAINT IF EXISTS thread_memberships_capture_role_check;
ALTER TABLE public.thread_memberships
  ADD CONSTRAINT thread_memberships_capture_role_check
  CHECK (capture_role IS NULL OR capture_role IN (
    'support', 'test', 'literature', 'fragment', 'restates'
  ));
```

Follow repo convention: header comment, `IF NOT EXISTS`, RLS policies mirroring `thread_action_items`, `NOTIFY pgrst, 'reload schema'`.

#### R1.2 Backfill script `scripts/backfill-thread-working-questions.ts`

| Step | Logic |
|------|--------|
| 1 | For each thread with `working_question IS NULL` |
| 2 | Load memberships ordered by position |
| 3 | Pick first capture matching question heuristic (`?`, `how`, `why`, `whether`, etc.) or earliest capture |
| 4 | Set `working_question` = trimmed capture (max 500), `working_question_source_idea_id` |
| 5 | If existing `live_question` has &lt;30% token overlap with any capture, **do not** copy live_question — log for manual review |
| 6 | Dry-run mode `--dry-run` default |

#### R1.3 Set working question on thread create/confirm

| Trigger | File | Change |
|---------|------|--------|
| New thread from classifier | `lib/threads/classify.ts` `proposeTitleFromText` | After first confirm, call `setInitialWorkingQuestion(threadId, triggerIdeaId)` |
| Manual thread create | `lib/threads/create.ts` | Same when first idea attached |
| User edit | new API action `set_working_question` | PATCH thread |

**Exit criteria:** Migration applied locally + staging; backfill dry-run report; `working_question` populated for test account.

---

### Phase R2 — UI shell (1–1.5 weeks)

**Goal:** New layout behind flag; PM unchanged; live claim hidden when flag on.

#### R2.1 Component decomposition

Split `ThreadsHomeClient.tsx` (~3200 lines) into:

| Component | Responsibility |
|-----------|----------------|
| `ThreadDetailHeader.tsx` | Title, Merge, Mark delivered, Archive, Edit, at-risk |
| `ThreadDetailActions.tsx` | Continue, Add action item, Update status |
| `ThreadEvidenceTimeline.tsx` | Captures, role pills, remove/move, connections popover |
| `ThreadExecutionPanel.tsx` | Priority, project, target date, action items |
| `ThreadInquiryPanel.tsx` | Working question, conjectures, pending C, subproblems, closed |
| `ThreadEntailedCCard.tsx` | Keep / Kill / Why |
| `ThreadWorkingQuestionEditor.tsx` | Inline edit + provenance footer |
| `ThreadHomeCard.tsx` | List card: title + working question + chips |

Keep handlers in parent or `useThreadDetailActions` hook — **reuse existing PATCH calls** from `ThreadsHomeClient`.

#### R2.2 Layout order (flag on)

**Right rail top → bottom:**

1. `ThreadExecutionPanel` (existing PM UI, moved up)  
2. `ThreadInquiryPanel`  
3. Evidence links / cross-links (existing `ArcEdgeCard` section, demoted)

**Remove when flag on:**

- Live claim section  
- Open tensions / resolved fronts sections  
- NOVEL chip in hero (optional: move to row metadata)

#### R2.3 List page `app/(main)/threads/page.tsx`

| Field | Source when flag on |
|-------|---------------------|
| Subtitle | `working_question` ?? fallback `title` |
| Chips | `pending_entailed_c_count`, `open_subproblems_count`, `working_conjectures_count` |

#### R2.4 API read shape (additive)

Extend `GET /api/threads/[threadId]` response:

```ts
type ThreadDetailResponse = {
  thread: { /* existing + working_question, pinned_conjecture_id */ }
  state: {
    // legacy — keep during transition
    live_question: string | null
    open_tensions: string[]
    resolved_fronts: string[]
    // new
    working_question: string | null
    working_question_source_idea_id: string | null
    working_conjectures: WorkingConjectureView[]
    pending_entailed_claims: EntailedClaimView[]
    subproblems: SubproblemView[]
    closed_items: ClosedItemView[]
  }
  timeline: TimelineItem[] // add capture_role, literature_source
  // existing: edges, crossLinks, actionItems, developments, risk, forkProposal
}
```

When flag off, return legacy shape only.

#### R2.5 `Update status` behavior

Scroll + focus `#thread-execution-panel` (priority select) — same as today but explicit target id.

**Exit criteria:** Flag on shows new layout on tst account; flag off identical to production; all PM actions still work; visual QA against wireframe.

---

### Phase R3 — Entailed C queue + keep/kill (1 week)

**Goal:** User can adjudicate proposed Cs; multiple working conjectures.

#### R3.1 Generation `lib/threads/entailed-c.ts` (new)

```ts
export async function runThreadEntailedC(args: {
  supabase, userId, threadId, triggerIdeaId
}): Promise<ThreadEntailedClaim | null>
```

**Algorithm:**

1. Load thread members (positions) + idea `raw_content`  
2. If member count &lt; 2 → return null (no C)  
3. **Path A — graph premises:** Find typed edges between trigger and prior members (`supports`, `tests`, `contradicts`, `elaborates`). If pair yields renderable claim via existing implication logic + `sanitizeClaimInsight` → use that text  
4. **Path B — LLM fallback:** Sonnet call with strict JSON schema; premises must be idea IDs from thread; apply `rejectClaimLanguage` on output  
5. **Literature rule:** If all premises are `literature` role only → reject (need ≥1 user fragment premise)  
6. Dedupe: skip if same normalized text as pending or kept conjecture on thread  
7. Insert `thread_entailed_claims` status `pending`  
8. Max 3 pending per thread — drop oldest pending if exceeded  

**Scheduling:** Replace `scheduleThreadSynthesis` call with `scheduleThreadResearchUpdate` that runs all three jobs (labels, subproblems, entailed C) in parallel fire-and-forget.

| Caller | File |
|--------|------|
| Thread confirm | `lib/threads/proposals.ts` |
| Capture pipeline | `lib/agents/capture-pipeline.ts` |
| Merge/fork/move | `lib/threads/manage.ts`, `fork.ts` |

#### R3.2 Verdict API

**Option A (preferred):** Extend `POST /api/claims/verdict`

```json
{
  "source": "thread_entailed",
  "action": "keep" | "kill",
  "claim": "...",
  "threadId": "...",
  "entailedClaimId": "..."
}
```

**Option B:** `PATCH /api/threads/[threadId]` action `entailed_claim_verdict`

Implementation in `lib/threads/entailed-c-verdict.ts`:

| Action | DB |
|--------|-----|
| keep | `thread_entailed_claims.status = kept`; insert `thread_working_conjectures`; update connection priors; optional `apply-verdict` live_question path **disabled** for thread source |
| kill | `status = killed`; add priors kill key `thread_entailed:{id}` |

#### R3.3 Pin conjecture

PATCH action `pin_conjecture` → set `threads.pinned_conjecture_id`; unset pin on others for same thread.

#### R3.4 UI wiring

- `ThreadEntailedCCard` → verdict API  
- `ThreadInquiryPanel` → list pending + kept sections  
- Empty states: “No proposed thoughts yet — add another capture to this arc.”

**Exit criteria:** Confirm capture on 2+ member thread → pending C appears → keep creates conjecture → kill removes permanently; phase script `scripts/phase-threads-entailed-c.ts`.

---

### Phase R4 — Evidence labels + subproblems (0.5–1 week)

**Goal:** Replace open_tensions with capture-linked subproblems; role pills on timeline.

#### R4.1 `lib/threads/evidence-labels.ts`

Light Sonnet or heuristic classifier:

| Input | Output |
|-------|--------|
| Trigger capture + thread working question + prior 3 captures | `capture_role` |

Heuristic v1 (ship first, LLM second):

- URL / DOI / “et al.” / capture_type `resource` → `literature`  
- Contains “?” and tests prior claim → `test`  
- High overlap with prior → `restates`  
- Else → `fragment`  
- Typed `supports` edge from trigger → `support`  

#### R4.2 `lib/threads/subproblems.ts`

Replace `open_tensions` generation:

- Max 3 active subproblems per thread  
- Each: `{ text, capture_ids[] }` max 120 chars text  
- Apply `rejectClaimLanguage` on text (shorter max words)  
- Close subproblem when capture_role `test` references it or user marks closed  

**Stop writing:** `threads.open_tensions`, `threads.resolved_fronts`, `threads.live_question` when flag on.

#### R4.3 Deprecate `runThreadSynthesis`

| Step | Action |
|------|--------|
| 1 | Gate entire function behind `!THREADS_RESEARCH_MODEL_V1` |
| 2 | When flag on, `scheduleThreadSynthesis` → `scheduleThreadResearchUpdate` |
| 3 | Keep `thread_syntheses` insert optional for audit/debug (internal fields only) or stop inserting |

**Exit criteria:** No `live_question` updates when flag on; subproblems have capture IDs; roles visible on timeline.

---

### Phase R5 — Agent integration (0.5 week)

**Goal:** Agents read research state, not live claim.

#### R5.1 Files to update

| File | Change |
|------|--------|
| `lib/threads/activity-brief.ts` | `ThreadActivityEntry`: add `working_question`, `working_conjectures_summary`, `pending_c_count`; keep `live_question` for flag off |
| `lib/threads/prep-grounding.ts` | “Working question:” not “Live claim:” |
| `lib/threads/agent-context.ts` | Packet fields for Connector/Orchestrator |
| `app/agents/connector.ts` | `priorOpenTensions` → `open_subproblems` when flag on |
| `ThreadsHomeClient` `handleContinueThread` | Seed Explorer: `working_question` ?? pinned conjecture ?? latest capture |
| `lib/threads/risk.ts` | Risk signal 1: subproblem age instead of open_tension age when flag on |
| `lib/threads/silence-synthesis.ts` | Compare against `working_question` embed when flag on |

#### R5.2 Injection format (locked)

```
THREAD: {title}
WORKING QUESTION: {working_question}
WORKING CONJECTURES: {bullet list or "none"}
OPEN SUBPROBLEMS: {short list with capture refs}
PENDING ENTAILED C: {count only — do not inject text into agent prose}
```

**Exit criteria:** Explorer continue uses working question on flag on; activity brief audit script passes.

---

### Phase R6 — Migration, cleanup, default-on (0.5 week)

| Task | Details |
|------|---------|
| R6.1 Run backfill on staging/prod | With review bucket for low-overlap live_questions |
| R6.2 Default flag on | `THREADS_RESEARCH_MODEL_V1=1` |
| R6.3 Docs | Update `threads-home-and-continuity.md`, `user-guidance.md` thread section |
| R6.4 Remove legacy UI | Delete live claim components after 1 week flag-on bake |
| R6.5 Optional RPC v2 | `match_thread_centroids` return `working_question` column (migration 098) |

**Exit criteria:** Production threads show research model; no user-facing “Live claim” copy; monitoring clean for 7d.

---

## 5. API contract (complete)

### 5.1 `GET /api/threads/[threadId]` — additive fields

See R2.4. Poll interval stays 8s.

### 5.2 `PATCH /api/threads/[threadId]` — new actions

| Action | Body | Handler |
|--------|------|---------|
| `set_working_question` | `{ text: string }` | Validates length; sets `working_question_edited_at` |
| `entailed_claim_verdict` | `{ entailedClaimId, verdict: keep\|kill }` | R3.2 |
| `pin_conjecture` | `{ conjectureId }` | R3.3 |
| `unpin_conjecture` | `{}` | Clears pin |
| `close_subproblem` | `{ subproblemId }` | Moves to closed_items |

**Unchanged actions:** `declare`, `set_priority`, `mark_delivered`, `mark_archived`, `action_item_add`, `action_item_toggle`, `rename`, membership add/remove/move, fork accept/dismiss.

### 5.3 `GET /api/threads` (list)

Add optional query `?research=1` or always include when flag on:

```ts
{ threads: ThreadListItem[] } // extended fields
```

---

## 6. UI specification checklist

### 6.1 Thread detail — header

- [ ] Title = `thread.title` only  
- [ ] Merge, Mark delivered, Archive, Edit (unchanged)  
- [ ] At-risk badge (unchanged logic, new inputs when flag on)  

### 6.2 Main column

- [ ] Action row: Continue · Add action item · Update status  
- [ ] Timeline: chronological captures  
- [ ] Role pill per row  
- [ ] Literature: secondary source line  
- [ ] Developments block on row (unchanged)  
- [ ] Remove / Move (unchanged)  

### 6.3 Right column — execution

- [ ] Priority dropdown  
- [ ] Declare as project + target date  
- [ ] Action items list (declared only)  
- [ ] Section id `thread-execution-panel` for Update status scroll  

### 6.4 Right column — inquiry

- [ ] Working question card + edit  
- [ ] Working conjectures (0–n), pin indicator  
- [ ] Pending entailed C cards  
- [ ] Open subproblems  
- [ ] Closed items  
- [ ] Evidence links summary  

### 6.5 Thread list card

- [ ] Title  
- [ ] Working question (2 lines max)  
- [ ] Chips: pending C, subproblems, conjecture count  
- [ ] Last activity  

### 6.6 Copy pass

| Remove | Add |
|--------|-----|
| Live claim | Working question |
| Open tensions | Open subproblems |
| Resolved fronts | Closed |
| The live claim of this arc | — |
| NOVEL (hero) | Role pill |

---

## Testing policy (budget)

**Phase scripts and CI must never call Anthropic.** Set `THREADS_RESEARCH_LLM_ENABLED=0` (default).

| Layer | Test approach |
|-------|----------------|
| Pure helpers | `phase-threads-research-r0.ts` — no DB, no API |
| Schema + DB | `phase-threads-research-r1.ts` — service role inserts only |
| Entailed C (R3) | Seed `thread_entailed_claims` rows directly; test keep/kill API |
| UI (R2) | Manual + mocked GET fixtures; no capture pipeline in e2e |

Production LLM generation is opt-in: `THREADS_RESEARCH_LLM_ENABLED=1` only when budget allows.

---

### 7.1 Unit / lib tests

| Module | Cases |
|--------|-------|
| `working-question.ts` | Question detection; trim; no reframing |
| `entailed-c.ts` | Glib rejection; literature-only premises rejected; dedupe |
| `evidence-labels.ts` | Role assignment heuristics |
| `subproblems.ts` | Max length; capture ID required |
| `entailed-c-verdict.ts` | Keep/kill idempotency; pin |

### 7.2 Phase scripts (tst-* account)

| Script | Validates |
|--------|-----------|
| `scripts/phase-threads-research-r1-schema.ts` | Tables, RLS, constraints |
| `scripts/phase-threads-working-question.ts` | Backfill + edit API |
| `scripts/phase-threads-entailed-c.ts` | Generate → keep → kill |
| `scripts/phase-threads-evidence-labels.ts` | Roles on confirm |
| `scripts/phase-threads-agent-brief.ts` | Injection shape flag on/off |
| `scripts/audit-threads-research-ui.ts` | GET shape, flag gating |

### 7.3 Manual QA matrix

| Scenario | Domain | Check |
|----------|--------|-------|
| Single-capture thread | Student | Working question only; no C |
| 3-capture arc | Market analyst | Pending C after 2nd+ confirm |
| Literature + fragment | Medical | C requires fragment premise |
| Declare project | Bizwit-style | Action items + inquiry coexist |
| Mark delivered | Any | Completion note; read-only conjectures (optional) |
| Flag off | Regression | Identical to current production |

### 7.4 Non-regression

- Thread routing confirm flow  
- PM: declare, priority, delivered, archive  
- Explorer continue creates session  
- Merge / fork / move membership  
- `apply-verdict` for synthesis/implication (unchanged paths)  

---

## 8. Rollout plan

| Stage | Audience | Flag | Duration |
|-------|----------|------|----------|
| 1 | Internal tst accounts | on | 3 days |
| 2 | Staging all | on | 1 week |
| 3 | Prod opt-in via env | on for `%` or single tenant | 1 week |
| 4 | Prod default | on | — |

**Rollback:** Set `THREADS_RESEARCH_MODEL_V1=0` — UI reverts to live claim; new tables dormant; no data loss.

**Monitoring:**

- Log `[thread-entailed-c]` generate / keep / kill counts  
- Alert if pending C generation error rate &gt;10%  
- Track `working_question` edit rate (sanity)  

---

## 9. Risks & mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| `ThreadsHomeClient` refactor breaks PM | High | Extract components but keep PATCH handlers; QA matrix §7.3 |
| Entailed C still glib | High | Mandatory `rejectClaimLanguage`; empty over filler |
| Backfill copies bad live_question | Medium | Overlap gate + manual review bucket |
| Agent packet drift | Medium | Dual injection during transition; audit script |
| `match_thread_centroids` stale field | Low | RPC still uses centroid; live_question unused for routing |
| Performance (3 jobs per confirm) | Low | Fire-and-forget parallel; cap pending C at 3 |
| Multiple conjectures UI clutter | Medium | Collapse kept section; pin one primary |

---

## 10. File touch list (estimated)

### New files

```
lib/threads/working-question.ts
lib/threads/entailed-c.ts
lib/threads/entailed-c-verdict.ts
lib/threads/evidence-labels.ts
lib/threads/subproblems.ts
lib/threads/research-update.ts      # scheduleThreadResearchUpdate orchestrator
lib/threads/closed-items.ts
app/(main)/threads/_components/ThreadDetailHeader.tsx
app/(main)/threads/_components/ThreadDetailActions.tsx
app/(main)/threads/_components/ThreadEvidenceTimeline.tsx
app/(main)/threads/_components/ThreadExecutionPanel.tsx
app/(main)/threads/_components/ThreadInquiryPanel.tsx
app/(main)/threads/_components/ThreadEntailedCCard.tsx
app/(main)/threads/_components/ThreadWorkingQuestionEditor.tsx
supabase/migrations/097_threads_research_model.sql
scripts/backfill-thread-working-questions.ts
scripts/phase-threads-*.ts (5–6 scripts)
```

### Modified files (primary)

```
lib/threads/types.ts
lib/threads/constants.ts
lib/threads/synthesis.ts          # gate legacy
lib/threads/proposals.ts
lib/threads/create.ts
lib/threads/manage.ts
lib/threads/activity-brief.ts
lib/threads/prep-grounding.ts
lib/threads/agent-context.ts
lib/threads/risk.ts
lib/threads/index.ts
lib/agents/capture-pipeline.ts
lib/claims/apply-verdict.ts       # thread source (optional)
app/api/threads/[threadId]/route.ts
app/(main)/threads/page.tsx
app/(main)/threads/_components/ThreadsHomeClient.tsx
app/(main)/threads/_components/ThreadHomeCard.tsx
app/(main)/threads/_components/thread-home-shared.tsx
docs/threads-research-model.md
docs/threads-home-and-continuity.md
```

---

## 11. Definition of done (whole project)

- [ ] No user-facing “Live claim” or auto-reframed `live_question` when flag on  
- [ ] Working question defaults from user capture; editable with provenance  
- [ ] Entailed C: generate, keep, kill, multiple conjectures, pin  
- [ ] Literature role visible; cannot sole-premise a C  
- [ ] PM layer fully functional in new layout order  
- [ ] Agents + Explorer use working question / conjectures / subproblems  
- [ ] Backfill complete; legacy synthesis writes stopped  
- [ ] Phase scripts green on tst account  
- [ ] Design doc + wireframe match shipped UI  

---

## 12. Suggested implementation order (single engineer)

```
Week 1:  R0 → R1 (schema, backfill, working question on confirm)
Week 2:  R2 (UI shell + flag + API read shape)
Week 3:  R3 (entailed C + keep/kill)
Week 4:  R4 (labels + subproblems + deprecate synthesis)
Week 5:  R5 (agents) + R6 staging bake
Week 6:  R6 prod rollout + cleanup + docs
```

Parallelization opportunity: R2 UI components can start once R1 types land; R3 generation can start in parallel with R2 if API stubs return empty arrays.

---

## 13. Open engineering decisions (resolve in R0)

| # | Question | Recommendation |
|---|----------|----------------|
| 1 | Verdict via claims API vs thread PATCH | Extend `/api/claims/verdict` with `source: thread_entailed` |
| 2 | Max pending C per thread | 3 |
| 3 | Max kept conjectures displayed before collapse | 5, then “show all” |
| 4 | Delivered threads: hide pending queue? | Yes — read-only inquiry, no new C generation |
| 5 | Split ThreadsHomeClient now or later | Split during R2 (required for maintainability) |

---

*End of implementation plan.*
