# Agents Registry

Complete reference for all AI agents in Aevron: roles, triggers, models, orchestration, data flow, and feedback loops.

**Related docs:**
- `docs/agent-pipeline.md` — Tagger → Connector → Developer stage detail
- `docs/architecture.md` — Product-level system overview
- `docs/operations.md` — Cron setup and environment variables
- `docs/data-model.md` — Schema and table reference
- `lib/agents/contracts.ts` — Canonical thresholds, versions, validators

---

## Executive summary

Aevron has **no single orchestrator service**. Agents are wired through **server actions**, **cron-authenticated API routes**, **pg_cron**, and **Supabase Edge Functions**.

| Layer | Agents | Purpose |
|-------|--------|---------|
| **Brain pipeline** | Tagger, Connector, Developer, Synthesiser | Map the corpus (type or silent); generate developments; name C |
| **Exploration** | Explorer, extraction, helpers | Live thinking partner + session → graph mutations |
| **Thinker model** | Linguistic extractor, Thinker Model synthesiser | Daily understanding of how the user thinks (~2-day map refresh) |
| **Onboarding** | Analyze expression style | Initial `style_fingerprint` from optional voice samples |

**Counts:**
- **4** versioned brain agents (`KNOWN_AGENT_VERSIONS` in `lib/agents/contracts.ts`)
- **10** distinct agent roles total (including exploration helpers and Edge functions)

---

## High-level architecture

```mermaid
flowchart TB
  subgraph user [User]
    CAP[Capture idea]
    EXP[Exploration session]
    FB[Thumbs / feedback]
  end

  subgraph realtime [Real-time path]
    EMB[OpenAI embedding]
    T[Tagger]
    C[Connector]
    D[Developer]
    CAP --> EMB --> T --> C --> D
  end

  subgraph cronDaily [Daily UTC]
    PG1[pg_cron]
    API_C["/api/agents/connector 00:00"]
    API_S["/api/agents/synthesiser 01:00"]
    LING[linguistic-extractor 02:00]
    WM[thinker-model-synthesiser 03:00]
    PG1 --> API_C
    PG1 --> API_S
    PG1 --> LING
    PG1 --> WM
  end

  subgraph explore [Exploration]
    MSG[POST messages]
    AEV[Explorer stream]
    END[POST end]
    EXT[Extraction + Tagger on new ideas]
    MSG --> AEV
    END --> EXT
  end

  subgraph memory [Shared thinker context]
    CM[cognitive_map]
    LP[linguistic_profile]
    WM --> CM
    LING --> LP
    CM --> C
    CM --> D
    CM --> AEV
    LP --> C
    LP --> D
  end

  FB --> WM
```

### Technology stack

| Layer | Technology |
|-------|------------|
| Web app | Next.js App Router — UI, server actions, API routes |
| Database | Supabase Postgres + RLS |
| Semantic search | OpenAI `text-embedding-3-small` + pgvector RPC `find_similar_ideas` |
| Reasoning agents | Anthropic Claude (mostly `claude-sonnet-4-6`) |
| Scheduling | `pg_cron` → Edge Functions or direct HTTP to app routes |

### Design principles

1. **No central orchestrator** — Sequencing lives in capture `after()`, daily pg_cron, and orchestrator routing.
2. **Tagger is cheap; Connector is selective** — Wide semantic net, then LLM quality gate.
3. **Hypotheses, not conclusions** — Agents surface and question; they do not conclude on the user's behalf.
4. **Writer model is read-mostly for brain agents** — Rebuilt daily (effective ~every 2 days per user); real-time agents consume `cognitive_map` + `linguistic_profile`.
5. **No dedicated job queue** — Work runs inline (`after()`), via HTTP cron, or fire-and-forget feedback reruns.
6. **Rejections are valuable** — Explicit and passive feedback feed the thinker model and can re-trigger Developer.
7. **Domain expertise + peer capabilities** — Output agents (including Signal and Synthesiser) and Explorer resolve a capture-conditioned specialist stance, inject domain expertise packs, and apply peer capability modules (`shared`, `finance`, `football_coaching`, `food_fb`, `research_methods`, `startup_saas`) via `prepareAgentDomainContext`. Composition lens is voice only. IdeaPanel shows “Analysed as: …” / “Signalled as: …” from progression `input_context`. Explorer free sessions and Synthesiser clusters use ephemeral resolve (no `ideas.specialist_stance` write); Synthesiser persists cluster stance on `syntheses.specialist_stance`. Toggle with `DOMAIN_EXPERTISE_V1=0` (default ON). Soft-fail: prep errors never abort the agent. Ops runbook: `docs/domain-expertise-ops.md`.

---

## Agent inventory

| # | Agent | Version ID | LLM? | Primary location |
|---|--------|------------|------|------------------|
| 1 | Tagger | `tagger_v1` | No (embeddings + RPC) | `app/agents/tagger.ts` |
| 2 | Connector | `connector_v1` | Yes | `app/agents/connector.ts` |
| 3 | Developer | `developer_v1` | Yes | `app/agents/developer.ts` |
| 4 | Synthesiser | `synthesiser_v1` | Yes | `app/agents/synthesiser.ts` |
| 5 | Explorer (AEVRON) | — | Yes (streaming) | `app/agents/explorer.ts` |
| 6 | Explorer extraction | — | Yes | `app/agents/explorer-extraction.ts` |
| 7 | Explorer helpers | Sub-steps | Mixed | `explorer-retrieval.ts`, `explorer-search.ts`, `explorer-patterns.ts`, `explorer-state.ts` |
| 8 | Linguistic extractor | Edge | Yes | `supabase/functions/linguistic-extractor/` |
| 9 | Thinker Model synthesiser | Edge | Yes (2 passes) | `supabase/functions/thinker-model-synthesiser/` |
| 10 | Analyze writing style | Edge | Yes | `supabase/functions/analyze-expression-style/` |

**Not an agent:** `purgeExpiredPendingIdeas` (`lib/agents/purge-expired-ideas.ts`) — runs at the start of the connector cron route.

---

## Canonical contracts

Defined in `lib/agents/contracts.ts`:

| Constant | Value | Used by |
|----------|-------|---------|
| `AGENT_VERSION_TAGGER` | `tagger_v1` | Tagger |
| `AGENT_VERSION_CONNECTOR` | `connector_v1` | Connector |
| `AGENT_VERSION_DEVELOPER` | `developer_v1` | Developer |
| `AGENT_VERSION_SYNTHESISER` | `synthesiser_v1` | Synthesiser |
| `SYNTHESISER_MIN_CLUSTER_SIZE` | 4 | Synthesiser clustering |
| `SYNTHESISER_MAX_CLUSTER_SIZE` | 15 | Split by primary theme |
| `SYNTHESISER_STRONG_EDGE_THRESHOLD` | 0.5 | Cluster adjacency |
| `SYNTHESISER_CONFIDENCE_GATE` | 0.6 | Persist complete synthesis |
| `CONNECTOR_ARCHIVE_THRESHOLD` | 0.25 | Connector sweep archive gate |
| `DEVELOPER_MIN_CONNECTIONS` | 3 | Developer eligibility |
| `MODEL_CONNECTOR` | `claude-sonnet-4-6` | Connector |
| `MODEL_DEVELOPER` | `claude-sonnet-4-6` | Developer |
| `MODEL_SYNTHESISER` | `claude-sonnet-4-6` | Synthesiser |

**Capture → Developer gates** (from `app/actions/ideas.ts`):
- Any edge with `insight_score >= 0.55`, **or**
- Connector run `avg_strength >= 0.4`

**Cognitive injection gate:** `model_confidence >= 0.5` (`lib/agents/cognitive-map-context.ts`)

---

## Layer 1: Brain pipeline

The core loop: capture → embed → tag → connect → develop. See also `docs/agent-pipeline.md`.

### Idea status pipeline

```
raw → tagging/tagged → connecting → connected → developed
                                              ↘ published, dormant
```

Agents stamp `last_agent_run` and `agent_version` on ideas they process.

---

### 1. Tagger (`tagger_v1`)

**Purpose:** Cast a wide semantic net — find up to 5 similar ideas and create base `similar` edges. The Connector is the quality gate.

**Philosophy:** High recall; Connector decides what survives.

| | |
|---|---|
| **Input** | `ideaId`, embedding vector, `userId` |
| **Output** | Upserted `knowledge_graph_edges`; idea → `tagged` + `agent_version` |
| **Model** | OpenAI `text-embedding-3-small` |
| **RPC** | `find_similar_ideas` (`match_count=5`, min similarity ~0.3) |

**Behavior:**
- Clamps similarity into `[0, 1]` for `strength_score`
- If no similar ideas found, idea still moves to `tagged`

**Triggers:**
- `captureIdea` → `tagIdea()` in `after()`
- Explorer extraction on new ideas
- Manual scripts

**File:** `app/agents/tagger.ts` — `runTagger()`, `tagIdea()`

---

### 2. Connector (`connector_v1`)

**Purpose:** Rescore tagger edges, generate insight text, detect contradictions, derive themes. Archive weak edges. Move ideas to `connected`.

**Philosophy:** “Connection finder, not connection maker” — sceptical, insight-driven.

| | |
|---|---|
| **Input** | User's ideas + edges; optional target `ideaId` |
| **Output** | Enriched edges, archived weak edges, idea `connected`, notifications, `writer_profiles` |
| **Model (prod)** | `claude-sonnet-4-6` |
| **Concurrency** | Batches of 5 parallel LLM calls, 1.2s between batches |

**Per-edge LLM JSON contract:**
```json
{
  "connection_score": 0.0–1.0,
  "insight": "string",
  "insight_score": 0.0–1.0,
  "contradiction": boolean,
  "contradiction_reason": "string | null — why it exists + graph impact when contradiction is true",
  "themes": ["string"]
}
```

Parsed via `parseConnectorAnalysis()` in `lib/agents/contracts.ts`.

**Post edge loop:**
- Merge themes onto ideas; set `connected` (unless terminal status)
- Write contradiction notifications (message prefers `contradiction_reason`)
- Update `writer_profiles` aggregate metrics
- Dormancy/reactivation logic on full sweeps

**Thresholds:**
- Strong insight: `insight_score >= 0.55`
- Archive: `connection_score < 0.4` in implementation (contracts say `0.25`)

**Triggers:**
- Capture: targeted `runConnector(userId, ideaId)`
- Cron: daily flagged-user sweep via `/api/agents/connector`
- Manual: `scripts/sweep-manual.ts`

**Injected context:** `cognitive_map` + `linguistic_profile` via `lib/agents/cognitive-map-context.ts`

**File:** `app/agents/connector.ts` — `runConnector()`

---

### 3. Developer (`developer_v1`)

**Purpose:** Turn well-connected ideas into structured **developments** — angles, opening paragraph, and questions for the user to explore.

**Philosophy:** Development from graph insights, not generic content.

| | |
|---|---|
| **Eligibility** | Status `connected`; ≥ 3 incident graph edges |
| **Model** | `claude-sonnet-4-6` (`MODEL_DEVELOPER`) |
| **Output table** | `developments` (versioned rows) |

**LLM output contract:**
- `suggested_angles`: ≥ 3 segments (blank-line separated)
- `opening_paragraph`: non-empty
- `questions_to_explore`: exactly 5 items

Validated by `validateDevelopmentHandoff()` in contracts.

**Persistence:**
- Prior latest row → `is_latest=false`
- New row with incremented `version_number`, `is_latest=true`
- Idea → `developed`
- Notification: `new_development` or `new_version`

**Triggers:**
- Capture: orchestrator routes to `runDeveloper` (default generative path)
- `ensureDeveloperAfterCapture` on immediate capture pipeline when no development exists
- Negative development feedback → re-run with rejection context
- Manual: `scripts/dev-manual.ts` or `POST /api/agents/developer` with `{ idea_id }`

**Not scheduled on cron** (removed from production).

**File:** `app/agents/developer.ts` — `runDeveloper()`

---

### 4. Synthesiser (`synthesiser_v1`)

**Purpose:** Name a **new thought C** across clusters of 4–15 connected captures (strong edges ≥ 0.5) — entailed by their words, not written by them. Persist to `syntheses`. User keep/kill decides whether it survives.

| | |
|---|---|
| **Model** | `claude-sonnet-4-6` (`MODEL_SYNTHESISER`) |
| **Clustering** | Connected components on edges ≥ 0.5; split by theme if > 15 ideas |
| **Gate** | Persist “complete” synthesis only if `confidence >= 0.6` |
| **Domain expertise** | Per-cluster ephemeral stance via `prepareSynthesiserClusterDomainContext` — primary = shared connective domain; secondary = other domains present. Persists on `syntheses.specialist_stance` (never writes `ideas.specialist_stance`). |

**Triggers:**
- Daily cron: `POST /api/agents/synthesiser` (`run-brain-synthesiser`, 01:00 UTC)
- Capture: orchestrator fires `runSynthesiser` non-blocking when cluster criteria met
- Manual: `scripts/synth-manual.ts`

**File:** `app/agents/synthesiser.ts` — `runSynthesiser()`

---

## Layer 2: Exploration

Live thinking partner tied to `exploration_sessions`.

---

### 5. Explorer (AEVRON)

**Purpose:** Real-time reasoning partner — challenges thinking, surfaces graph connections, optional web search.

**Identity:** “Thinking partner, not assistant” — does not conclude for the user.

| | |
|---|---|
| **Model** | `claude-sonnet-4-6`, max 2000 tokens, streaming |
| **API** | `POST /api/exploration/sessions/[id]/messages` |

**Per-turn flow:**
1. Load static context (`app/agents/explorer-context.ts`): profile, graph snapshot, syntheses, developments, cognitive map
2. **Parallel:** retrieval (embed + RPC) + search-if-warranted (Haiku, 3-turn cooldown)
3. Pattern detection: topic circling, contradictions vs graph
4. Resolve specialist stance + inject domain expertise / peer capabilities (cached on session after first turn; free sessions ephemeral)
5. Stream reply; parse hidden `<state_delta>` JSON
6. Every 10 turns: compress old transcript (Sonnet)

**File:** `app/agents/explorer.ts`

---

### 6. Explorer extraction

**Purpose:** When a session ends, extract durable graph mutations from the full transcript.

**Extracts:** New ideas, position updates, contradiction resolutions, strengthened edges, `session_thesis`, pattern notes.

**Pipeline:**
```
POST /api/exploration/sessions/[id]/end
  → runExtraction()
  → applyExtractionToGraph()
  → runTagger() on each new idea (no auto-connector)
```

**File:** `app/agents/explorer-extraction.ts`

---

### 7. Explorer helpers

| Helper | File | Role | Model |
|--------|------|------|-------|
| Retrieval | `explorer-retrieval.ts` | Embed message, RPC similar ideas | OpenAI embed |
| Search | `explorer-search.ts` | Classify need, query, fetch | Haiku |
| Patterns | `explorer-patterns.ts` | Topic circling, contradiction checks | — |
| State | `explorer-state.ts` | Compress transcript every 10 turns | Sonnet |

`COMPRESSION_INTERVAL = 10` in `explorer-state.ts`.

---

## Layer 3: Writer model

Daily agents that build a persistent model of how the user thinks and writes. Output is consumed by brain and exploration agents via `lib/agents/cognitive-map-context.ts`.

---

### 8. Linguistic extractor (Edge)

**Purpose:** Analyze the thinker's own captures (+ weak prior from `style_fingerprint`) → `user_profiles.linguistic_profile`.

**Fields (each with confidence):** reasoning pattern, vocabulary signature, metaphor domains, argument structure, epistemic stance, etc.

| | |
|---|---|
| **Schedule** | Daily 02:00 UTC (`linguistic-extractor-daily`) |
| **Model** | `claude-sonnet-4-6` |
| **Migration** | `052_daily_cron_production.sql` (supersedes `029`) |

**File:** `supabase/functions/linguistic-extractor/index.ts`

---

### 9. Thinker Model synthesiser (Edge)

**Purpose:** Background “understanding agent” — builds the thinker model other agents read.

| Pass | Output column | Injected into agents? |
|------|---------------|------------------------|
| **Pass 1** | `cognitive_map` | Yes (confidence-gated) |
| **Pass 2** | `thought_evolution` | No — collection only (migration 028) |

**`cognitive_map` fields:**
- `thinking_style`, `reasoning_direction`, `epistemic_stance`
- `active_frontier`, `settled_territory`
- `core_resistances`, `generative_triggers`, `dead_zones`
- `model_confidence`, `last_synthesised`

**Inputs:** Ideas, exploration sessions, `behavioral_events` (30-day), feedback columns (migration 030), contradictions.

**Outputs:** Updates `user_profiles`; appends `cognitive_map_history` snapshots.

**Recalibration:** When `feedback_phase === 'confident'` and enough negative signal → `recalibrating` → rebuild map.

| | |
|---|---|
| **Schedule** | Daily 03:00 UTC (`thinker-model-synthesiser-daily`; 2-day per-user skip in Edge fn) |
| **Proxy route** | `POST /api/thinker-model/synthesise` |
| **Migrations** | `028_writer_model_profile_columns.sql`, `052_daily_cron_production.sql` |

**File:** `supabase/functions/thinker-model-synthesiser/index.ts`

---

### 10. Analyze writing style (Edge)

**Purpose:** Onboarding — analyze `expression_samples` → `style_fingerprint` on `user_profiles`.

**Trigger:** `supabase.functions.invoke` from `app/actions/profile.ts` when samples are saved.

**Feeds:** Weak prior for linguistic extractor.

**File:** `supabase/functions/analyze-expression-style/index.ts`

---

## Shared thinker context

`lib/agents/cognitive-map-context.ts` provides injection for Connector, Developer, Synthesiser, and Explorer.

### Global constraints

```
CRITICAL CONSTRAINTS:
Never tell the thinker what to think or what conclusion to reach.
Surface, connect, question, develop — never conclude on their behalf.
Outputs are hypotheses, not conclusions to defend.
Only apply cognitive profile fields where confidence exceeds 0.5.
```

### API

| Function | Purpose |
|----------|---------|
| `fetchThinkerContext()` | Load `cognitive_map` + `linguistic_profile` from `user_profiles` |
| `buildCognitiveMapInjection()` | Format Pass 1 map for prompts |
| `buildLanguageInjection()` | Format linguistic profile for prompts |
| Per-agent constants | `CONNECTOR_*`, `DEVELOPER_*`, `SYNTHESISER_*`, `EXPLORATION_*` instructions |

Explorer static context is assembled in `app/agents/explorer-context.ts`.

---

## Orchestration and triggers

### Real-time capture

```
User captures idea
  → insert (status: raw)
  → after(): embed → tagger → connector (targeted)
  → orchestrator → output agent (developer, executor, validator, …)
  → revalidate /dashboard, /graph
```

Entry: `app/actions/ideas.ts` — `captureIdea()`

Embedding/tagging failures are logged; capture still returns success after insert.

**URL capture** (`app/api/capture/url/route.ts`): extraction + tagging only — connector on next **daily** sweep; developer via orchestrator only on non-URL capture paths.

---

### Scheduled daily jobs (UTC)

| Job | Schedule | Target |
|-----|----------|--------|
| `run-brain-connector` | `0 0 * * *` | `POST /api/agents/connector` |
| `run-brain-synthesiser` | `0 1 * * *` | `POST /api/agents/synthesiser` |
| `linguistic-extractor-daily` | `0 2 * * *` | Edge `linguistic-extractor` |
| `thinker-model-synthesiser-daily` | `0 3 * * *` | Edge `thinker-model-synthesiser` |

Configured in `supabase/migrations/052_daily_cron_production.sql`. Developer is **not** scheduled.

**Auth:** `x-cron-secret` header / `CRON_SECRET` env (`lib/agents/cron-auth.ts`)

**Synthesiser** also runs after capture when the orchestrator triggers `runSynthesiser` (non-blocking).

---

### Manual / scripts

| Script | Agent |
|--------|-------|
| `scripts/synth-manual.ts` | Synthesiser |
| `scripts/sweep-manual.ts` | Connector |
| `scripts/dev-manual.ts` | Developer |
| `scripts/agent-audit.ts` | Contract audit |
| `scripts/verify-agent-contracts.ts` | Validator checks |
| `scripts/test-agent2.ts`, `scripts/test-agent3.ts` | Connector/Developer tests |

---

## Communication patterns

### Sequential pipelines

1. **Capture:** embed → tagger → connector → orchestrator → output agent
2. **Cron (daily):** connector sweep → synthesiser → linguistic extractor → thinker model
3. **Session end:** extraction → apply to graph → tagger on new ideas

### Parallelism

- Connector cron: per-user `runConnector` in `Promise.all`
- Explorer turn: retrieval + search in `Promise.all`
- Connector edges: batches of 5 parallel LLM calls

### Feedback loops

```mermaid
flowchart LR
  U[User] --> BE[behavioral_events]
  U --> FB[explicit feedback]
  BE --> WM[thinker-model-synthesiser]
  FB --> WM
  WM --> CM[cognitive_map]
  CM --> C[Connector]
  CM --> D[Developer]
  CM --> E[Explorer]
  FB -->|negative dev| D
```

---

## Feedback and learning (migration 030)

`supabase/migrations/030_agent_feedback.sql` enables adaptive learning.

| Surface | Columns | Downstream effect |
|---------|---------|-------------------|
| `developments` | `feedback`, `feedback_reason`, `feedback_given_at` | Negative → re-run Developer with rejection context |
| `knowledge_graph_edges` | `feedback`, `feedback_given_at`, `origin`, `user_archived`, `user_pinned`, `exclude_from_agents`, `insight_locked`, `dismiss_reason` | Dismiss archives + priors; pin/form/exclude/edit teach Connector + thinker |
| `syntheses` | `surprise_reaction`, `surprise_given_at` | Writer model signal |
| `exploration_sessions` | `session_moved`, `session_moved_given_at` | Writer model signal |
| `user_profiles` | `development_feedback_yes_count`, `feedback_active`, `feedback_phase`, `connection_priors` | Dev phases + connection taste (aggressiveness, theme blocks/boosts, recalibrating) |
| `connection_agency_events` | append-only agency log | Thinker synthesis + audit |
| `cognitive_map_history` | snapshot per Pass 1 | Drift / audit trail |

**Feedback phases** (`feedback_phase` on `user_profiles` — developments):
- `learning` — default; collecting signals
- `confident` — after 15 positive development feedbacks; pauses prompts
- `recalibrating` — after two negatives 14 days apart while confident; thinker model rebuilds map

**Connection taste phases** (derived from `connection_priors`, not a separate column):
- `learning` — default
- `confident` — enough form/pin/helpful boosts while aggressiveness recovered
- `recalibrating` — dismiss cluster; Connector stays pickier for a few days (UI banner)

**Passive signals** (`027_behavioral_events.sql`, `lib/behavioral-events.ts`):

| Event | Meaning |
|-------|---------|
| `opened_development` | User opened a development |
| `ignored_development` | Development shown but not opened |
| `opened_connection` | User opened a connection |
| `ignored_connection` | Connection shown but not opened |
| `started_session` | Exploration session started |
| `confirmed_synthesis` | User confirmed a synthesis |
| `rejected_synthesis` | User rejected a synthesis |

Ingested by thinker-model-synthesiser (30-day lookback, deduped opens).

**API routes:**
- `POST /api/developments/feedback`
- `POST /api/connections/feedback`
- `POST /api/syntheses/feedback`
- `POST /api/exploration/sessions/[id]/moved`

---

## Database tables (agent touchpoints)

| Table | Agent usage |
|-------|-------------|
| `ideas` | Status pipeline, embeddings, `agent_version`, `last_agent_run`, `session_count` |
| `knowledge_graph_edges` | Tagger upsert; Connector enrich/archive; ownability flags; agency |
| `developments` | Developer output; feedback; `session_thesis` |
| `syntheses` | Synthesiser output; surprise feedback |
| `notifications` | Contradictions, new developments |
| `writer_profiles` | Connector aggregate metrics |
| `user_profiles` | `style_fingerprint`, `cognitive_map`, `linguistic_profile`, feedback phase |
| `exploration_sessions` | Explorer state; `session_moved` |
| `session_messages` | Turn history, state deltas, search metadata |
| `behavioral_events` | Passive writer-model signals |
| `cognitive_map_history` | Snapshots per synthesiser Pass 1 |

**RPC:** `find_similar_ideas` — Tagger, Explorer retrieval/patterns.

---

## API routes (agent-related)

| Route | Agent / role |
|-------|----------------|
| `POST /api/agents/connector` | Connector sweep + purge expired ideas |
| `POST /api/agents/synthesiser` | Synthesiser sweep (daily cron) |
| `POST /api/agents/developer` | Developer (`{ idea_id }` or manual — not cron) |
| `POST /api/thinker-model/synthesise` | Proxy to writer-model Edge Function |
| `POST /api/cron/purge-pending-ideas` | Hard-delete scheduled ideas |
| `POST /api/capture/ideas` | API capture (tagger → connector → orchestrator) |
| `POST /api/exploration/sessions` | Create session |
| `POST /api/exploration/sessions/[id]/messages` | Explorer turn (stream) |
| `POST /api/exploration/sessions/[id]/end` | Extraction pipeline |
| `POST /api/exploration/sessions/[id]/moved` | Session outcome feedback |
| `POST /api/developments/feedback` | Development thumbs + Developer rerun |
| `POST /api/connections/feedback` | Edge helpful / dismiss / restore (+ optional dismiss reason) |
| `POST /api/connections/form` | User-formed link |
| `POST /api/connections/pin` | Pin / unpin |
| `POST /api/connections/rewire` | Rewire semantic endpoint |
| `POST /api/connections/insight` | Edit + lock insight |
| `POST /api/connections/exclude` | Exclude / include from agents |
| `GET /api/connections/dismissed` | Dismissed list for restore UI |
| `GET /api/connections/status` | Connection taste phase + priors summary |
| `POST /api/syntheses/feedback` | Synthesis surprise reaction |

---

## Migrations (agent-focused)

| Migration | Summary |
|-----------|---------|
| `002_embeddings.sql` | Vectors + `find_similar_ideas` |
| `004_phase3_schema.sql` | Core graph / developments |
| `005_pg_cron.sql` | Legacy `run-brain-agents` (superseded by `052`) |
| `006_agent_tracking.sql` | `last_agent_run`, `agent_version`, `archived_at` |
| `012_ideas_status_pipeline.sql` | Status CHECK for pipeline |
| `013`, `017`, `018` | Legacy 6h schedules (superseded by `052`) |
| `029`, `032` | Legacy weekly writer-model jobs (superseded by `052`) |
| `052_daily_cron_production.sql` | **Production** daily cron jobs |
| `020_dormant_status_reactivation_type.sql` | `dormant`, `connecting`, etc. |
| `022_syntheses.sql` | Synthesiser table |
| `024_exploration_sessions.sql` | Sessions + messages |
| `026_bootstrap_scale_indexes.sql` | Scale indexes |
| `027_behavioral_events.sql` | Passive writer signals |
| `028_writer_model_profile_columns.sql` | `cognitive_map`, `thought_evolution`, `linguistic_profile` |
| `030_agent_feedback.sql` | Feedback columns, `cognitive_map_history`, RLS |

---

## File index

```
app/agents/
  tagger.ts
  connector.ts
  developer.ts
  synthesiser.ts
  explorer.ts
  explorer-extraction.ts
  explorer-context.ts
  explorer-retrieval.ts
  explorer-search.ts
  explorer-patterns.ts
  explorer-state.ts
  explorer-types.ts

lib/agents/
  contracts.ts
  cognitive-map-context.ts
  cron-auth.ts
  purge-expired-ideas.ts

app/api/agents/
  connector/route.ts
  developer/route.ts

supabase/functions/
  run-connector/
  linguistic-extractor/
  thinker-model-synthesiser/
  analyze-expression-style/

scripts/
  agent-audit.ts
  synth-manual.ts
  sweep-manual.ts
  dev-manual.ts
  verify-agent-contracts.ts
```

---

## Known gaps and operational notes

1. **Synthesiser** is implemented but not on any cron or capture path — manual only (`scripts/synth-manual.ts`).
2. **Connector model drift:** contracts say Opus; production uses Sonnet.
3. **Archive threshold drift:** contracts `0.25` vs implementation `0.4`.
4. **URL capture** does not trigger connector immediately — daily sweep only; no scheduled developer.
5. **Extraction new ideas** get Tagger only — no automatic Connector.
6. **`thought_evolution`** (Pass 2) is stored but not injected into agents yet.
7. Root **`AGENTS.md`** is Cursor/Next.js guidance for the repo — not this AI agent registry.

---

## Changelog

| Date | Change |
|------|--------|
| 2026-05-22 | Initial agents registry document |
