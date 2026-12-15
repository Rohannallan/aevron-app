# Agentic Pipeline

> **Last updated:** June 2026  
> **Related:** [Architecture](./architecture.md) · [Agents Registry](./agents-registry.md) · [Agent Pipeline (legacy stage detail)](./agent-pipeline.md)

This document describes Aevron's multi-agent AI pipeline: how agents are organized, how they communicate, how captures are routed, and how the system learns over time.

---

## Design Principles

1. **No central job queue** — Work runs inline (`after()`), via HTTP cron, or fire-and-forget feedback reruns.
2. **Tagger is cheap; Connector is selective** — Embeddings cast a wide net; the Connector LLM is the quality gate.
3. **Hypotheses, not conclusions** — Agents surface, connect, and question. They never conclude on the user's behalf.
4. **Orchestrator routes by intent** — After Connector classifies a capture, the Orchestrator dispatches to the right specialist.
5. **Writer model is read-mostly** — Rebuilt daily (effective ~every 2 days per user); real-time agents consume `cognitive_map` + `linguistic_profile`.
6. **Rejections are valuable** — Explicit and passive feedback feed the thinker model and can re-trigger agents.
7. **Domain expertise is mandatory** — Output agents (including Signal and Synthesiser) and Explorer resolve a capture-conditioned specialist stance (`lib/agents/specialist-role`) and inject domain methods (`lib/agents/domain-expertise`) plus **peer capability modules** (`lib/agents/capabilities`: shared + finance/coaching/F&B/research/startup_saas) via `prepareAgentDomainContext`. Composition lens is voice/register only. Taxonomy lives in `specialist_roles` and grows as new domains are encountered. Explorer free sessions and Synthesiser clusters resolve ephemerally (no idea stance cache write). Synthesiser primary = shared connective domain of the cluster; secondary roles for other domains present. Gate with `DOMAIN_EXPERTISE_V1=0` to disable.
8. **Tier 3 freshness** — Analyst/Validator/Advisor/Explainer/Executor force web retrieval when Connector sets `requires_external` or the capture looks like filings/earnings. Finance/filings captures use a **structured checklist extract** (buyback auth vs executed, customer concentration, commitments, etc.) before analysis. Analyst finance outputs include `key_claims` with evidence categories.

---

## Pipeline Overview

```mermaid
flowchart TB
  subgraph layer0 [Layer 0 — Structural]
    DEC[Decomposer]
  end

  subgraph layer1 [Layer 1 — Graph Building]
    EMB[OpenAI Embedding]
    TAG[Tagger]
    CON[Connector]
    IMP[Implication Engine]
  end

  subgraph layer2 [Layer 2 — Orchestration]
    ORC[Orchestrator]
    MER[Meridian]
  end

  subgraph layer3 [Layer 3 — Output Agents]
    DEV[Developer]
    VAL[Validator]
    ADV[Advisor]
    ANA[Analyst]
    EXP[Explainer]
    EXE[Executor]
    SIG[Signal]
    SYN[Synthesiser]
  end

  subgraph layer4 [Layer 4 — Exploration]
    AEV[Explorer]
    EXT[Explorer Extraction]
  end

  subgraph layer5 [Layer 5 — Thinker Model]
    LING[Linguistic Extractor]
    WM[Thinker Model Synthesiser]
    STY[Analyze Writing Style]
  end

  subgraph layer6 [Layer 6 — Import]
    IMP2[Importer]
  end

  CAP[Capture] --> DEC
  DEC --> EMB --> TAG --> CON
  CON --> IMP
  CON --> ORC
  ORC --> DEV & VAL & ADV & ANA & EXP & EXE & SIG & SYN
  ORC -->|held| MER
  ORC -->|distress| HELD[Held status]
  AEV --> EXT --> TAG
  WM --> CON & DEV & AEV
  LING --> CON & DEV
```

---

## Layer 0: Structural Preprocessing

### Decomposer

| | |
|---|---|
| **File** | `app/agents/decomposer.ts` |
| **Model** | `claude-sonnet-4-6` |
| **Trigger** | Every form capture and project capture |

**Purpose:** Classify capture structure before graph building.

| Case type | Behavior |
|-----------|----------|
| `single` | One idea, standard pipeline |
| `parent-child` | Parent idea + decomposed child ideas; graph-builds all, orchestrates parent |
| `independent` | Multiple unrelated ideas from one capture; each gets full pipeline |

Also classifies capture metadata used by Connector: `captureType`, intent flags (`requiresValidation`, `requiresAnalysis`, etc.), and `activePersona`.

---

## Layer 1: Graph Building (Brain Pipeline)

### Tagger (`tagger_v1`)

| | |
|---|---|
| **File** | `app/agents/tagger.ts` |
| **Model** | OpenAI `text-embedding-3-small` (no LLM) |
| **Version** | `tagger_v1` |

**Input:** `ideaId`, embedding vector, `userId`  
**Output:** Up to 5 `similar` edges in `knowledge_graph_edges`; idea → `tagged`

**Behavior:**
- Calls RPC `find_similar_ideas` with `match_count=5`
- Clamps similarity to `[0, 1]` for `strength_score`
- If no similar ideas found, idea still moves to `tagged`

**Philosophy:** High recall. The Connector decides what survives.

### Connector (`connector_v1`)

| | |
|---|---|
| **File** | `app/agents/connector.ts` |
| **Model** | `claude-sonnet-4-6` |
| **Version** | `connector_v1` |
| **Concurrency** | Batches of 5 parallel LLM calls, 1.2s between batches |

**Purpose:** Rescore tagger edges, generate insights, detect contradictions, derive themes, classify intent/posture.

**Per-edge LLM output:**
```json
{
  "connection_score": 0.0,
  "insight": "string",
  "insight_score": 0.0,
  "contradiction": false,
  "contradiction_reason": null,
  "themes": ["string"]
}
```

**Post-processing:**
- Archives weak edges (`connection_score < 0.4`)
- Merges themes onto ideas
- Sets idea status to `connected`
- Writes contradiction notifications
- Updates `writer_profiles` aggregate metrics
- Produces `ConnectorCaptureMeta` for Orchestrator routing

**Injected context:** `cognitive_map` + `linguistic_profile` via `lib/agents/cognitive-map-context.ts`

### Implication Engine

| | |
|---|---|
| **File** | `app/agents/implication-engine.ts` |
| **Model** | `claude-haiku-4-5` |

Derives logical implications from closed-position captures. Runs when Connector detects position-bearing content.

---

## Layer 2: Orchestration

### Orchestrator

| | |
|---|---|
| **File** | `app/agents/orchestrator.ts` |
| **Trigger** | After Connector completes; 6s delay for intent override |

**Purpose:** Route each capture to the appropriate output agent based on Connector classification, capture metadata, and user intent override.

**Routing priority:**

1. **Intent override** (user-selected within 6s window) — highest priority
2. **Distress gate** — personal emotional distress → `held` status, no agent
3. **Classification flags** — in priority order:
   - `requiresAnalysis` → Analyst
   - `requiresExecution` → Executor
   - `requiresValidation` → Validator
   - `requiresRecommendation` → Advisor
   - `requiresExplanation` → Explainer
   - `isSignal` → Signal
4. **Intent/posture defaults:**
   - Closed + reflective → `held` (Meridian path)
   - Open + generative → Developer
   - Strong cluster detected → Synthesiser (with cooldown)

**Synthesis triggers when:**
- Cluster of 5+ ideas with avg edge strength ≥ 0.5
- New idea joined cluster OR focal strength delta ≥ 0.15
- No complete synthesis for cluster in last 24 hours

**Logging:** Every routing decision persisted to `orchestrator_logs`.

### Meridian

| | |
|---|---|
| **File** | `app/agents/meridian.ts` |
| **Model** | `claude-sonnet-4-6` |
| **Trigger** | User action on held ideas (`POST /api/meridian`) |

**Paths:**

| Path | Output | Destination |
|------|--------|-------------|
| `develop` | Bridge development | `bridge_developments` |
| `explore` | Exploration session | `exploration_sessions` |

Uses thematic graph neighbours and writer profile context. Does not force premature development of reflective captures.

---

## Layer 3: Specialized Output Agents

Each output agent writes to `idea_progressions` (structured per-agent output) and may also write to `developments` (Developer) or other tables.

| Agent | File | Trigger | Output |
|-------|------|---------|--------|
| **Developer** | `developer.ts` | Default generative; orchestrator fallback | Angles, opening paragraph, 5 questions → `developments` |
| **Validator** | `validator.ts` | `requiresValidation` | Viability verdict, risks, assumptions |
| **Advisor** | `advisor.ts` | `requiresRecommendation` | Recommendations with rationale |
| **Analyst** | `analyst.ts` | `requiresAnalysis` | Structured analysis report |
| **Explainer** | `explainer.ts` | `requiresExplanation` | Concept explanation tailored to user |
| **Executor** | `executor.ts` | `requiresExecution` | Action plans, GTM artifacts |
| **Signal** | `signal.ts` | `isSignal` | Pattern detection across graph |
| **Synthesiser** | `synthesiser.ts` | Strong clusters | Hidden thesis → `syntheses` (cluster homology stance on `specialist_stance`) |

### Developer eligibility

- Idea status must be `connected`
- ≥ 3 incident graph edges (`DEVELOPER_MIN_CONNECTIONS`)
- Quality gates: any edge with `insight_score >= 0.55` OR avg strength `>= 0.4`

### Developer output contract

- `suggested_angles`: ≥ 3 segments (blank-line separated)
- `opening_paragraph`: non-empty
- `questions_to_explore`: exactly 5 items

Validated by `validateDevelopmentHandoff()` in `lib/agents/contracts.ts`.

### Per-agent status tracking

Ideas track per-agent status columns (`developer_status`, `validator_status`, etc.) via `lib/agents/idea-agent-status.ts`. UI shows processing indicators during agent runs.

---

## Layer 4: Exploration

### Explorer (AEVRON)

| | |
|---|---|
| **File** | `app/agents/explorer.ts` |
| **Model** | `claude-sonnet-4-6`, streaming, max 2000 tokens |
| **API** | `POST /api/exploration/sessions/[id]/messages` |

**Identity:** Thinking partner, not assistant.

**Per-turn flow:**
1. Load static context (`explorer-context.ts`): profile, graph snapshot, syntheses, developments, cognitive map
2. **Parallel:** retrieval (embed + RPC) + search-if-warranted (Haiku, 3-turn cooldown)
3. Pattern detection: topic circling, contradictions vs graph
4. Stream reply; parse hidden `<state_delta>` JSON
5. Every 10 turns: compress old transcript (Sonnet)

### Explorer Extraction

| | |
|---|---|
| **File** | `app/agents/explorer-extraction.ts` |
| **Trigger** | `POST /api/exploration/sessions/[id]/end` |

**Extracts from transcript:**
- New ideas
- Position updates
- Contradiction resolutions
- Strengthened edges
- Session thesis
- Pattern notes

**Pipeline:** extraction → apply to graph → Tagger on new ideas (no auto-Connector).

### Explorer Helpers

| Helper | File | Role |
|--------|------|------|
| Retrieval | `explorer-retrieval.ts` | Embed message, RPC similar ideas |
| Search | `explorer-search.ts` | Classify need, query, fetch web results |
| Patterns | `explorer-patterns.ts` | Topic circling, contradiction checks |
| State | `explorer-state.ts` | Compress transcript every 10 turns |

---

## Layer 5: Thinker Model

Daily agents that build a persistent model of how the user thinks and writes.

### Analyze Writing Style (onboarding)

| | |
|---|---|
| **File** | `supabase/functions/analyze-expression-style/` |
| **Trigger** | Writing samples saved during onboarding or settings |

Analyzes samples → `style_fingerprint` on `user_profiles`. Feeds weak prior for linguistic extractor.

### Linguistic Extractor

| | |
|---|---|
| **File** | `supabase/functions/linguistic-extractor/` |
| **Schedule** | Daily 02:00 UTC (`linguistic-extractor-daily`) |
| **Model** | `claude-sonnet-4-6` |

Analyzes user's captures → `linguistic_profile` with confidence-scored fields:
- Reasoning pattern, vocabulary signature, metaphor domains
- Argument structure, epistemic stance

### Thinker Model Synthesiser

| | |
|---|---|
| **File** | `supabase/functions/thinker-model-synthesiser/` |
| **Schedule** | Daily 03:00 UTC (`thinker-model-synthesiser-daily`; skips users updated within 2 days) |
| **Model** | `claude-sonnet-4-6` (2 passes) |

| Pass | Output | Injected into agents? |
|------|--------|----------------------|
| Pass 1 | `cognitive_map` | Yes (confidence-gated ≥ 0.5) |
| Pass 2 | `thought_evolution` | No — collection only |

**`cognitive_map` fields:** thinking style, reasoning direction, epistemic stance, active frontier, settled territory, core resistances, generative triggers, dead zones, model confidence.

**Inputs:** Ideas, exploration sessions, `behavioral_events` (30-day), feedback columns, contradictions.

**Recalibration:** When `feedback_phase === 'confident'` and enough negative signal → `recalibrating` → rebuild map.

---

## Layer 6: Import

### Importer

| | |
|---|---|
| **File** | `app/agents/importer.ts` |
| **Model** | `claude-haiku-4-5` |
| **Trigger** | `POST /api/import` |

Parses ChatGPT/Claude JSON exports or plain text/markdown. Scores idea candidates for user review. Approved candidates enter standard capture flow.

---

## Shared Thinker Context

`lib/agents/cognitive-map-context.ts` injects thinker model into agent prompts.

**Global constraints (all agents):**
```
Never tell the thinker what to think or what conclusion to reach.
Surface, connect, question, develop — never conclude on their behalf.
Outputs are hypotheses, not conclusions to defend.
Only apply cognitive profile fields where confidence exceeds 0.5.
```

| Function | Purpose |
|----------|---------|
| `fetchThinkerContext()` | Load `cognitive_map` + `linguistic_profile` |
| `buildCognitiveMapInjection()` | Format Pass 1 map for prompts |
| `buildLanguageInjection()` | Format linguistic profile for prompts |

Per-agent instruction constants: `CONNECTOR_*`, `DEVELOPER_*`, `SYNTHESISER_*`, `EXPLORATION_*`.

---

## Capture Pipeline Entry Points

All pipelines live in `lib/agents/capture-pipeline.ts`.

| Function | Trigger | Decomposer? |
|----------|---------|-------------|
| `runFormCapturePipeline` | Dashboard text capture | Yes |
| `runImmediateCapturePipeline` | File capture (confirmed) | No |
| `runProjectCapturePipeline` | Project/API capture | Yes |
| `runBatchCapturePipeline` | API batch capture | No |

**Common sequence:**
```
Decomposer (if applicable)
  → embed + Tagger (per idea)
  → Connector (per idea)
  → 6s intent override window
  → Orchestrator
  → ensureDeveloperAfterCapture (fallback)
  → set_sweep_flag RPC
```

---

## Trigger Matrix

| Trigger | Agents invoked |
|---------|----------------|
| Form capture | Decomposer → Tagger → Connector → Orchestrator → output agent |
| File capture | Tagger → Connector → Orchestrator → output agent |
| URL capture | Tagger only (Connector on next daily cron) |
| Cron (daily UTC) | Connector sweep → Synthesiser → Linguistic extractor → Writer model |
| Exploration end | Extraction → Tagger on new ideas |
| Negative dev feedback | Developer re-run |
| Meridian develop | Meridian → bridge_developments |
| Meridian explore | Meridian → exploration session |
| Import approve | Importer candidates → standard capture |
| Daily 02:00 UTC | Linguistic extractor |
| Daily 03:00 UTC | Writer model synthesiser (~2-day per-user skip) |
| Onboarding samples | Analyze writing style |

---

## Canonical Contracts

Defined in `lib/agents/contracts.ts`:

| Constant | Value |
|----------|-------|
| `AGENT_VERSION_TAGGER` | `tagger_v1` |
| `AGENT_VERSION_CONNECTOR` | `connector_v1` |
| `AGENT_VERSION_DEVELOPER` | `developer_v1` |
| `AGENT_VERSION_SYNTHESISER` | `synthesiser_v1` |
| `DEVELOPER_MIN_CONNECTIONS` | 3 |
| `SYNTHESISER_MIN_CLUSTER_SIZE` | 4 |
| `SYNTHESISER_STRONG_EDGE_THRESHOLD` | 0.5 |
| `SYNTHESISER_CONFIDENCE_GATE` | 0.6 |
| `CONNECTOR_ARCHIVE_THRESHOLD` | 0.25 (contract; implementation uses 0.4) |

Validate contracts: `npm run test:contracts`  
Audit pipeline consistency: `npm run audit:agents`

---

## Failure Semantics

| Scenario | Behavior |
|----------|----------|
| Embedding fails on capture | Logged; capture still returns success |
| Tagger fails | Logged; idea stays at `raw` or `tagged` |
| Connector fails | Logged; idea may stay at `connecting` |
| Orchestrator fails | Logged; `ensureDeveloperAfterCapture` may still run Developer |
| Cron partial failure | API returns `503`; other users still processed |
| Distress detection fails | Fail-safe: does not route to held |

---

## Observability

| Tool | Purpose |
|------|---------|
| `orchestrator_logs` | Routing decisions per capture |
| `ideas.last_agent_run` / `agent_version` | Per-agent tracking |
| `cognitive_map_history` | Writer model snapshots |
| `behavioral_events` | Passive signal log |
| Console timing logs | Anthropic call duration |
| `scripts/agent-audit.ts` | DB + pipeline consistency audit |
| `scripts/verify-agent-contracts.ts` | Contract parser/validator tests |

---

## Agent File Index

```
app/agents/
  decomposer.ts          Layer 0
  tagger.ts              Layer 1
  connector.ts           Layer 1
  implication-engine.ts  Layer 1
  orchestrator.ts        Layer 2
  meridian.ts            Layer 2
  developer.ts           Layer 3
  validator.ts           Layer 3
  advisor.ts             Layer 3
  analyst.ts             Layer 3
  explainer.ts           Layer 3
  executor.ts            Layer 3
  signal.ts              Layer 3
  synthesiser.ts         Layer 3
  explorer.ts            Layer 4
  explorer-extraction.ts Layer 4
  explorer-context.ts    Layer 4
  explorer-retrieval.ts  Layer 4
  explorer-search.ts     Layer 4
  explorer-patterns.ts   Layer 4
  explorer-state.ts      Layer 4
  importer.ts            Layer 6
  session-tagger.ts      Session helper
  drift-detector.ts      Writer model helper

lib/agents/
  capture-pipeline.ts    Pipeline orchestration
  contracts.ts           Thresholds, versions, validators
  cognitive-map-context.ts  Shared thinker injection
  cron-auth.ts           Cron route authentication
  purge-expired-ideas.ts Cron cleanup

supabase/functions/
  run-connector/         Legacy Edge connector sweep (superseded by app cron route)
  linguistic-extractor/  Daily thinker model
  thinker-model-synthesiser/  Daily thinker model (~2-day per-user skip)
  analyze-expression-style/ Onboarding
```
