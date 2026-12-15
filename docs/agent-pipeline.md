# Agent Pipeline

> For the full system (all 10 agents, exploration, thinker model, cron, feedback): see [`docs/agents-registry.md`](./agents-registry.md).

## Overview

The pipeline has three stages:
1. **Tagger** - find nearest-neighbor ideas and create base edges.
2. **Connector** - rescore edges, generate insight text, detect contradiction + reason, derive themes.
3. **Developer** - generate structured development output for eligible ideas.

Implemented in:
- `app/agents/tagger.ts`
- `app/agents/connector.ts`
- `app/agents/developer.ts`

## Stage 1: Tagger

Input:
- `ideaId`
- embedding vector
- `userId`

Behavior:
- Calls RPC `find_similar_ideas` with `match_count=5`.
- Upserts edges with `relationship_type='similar'`.
- Clamps similarity into `[0,1]` for `strength_score`.
- Updates idea status to `tagged` and writes `last_agent_run`, `agent_version`.

Important nuance:
- If no similar ideas are found, idea still moves to `tagged`.

## Stage 2: Connector

Per user:
- loads user ideas
- loads graph edges where user ideas appear as source or target
- optional filtering to a target `ideaId`

Per edge:
- Anthropic call with strict JSON contract:
  - `connection_score`
  - `insight`
  - `insight_score`
  - `contradiction`
  - `contradiction_reason`
  - `themes[]`
- parses and validates through `parseConnectorAnalysis`
- updates edge fields and archives weak edges (`archived_at`)

Post edge loop:
- updates each affected idea with:
  - merged themes
  - contradiction flag
  - status `connected` (unless terminal)
  - `last_agent_run`
  - connector `agent_version`
- writes contradiction notifications
- updates `writer_profiles` aggregate metrics

### Thresholds and observed gates

- strong insight list inclusion: `insight_score >= 0.55`
- edge archive behavior in connector implementation: `connection_score < CONNECTOR_ARCHIVE_THRESHOLD` (0.25)
- developer trigger from capture action:
  - any strong insight OR
  - connector run average strength `>= 0.4`

## Stage 3: Developer

Eligibility:
- idea status must be `connected`
- edge count touching idea must be `>= DEVELOPER_MIN_CONNECTIONS` (currently 3)
- optional targeting by `ideaId`

Context assembly:
- writer profile context from `user_profiles`
- voice context from:
  - recurring themes
  - top connected ideas
  - recent developed ideas
- up to 5 connected idea snippets for the target

Output contract:
- `suggested_angles`: exactly 3+ split segments
- `opening_paragraph`: non-empty
- `questions_to_explore`: exactly 5 items

Persistence behavior:
- marks prior latest development row as not latest
- inserts a new version row (`version_number`, `is_latest=true`, `triggered_by`)
- sets idea status to `developed`
- writes notification (`new_development` or `new_version`)

## Trigger Paths

- **Capture-triggered path**  
  `captureIdea` runs tagger and connector inline; may call `/api/agents/developer` for targeted idea.

- **Cron path**  
  Supabase Edge Function `run-connector` invokes connector route then developer route for all users.

## Failure Semantics

- Tagger/connector/developer catch-and-log per-item failures where possible.
- Connector/developer API routes return `503` on partial user-level failures.
- `captureIdea` catches embedding/tagging failures and still returns success after initial insert.

## Observability

- Console timing logs exist around Anthropic calls.
- Scripts in `scripts/` provide contract checks and pipeline audits.
