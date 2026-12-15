# Aevron Architecture

> **Last updated:** August 2026  
> **Related:** [Product Overview](./product-overview.md) · [Workflows](./workflows.md) · [Agentic Pipeline](./agentic-pipeline.md) · [Data Model](./data-model.md) · [Operations](./operations.md)

## Executive Summary

Aevron is a **monolithic Next.js full-stack application** backed by **Supabase** (Postgres, Auth, RLS, pgvector, pg_cron, Realtime, Edge Functions). It provides per-user **autonomous cognitive infrastructure**: capture raw thoughts, map them as a private corpus, surface new thoughts C that follow from the thinker's own captures (keep or kill), route each capture through a multi-agent AI pipeline, and compound understanding over time via a daily thinker model.

There is no separate backend service. All UI, server actions, API routes, and agent logic run inside the Next.js process. Scheduled work is triggered by **pg_cron** calling Supabase Edge Functions or direct HTTP to cron-authenticated API routes.

---

## System Context

```mermaid
flowchart TB
  subgraph client [Browser]
    UI[Next.js pages + Zustand stores]
    RT[Supabase Realtime]
  end

  subgraph next [Next.js Server]
    SA[Server Actions]
    API[API Routes /api/*]
    AG[app/agents/*]
    LIB[lib/agents/* lib/data/*]
  end

  subgraph supa [Supabase]
    PG[(Postgres + pgvector + RLS)]
    AUTH[Auth]
    EF[Edge Functions]
    CRON[pg_cron]
  end

  subgraph external [External Services]
    OAI[OpenAI — embeddings + Whisper]
    ANT[Anthropic Claude — reasoning agents]
    RES[Resend — email]
  end

  UI --> SA
  UI --> API
  UI --> RT
  RT --> PG
  SA --> AG
  API --> AG
  AG --> LIB
  SA --> PG
  API --> PG
  AG --> PG
  AG --> OAI
  AG --> ANT
  CRON --> EF
  EF --> API
  CRON --> API
  API --> RES
  AUTH --> UI
```

### Production Host Split

| Host | Purpose |
|------|---------|
| `aevron.co` / `www.aevron.co` | Marketing homepage (`components/home/HomePage.tsx`) |
| `app.aevron.co` | Authenticated application (`/dashboard`, `/graph`, etc.) |

Enforced in `lib/seo/hosts.ts` and `proxy.ts`.

---

## Layered Architecture

### 1. Presentation Layer

**Framework:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4.

| Concern | Location |
|---------|----------|
| Marketing site | `app/page.tsx`, `components/home/` |
| Authenticated shell | `app/(main)/layout.tsx` — sidebar, topbar, bootstrap |
| Dashboard | `app/(main)/dashboard/` — capture, timeline, idea panel |
| Knowledge graph | `app/(main)/graph/` — Sigma.js + Graphology visualization |
| Exploration | `app/(main)/exploration/` — streaming thinking partner |
| Synthesis | `app/(main)/synthesis/` — cross-cluster discoveries |
| Archive / Trash | `app/(main)/archive/`, `app/(main)/deleted/` |
| Settings | `app/(main)/settings/` — profile, import, preferences |
| Onboarding | `app/onboarding/`, `app/welcome/` |
| Auth | `app/login/`, `app/signup/` |

**State management:** Zustand stores in `lib/stores/`. The central `app-store.ts` is hydrated from server bootstrap data. Realtime subscriptions refresh ideas, developments, and edges without full page reloads.

**Design system:** Tokens in `lib/design-tokens.ts`, animation config in `lib/animation-config.ts`.

### 2. Application Layer

**Server actions** (`app/actions/`):

| Module | Responsibility |
|--------|----------------|
| `auth.ts` | Login, signup, logout |
| `ideas.ts` | `captureIdea` — insert + trigger pipeline |
| `capture-file.ts` | PDF/DOCX/TXT file capture with review |
| `profile.ts` / `onboarding.ts` | Profile creation, preferences, voice samples |
| `settings.ts` | Thinker preferences, samples |
| `session.ts` | Dashboard visit tracking |
| `idea-lifecycle.ts` | Archive, delete, restore |

**API routes** (`app/api/`): Cron-authenticated agent sweeps, exploration sessions, feedback endpoints, voice transcription, URL capture, semantic search, import, Meridian, writer-model proxy.

**Middleware:** `proxy.ts` enforces authentication, marketing/app host routing, display-name gate (`/welcome/name`), and onboarding redirects.

### 3. Agent Layer

All AI agents live in `app/agents/`. Shared contracts, thresholds, and cognitive-map injection live in `lib/agents/`.

The agent system is **not a single orchestrator service**. Sequencing is distributed across:

- Capture `after()` hooks (`lib/agents/capture-pipeline.ts`)
- The **Orchestrator** (`app/agents/orchestrator.ts`) — per-capture routing to specialized output agents
- Cron chains (`supabase/functions/run-connector/`)
- Daily Edge Functions (thinker model)

See [Agentic Pipeline](./agentic-pipeline.md) for full detail.

### 4. Data Layer

**Supabase Postgres** with Row Level Security on all user-owned tables.

| Table group | Tables |
|-------------|--------|
| Core graph | `ideas`, `knowledge_graph_edges`, `developments`, `bridge_developments` |
| Synthesis | `syntheses` |
| Exploration | `exploration_sessions`, `session_messages` |
| User model | `user_profiles`, `writer_profiles`, `cognitive_map_history` |
| Signals | `notifications`, `behavioral_events`, `orchestrator_logs` |
| Import | `import_sessions`, `imported_idea_candidates` |
| Progressions | `idea_progressions` — per-agent structured outputs |

**Vector search:** OpenAI `text-embedding-3-small` (1536-dim) stored in `ideas.embedding`. Similarity via RPC `find_similar_ideas` with HNSW index.

**Scheduling:** `pg_cron` runs connector, synthesiser, linguistic extractor, and thinker model on a **daily** UTC cadence (thinker model skips users updated within 2 days).

See [Data Model](./data-model.md) for schema detail.

### 5. Integration Layer

| Service | Usage |
|---------|-------|
| **OpenAI** | Embeddings (`text-embedding-3-small`), voice transcription (`whisper-1`) |
| **Anthropic** | All reasoning agents (primarily `claude-sonnet-4-6`, Haiku for lightweight classification) |
| **Resend** | Weekly digest, re-engagement emails |
| **Supabase Edge Functions** | `run-connector`, `linguistic-extractor`, `thinker-model-synthesiser`, `analyze-expression-style` |

---

## Core Data Flow

### Capture → Graph → Development

```
User captures thought
    ↓
ideas row inserted (status: raw)
    ↓
after(): runFormCapturePipeline / runImmediateCapturePipeline
    ↓
Decomposer — classify structure (single / parent-child / independent)
    ↓
OpenAI embedding → pgvector
    ↓
Tagger — find 5 similar ideas, upsert edges
    ↓
Connector — LLM rescore, insights, contradictions, themes, intent classification
    ↓
6s delay for optional intent override
    ↓
Orchestrator — route to specialized output agent
    ↓
Output persisted (developments / idea_progressions / bridge_developments / syntheses)
    ↓
Zustand + Realtime refresh dashboard & graph
    ↓
Daily thinker model rebuilds cognitive_map
    ↓
Next capture's agents receive smarter context injection
```

### Bootstrap (page load)

```
app/(main)/layout.tsx
    ↓
bootstrapApp() — parallel fetch of ideas, edges, developments, syntheses, settings
    ↓
MainAppHydrator → useAppStore
    ↓
buildDashboardViewModel() — connection counts, timeline, notifications
```

### Scheduled daily jobs (UTC)

```
00:00 — POST /api/agents/connector      (graph sweep)
01:00 — POST /api/agents/synthesiser    (hidden theses)
02:00 — linguistic-extractor            → linguistic_profile
03:00 — thinker-model-synthesiser        → cognitive_map (+ 2-day per-user gate)
```

Developer runs at capture via orchestrator — not on cron. Purges expired pending-delete ideas at connector cron start.

---

## Security Model

| Concern | Implementation |
|---------|----------------|
| Authentication | Supabase Auth (email/password); SSR cookie helpers in `lib/supabase/` |
| Authorization | RLS policies on all user tables; `auth.uid()` ownership checks |
| Route protection | `proxy.ts` — unauthenticated users redirected to `/login` |
| Privileged access | `SUPABASE_SERVICE_ROLE_KEY` only in agent/cron server paths (`lib/supabase/service.ts`) |
| Cron auth | `x-cron-secret` header validated against `CRON_SECRET` (`lib/agents/cron-auth.ts`) |
| Data isolation | Every query scoped by `user_id`; no cross-user graph access |

---

## Deployment Topology

| Component | Host |
|-----------|------|
| Next.js app | Vercel |
| Postgres + Auth + Cron | Supabase (managed) |
| Edge Functions | Supabase (Deno runtime) |
| AI APIs | Anthropic + OpenAI (external) |

**Environment variables:** See [Operations](./operations.md).

**Deploy awareness:** `components/DeployVersionWatcher.tsx` detects new deployments and prompts refresh.

---

## Key Design Decisions

1. **Monolith over microservices** — Agents run inline in the Next.js process via `after()` and HTTP cron. No job queue (Bull, SQS, etc.). Simplicity over horizontal agent scaling.

2. **Tagger is cheap; Connector is selective** — Embeddings cast a wide semantic net; the Connector LLM is the quality gate that archives weak edges.

3. **Hypotheses, not conclusions** — All agents surface, connect, and question. They never conclude on the user's behalf. Enforced in `lib/agents/cognitive-map-context.ts`.

4. **Orchestrator routes by intent** — After Connector classifies capture intent/posture, the Orchestrator dispatches to Validator, Advisor, Analyst, Explainer, Executor, Signal, Developer, Meridian (held), or Synthesiser.

5. **Thinker model is read-mostly** — Rebuilt on a daily schedule (effective ~every 2 days per user) from explicit feedback, passive behavioral events, and exploration signals. Injected into agents when `model_confidence >= 0.5`.

6. **Realtime over polling** — Supabase Realtime on `ideas`, `developments`, `knowledge_graph_edges` keeps the UI current during background agent runs.

7. **Graceful capture semantics** — `captureIdea` returns success after insert even if downstream embedding/tagging fails (errors logged). The idea is never lost.

---

## Module Map

```
app/
  (main)/           Authenticated pages
  actions/          Server actions
  agents/           AI agent implementations
  api/              API routes
  onboarding/       Onboarding flow
  login/ signup/    Auth pages

lib/
  agents/           Contracts, capture pipeline, cognitive-map context, cron auth
  data/             bootstrap-app, fetch helpers
  stores/           Zustand state
  supabase/         Client, server, service-role helpers
  dashboard/        View model builders
  ideas/            Lifecycle, output-agent targeting
  types/            Shared TypeScript types

supabase/
  migrations/       Postgres migrations
  functions/        Edge Functions

components/
  home/             Marketing page
  shell/            Sidebar, topbar
```

---

## Documentation Index

| Document | Audience | Contents |
|----------|----------|----------|
| [Product Overview](./product-overview.md) | Stakeholders, new team members | What Aevron is, capabilities, positioning |
| [Workflows](./workflows.md) | Engineers, product | End-to-end user and system workflows |
| [Agentic Pipeline](./agentic-pipeline.md) | Engineers, AI/ML | Full agent inventory, routing, contracts |
| [Agents Registry](./agents-registry.md) | Engineers | Detailed agent reference (contracts, thresholds, files) |
| [Data Model](./data-model.md) | Engineers | Schema, statuses, RLS |
| [Routes and Actions](./routes-and-actions.md) | Engineers | Pages, API routes, server actions |
| [Operations](./operations.md) | DevOps | Env vars, cron, scripts, runbook |
| [User Manual](./user-manual.md) | End users | Feature-by-feature usage |
| [User Guidance](./user-guidance.md) | End users | Best practices, mental models, tips |

---

## Known Implementation Notes

- URL capture runs extraction + tagging only — Connector on the next daily sweep; Developer is capture-time orchestrator only (not cron).
- `thought_evolution` (thinker model Pass 2) is stored but not yet injected into agent prompts.
- Contract drift exists between `lib/agents/contracts.ts` and some runtime thresholds (archive at 0.4 vs contract 0.25; model names). See `npm run audit:agents`.
- Extraction new ideas from exploration sessions receive Tagger only — no automatic Connector run.
