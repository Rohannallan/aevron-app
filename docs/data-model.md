# Data Model

## Core Tables

## `ideas`

Primary user idea entity.

Key columns (as of latest migrations + runtime usage):
- `id uuid`
- `user_id uuid`
- `raw_content text`
- `status text` (`raw`, `processing`, `tagged`, `connected`, `developed`, `published`)
- `embedding vector(1536)`
- `themes text[]`
- `contradiction_flag boolean`
- `source_url text`
- `last_agent_run timestamptz`
- `agent_version text`
- `created_at timestamptz`

## `knowledge_graph_edges`

Directed edge between two ideas.

Key columns:
- `id uuid`
- `source_idea_id uuid`
- `target_idea_id uuid`
- `relationship_type text`
- `strength_score float`
- `contradiction boolean`
- `contradiction_reason text` — when `contradiction` is true: why the opposing claims conflict and how the tension lands against the rest of the thinker's graph (insight-quality prose)
- `insight text`
- `insight_score float`
- `archived_at timestamptz`
- `origin text` — `tagger` | `connector` | `explorer` | `user` | `family`
- `user_archived boolean` — thinker dismissed; agents must not casually revive
- `user_pinned boolean` — thinker locked; Connector must not auto-archive
- `exclude_from_agents boolean` — stays on graph UI; skipped in agent narrative retrieval
- `insight_locked boolean` — user-edited insight; Connector must not overwrite
- `dismiss_reason text` — optional `wrong_pair` | `weak_insight` | `not_useful_now`

Constraints/patterns:
- unique on `(source_idea_id, target_idea_id)` for upserts.
- archived edges are soft-deleted from active graph behavior.
- Ownability events append to `connection_agency_events`; taste priors live on `user_profiles.connection_priors`.

## `developments`

Generated development output for ideas, with versioning in app logic.

Key columns used:
- `idea_id uuid`
- `suggested_angles text`
- `opening_paragraph text`
- `questions_to_explore text[]`
- `generated_at timestamptz`
- `version_number int`
- `is_latest boolean`
- `triggered_by text` (`capture` or `cron`)

Note: an older migration added uniqueness on `idea_id`; runtime now expects multiple versions. Validate current DB constraints in your environment if versioned inserts fail.

## `notifications`

User-facing event log.

Observed fields in app:
- `user_id`
- `idea_id`
- `type` (`new_development`, `new_version`, `contradiction`, `pattern`)
- `message`
- `is_read`
- `created_at`

## `user_profiles`

User preferences + writing style fingerprint pipeline.

Fields used:
- `expression_samples text[]`
- `style_fingerprint jsonb`
- `research_depth`
- `evidence_type`
- `piece_length`
- `audience`
- `onboarding_completed`
- `fingerprint_status` (`pending`, `processing`, `ready`, `failed`, `none`)
- additional optional settings columns from migration `010_*`

## `writer_profiles (vestigial — prefer user_profiles)`

Separate profile table used by agent metrics and settings text sample field.

Fields used:
- `expression_samples text`
- `voice_analysis text`
- metrics: `ideas_count`, `themes_fingerprint`, `avg_connection_strength`, `last_profile_update`

## `user_sessions`

Tracks last dashboard visit:
- `user_id` (PK)
- `last_visited_at`

## SQL Functions

## `find_similar_ideas(...)`

Defined in migration `002_embeddings.sql`.
- cosine similarity lookup against `ideas.embedding`
- user-scoped (`match_user_id`)
- optional exclusion of origin idea (`match_idea_id`)
- currently filters out low similarity (`> 0.1`)

## Indexes

- `ideas_user_id_created_at_idx` for user timeline retrieval
- `ideas_embedding_hnsw_idx` for vector similarity search

## RLS Overview

RLS is enabled on:
- `ideas`
- `developments`
- `knowledge_graph_edges`
- `writer_profiles (vestigial — prefer user_profiles)`
- `user_profiles`
- `user_sessions`

Policies enforce user ownership via `auth.uid()` and joins back to `ideas` when needed.

## Status Lifecycle

Practical status progression in current code:
- `raw` -> on insert
- `tagged` -> after `tagIdea` completes (even when no similar ideas)
- `connecting` -> set in `captureIdea` before connector run
- `connected` -> set by connector unless idea already terminal (`developed`/`published`)
- `developed` -> set by developer after successful development insert
- `published` -> reserved terminal state (no active publishing route in current code)

## Notifications Produced by Agents

- Connector writes contradiction notifications when idea-level contradiction is detected.
- Developer writes:
  - `new_development` for version 1
  - `new_version` for later versions
