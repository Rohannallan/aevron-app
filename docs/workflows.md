# Aevron Workflows

> **Last updated:** August 2026  
> **Related:** [Architecture](./architecture.md) · [Agentic Pipeline](./agentic-pipeline.md) · [User Manual](./user-manual.md)

This document describes end-to-end workflows — both what users experience and what the system does behind the scenes.

---

## 1. Authentication & Account Setup

### Sign Up

```mermaid
flowchart LR
  A[Guest thoughts] --> B[/signup]
  B --> C[Stash pending thoughts]
  C --> D[Confirm email — session kept]
  D --> E[/onboarding/finish]
  E --> F[/dashboard]
```

1. Guest Q-flow collects thoughts in `sessionStorage`, then `/signup`.
2. `signup` stashes thoughts in `pending_onboarding_thoughts` (service role) so they survive confirm on another device.
3. `/auth/confirm` **keeps the session** and sends the user to `/onboarding/finish` (not a second login).
4. Display name is optional. `/welcome/name` can be skipped; greetings fall back to “there.”
   If skipped, the dashboard shows an optional dashboard prompt to set a name (dismissible chip). Do **not** fetch a name from the email address.
5. Finish persists thoughts as ideas, then `/dashboard`. Profile forms are optional.

### Login

1. User visits `/login`.
2. `resolveLoginRedirect`: pending thoughts → `/onboarding/finish`; otherwise `/dashboard`. Missing display name is not a gate.
3. Incomplete profile setup does **not** block the dashboard.

### Logout

`logout` server action signs out and redirects to `/login`.

---

## 2. Onboarding

### Flow

```mermaid
flowchart TD
  W[/onboarding/welcome] --> Q2[/onboarding/q2]
  Q2 --> Q3[/onboarding/q3]
  Q3 --> S[/signup]
  S --> F[/onboarding/finish]
  F --> D[/dashboard]
  D --> P[Optional ProfileSetupPopup]
```

| Step | Route | What happens |
|------|-------|--------------|
| Guest thoughts | `/onboarding/welcome` → q2 → q3 | Three thoughts before account |
| Signup | `/signup` | Account + stash pending thoughts |
| Finish | `/onboarding/finish` | Capture stashed thoughts as ideas |
| Dashboard | `/dashboard` | Capture bar live. Optional dismissible prefs popup |
| Output / preferences / import | `/onboarding/output` etc. | Optional; not a route lock |

**Behind the scenes:**
- `onboarding_completed` means prefs were saved or dismissed. It is **not** a dashboard gate.
- Writing samples / style fingerprint still run if the user later completes prefs.
- Users can replay the introduction overlay from Settings (`?view_introduction=1`).

---

## 3. Idea Capture

Capture is the primary loop. Aevron supports five modalities.

### 3a. Text Capture (Dashboard)

```mermaid
sequenceDiagram
  participant U as User
  participant CB as CaptureBar
  participant SA as captureIdea
  participant DB as Supabase
  participant PL as Capture Pipeline

  U->>CB: Type thought, submit
  CB->>SA: captureIdea(content)
  SA->>DB: INSERT ideas (status: raw)
  SA-->>U: Success (immediate)
  SA->>PL: after() runFormCapturePipeline
  PL->>PL: Decomposer → Embed → Tagger → Connector
  PL->>PL: 6s intent override window
  PL->>PL: Orchestrator → output agent
  PL->>DB: developments / progressions
  DB-->>U: Realtime UI update
```

**User steps:**
1. Open `/dashboard`.
2. Type in the capture bar.
3. Optionally mark as **Project** (parent-child decomposition).
4. Optionally select **intent** within 6 seconds (develop, validate, execute, advise, analyse, explain).
5. Idea appears in timeline; agents process in background.

**Optional intent override:** After capture, a 6-second window allows the user to explicitly choose which output agent should handle the idea. This overrides Connector classification.

### 3b. Voice Capture

1. User switches capture bar to voice mode.
2. Records audio in browser.
3. `POST /api/voice` transcribes via OpenAI Whisper.
4. Transcribed text flows through standard `captureIdea`.

### 3c. URL Capture

1. User switches capture bar to link mode.
2. Enters URL; system fetches page (10s timeout), strips HTML.
3. Anthropic extracts 3–5 discrete ideas.
4. User selects which extracted ideas to keep.
5. Selected ideas inserted and tagged (embedding + Tagger).
6. **Note:** Connector is **not** triggered immediately for URL captures — it runs on the next **daily** cron sweep. Developer runs at capture via the orchestrator for other capture types, not on cron.

### 3d. File Capture

1. User attaches PDF, DOCX, TXT, or other supported document.
2. System extracts text (pdf-parse, mammoth, officeparser).
3. **Review panel** shows proposed structure (single idea, parent-child, or multiple independent ideas).
4. User confirms structure.
5. `runImmediateCapturePipeline` or `runProjectCapturePipeline` processes confirmed capture.

### 3e. API / Batch Capture

`POST /api/capture/ideas` accepts an array of ideas and runs `runBatchCapturePipeline` — embed, tag, connector, orchestrate per idea.

---

## 4. Agent Processing (Post-Capture)

After any form capture, the pipeline runs asynchronously:

| Stage | Agent | Duration | Output |
|-------|-------|----------|--------|
| 0 | Decomposer | ~2–5s | Structure classification; may split into parent + children |
| 1 | Tagger | ~1s | Up to 5 similarity edges |
| 2 | Connector | ~5–30s | Rescored edges, themes, intent, contradictions |
| 3 | Intent window | 6s | User can override routing |
| 4 | Orchestrator | ~1s | Routing decision logged to `orchestrator_logs` |
| 5 | Output agent | ~10–60s | Development, validation, analysis, etc. |

**Idea status progression:**

```
raw → tagging/tagged → connecting → connected → developing → developed
                                              ↘ held, dormant
```

Users see processing indicators on idea cards during agent runs.

---

## 5. Dashboard Consumption

### Timeline View

1. `bootstrapApp()` loads all user ideas, edges, developments on page load.
2. Ideas sorted by `created_at` in timeline.
3. Connection count badge shows graph connectivity.
4. Developed ideas show preview of latest development.

### Idea Panel

Clicking an idea opens the **Idea Panel** with:
- Raw capture content
- Graph connections (with insights and contradiction flags)
- Agent outputs (development, validator verdict, analyst report, etc.)
- Meridian actions for held ideas
- Feedback controls (thumbs up/down)

### Developed Ideas Section

Ideas with `status: developed` appear in the developed section with:
- Suggested angles
- Opening paragraph
- Questions to explore

### Notifications

- Contradiction detected → notification badge
- New development → notification badge
- Notifications fetched via `GET /api/notifications`; marked read on fetch.

### Since Last Visit

`trackVisit` upserts `user_sessions.last_visited_at`. Dashboard shows a banner of activity since last visit.

---

## 6. Corpus Map

### Viewing the Map

1. Navigate to `/graph` (sidebar: **Map**).
2. Sigma renders nodes (captures) and edges (typed or implied links).
3. Node labels appear on hover or select — not at rest. Edge dash = implied; solid = grounded.
4. Contradiction edges are visually distinct. Filter All / Grounded / Implied.

The map is layout. It does not announce a new thought C.

### Map Interactions

- **Click node** — inspect type labels
- **Search** — `GET /api/search?q=` embeds query, returns similar captures
- **Contradiction workflow** — focus on typed contradiction links

### Data Source

Graph snapshot built from `useAppStore` via `selectGraphSnapshot`. Edges with `archived_at` set are excluded.

---

## 7. Exploration Sessions

Aevron's live thinking partner for deep engagement with an idea.

```mermaid
flowchart TD
  A[User starts session from idea] --> B[POST /api/exploration/sessions]
  B --> C[Streaming chat with Explorer]
  C --> D{User ends session?}
  D -->|Yes| E[POST /api/exploration/sessions/id/end]
  E --> F[Explorer extraction]
  F --> G[Apply graph mutations]
  G --> H[Tagger on new ideas]
```

**User steps:**
1. From an idea card or exploration home, start a session.
2. Chat with Aevron (Explorer agent) — streaming responses.
3. Explorer challenges thinking, surfaces graph connections, optionally searches the web.
4. End session when done.
5. System extracts durable insights: new ideas, position updates, strengthened edges, session thesis.

**Explorer identity:** Thinking partner, not assistant. Does not conclude for the user.

**Session feedback:** User can mark session as "moved my thinking" via feedback control. Signal feeds thinker model.

---

## 8. Synthesis

Cross-cluster claim C across 4–15 strongly connected captures — a thought the thinker did not write, keepable and killable.

**Trigger paths:**
- Orchestrator detects strong cluster (5+ ideas, avg edge strength ≥ 0.5) during capture routing
- Manual invocation via `scripts/synth-manual.ts`

**User experience:**
1. Navigate to `/synthesis`.
2. View what follows, would-be-wrong-if, and the captures it stands on.
3. Keep or kill. Keep can update the thread live claim. Kill is not re-surfaced.

Synthesis has a 24-hour cooldown per cluster hash to avoid duplicate runs.

---

## 9. Meridian (Develop / Explore Bridges)

For ideas in `held` status (reflective, closed-position, or distress-gated captures):

| Action | Path | Output |
|--------|------|--------|
| **Develop it** | `POST /api/meridian` with `path: develop` | `bridge_developments` — structured bridge output |
| **Explore with Aevron** | `POST /api/meridian` with `path: explore` | New exploration session seeded from idea |

Meridian uses thematic graph context and writer profile to produce bridge content without forcing premature development.

---

## 10. Memory Import

Import historical thinking from other AI tools.

```mermaid
flowchart LR
  A[Upload export file] --> B[POST /api/import]
  B --> C[Importer agent scores candidates]
  C --> D[User reviews candidates]
  D --> E[POST /api/import/approve]
  E --> F[Approved ideas enter graph]
```

**Supported sources:**
- ChatGPT JSON export
- Claude JSON export
- Plain text / Markdown

**User steps:**
1. Go to Settings → Import. `/onboarding/import` is optional leftover, not a first-session step.
2. Upload export file.
3. Review scored idea candidates.
4. Approve selected candidates.
5. All approved ideas enter the graph. At most **5 high-potential** ideas in that approve request run the capture pipeline immediately; the rest mint as `SILENT` so a large dump does not bury day one.

---

## 11. Feedback & Learning Loop

```mermaid
flowchart LR
  U[User feedback] --> BE[behavioral_events]
  U --> EF[explicit feedback]
  BE --> WM[Thinker Model — daily (~2d per user)]
  EF --> WM
  WM --> CM[cognitive_map]
  CM --> A[All brain agents]
  EF -->|negative dev| D[Developer re-run]
```

| Signal | How | Effect |
|--------|-----|--------|
| Development thumbs | Idea panel | Negative → Developer re-runs with rejection context |
| Connection feedback | Connection popover | Stored for thinker model |
| Synthesis surprise | Synthesis page | Writer model signal |
| Session moved | Exploration end | Writer model signal |
| Passive opens/ignores | Automatic tracking | 30-day lookback in thinker model |

**Feedback phases:** `learning` → `confident` (15 positive) → `recalibrating` (2 negatives while confident).

---

## 12. Idea Lifecycle

| Action | From | To | Mechanism |
|--------|------|-----|-----------|
| Archive | Dashboard / idea panel | `/archive` | Sets dormant status |
| Delete | Dashboard / idea panel | `/deleted` | Soft delete with pending-delete grace period |
| Restore | `/deleted` | Dashboard | Clears delete flag |
| Hard purge | Cron | Permanent removal | `purgeExpiredPendingIdeas` after grace period |

---

## 13. Settings & Profile

**Route:** `/settings`

| Section | What user manages |
|---------|-------------------|
| Writer profile | Persona, domain, depth, evidence, audience |
| Writing samples | Add/remove samples; triggers style re-analysis |
| Preferences | Output type, thinking phase, founder context |
| Import | Memory import from external AI tools |
| Onboarding replay | Re-run intro overlay |

Changes to voice samples trigger `analyze-expression-style` Edge Function.

---

## 14. Scheduled Background Workflows

### Daily brain jobs (UTC)

```
pg_cron 00:00 → POST /api/agents/connector     (graph sweep — flagged users)
pg_cron 01:00 → POST /api/agents/synthesiser   (hidden theses)
pg_cron 02:00 → Edge linguistic-extractor      → linguistic_profile
pg_cron 03:00 → Edge thinker-model-synthesiser  → cognitive_map (+ 2-day per-user skip)
```

Catches ideas that missed real-time processing (URL captures, failed inline connector runs). **Developer is not scheduled** — developments come from capture-time orchestrator routing.

Synthesiser also runs after capture when the orchestrator triggers it (non-blocking).

### Email (cron-triggered)

Same auth as other cron routes: `POST` with header `x-cron-secret: $CRON_SECRET`. There is no `vercel.json` schedule — invoke these the same way as weekly-digest (manual, external scheduler, or pg_cron `net.http_post`). Hourly is the intended cadence for the day-2 window.

- Weekly digest — `POST /api/cron/weekly-digest` — summary of developments and graph activity (`idea_progressions` only; quiet new users never qualify)
- First-session nudge — `POST /api/cron/first-session-nudge` — `auth.users.created_at` 20–36 hours ago. Confirmed + no later-day visit + (0 live ideas or all ideas within 2h of signup), or unconfirmed with pending thoughts. Founder-voiced (from `Rohan from Aevronlabs <explorer@aevron.co>`, reply-to Rohan’s Gmail). Idempotent via `user_profiles.first_session_nudge_sent_at`. Not `dormant_thinker`. Dry-run: `POST ...?dry=1`.
- Re-engagement — nudge for inactive users

---

## 15. Returning User Flow

1. User logs in after absence.
2. `trackVisit` records visit timestamp.
3. Dashboard shows "since last visit" banner with new developments, connections, contradictions.
4. `ReturningUserInterstitial` may appear on marketing site for logged-in users visiting `aevron.co`.

---

## Workflow Quick Reference

| User goal | Primary route | Key action/API |
|-----------|---------------|----------------|
| Capture a thought | `/dashboard` | `captureIdea` |
| See connections | `/graph` | Bootstrap + graph view |
| Deep thinking session | `/exploration` | Exploration session APIs |
| Review AI development | `/dashboard` | Idea panel |
| Import old notes | `/settings` | Import APIs |
| Configure preferences | `/settings` | `saveAllSettings` |
| Find hidden patterns | `/synthesis` | Synthesiser (auto or manual) |
| Develop a held idea | Idea card | `POST /api/meridian` |
| Give feedback | Idea panel | Feedback APIs |

---

