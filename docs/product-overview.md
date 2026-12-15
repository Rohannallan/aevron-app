# Aevron Product Overview

> **Last updated:** August 2026  
> **Related:** [Architecture](./architecture.md) · [User Manual](./user-manual.md) · [User Guidance](./user-guidance.md)

## What Is Aevron?

Aevron is **autonomous cognitive infrastructure** — a private, per-user system that captures raw thoughts, maps them as a corpus, and surfaces **new thoughts C** that follow from two or more of *your* captures — showable and killable. The map is layout. Catch-up and synthesis are where C is announced.

**Tagline:** *When did you last finish a thought?*

Aevron is not a note-taking app, a chatbot, or a project manager. It is a system that **compounds your thinking over time** by mapping what you already wrote, naming what follows from it, and developing your ideas when you are not actively working on them.

---

## The Problem

Most knowledge tools fail at three things:

1. **Capture friction** — By the time you open the right app, categorize the thought, and file it, the insight is gone.
2. **Connection blindness** — Ideas live in silos. You cannot see that the thought you had Tuesday contradicts the one from last month.
3. **Development decay** — Raw captures accumulate but never mature. Half-formed ideas stay half-formed.

Aevron addresses all three by making capture instant, the corpus map automatic, and development autonomous. Connector types a relation or stays silent. It does not mint C on the map.

---

## Core Capabilities

### 1. Instant Capture

Capture thoughts the moment they occur — by text, voice, URL, or file upload. No categorization required. Aevron handles structure.

| Modality | How it works |
|----------|--------------|
| **Text** | Type in the capture bar on the dashboard |
| **Voice** | Record audio; transcribed via Whisper |
| **URL** | Paste a link; Aevron extracts discrete ideas from the page |
| **File** | Upload PDF, DOCX, or text; review proposed structure before capture |
| **Project** | Mark a capture as a project for automatic decomposition into related ideas |

### 2. Corpus Map

Every capture becomes a node on your private corpus map (`/graph`). The map is **layout**, not the announcement of a new thought. Labels appear on hover or select — not at rest.

Aevron automatically:

- Types how two captures relate (`supports`, `tests`, `contradicts`, `elaborates`, `same_thought`) — or stays silent
- Marks untyped / `similar` links as **implied**
- Detects contradictions (grounded tension)
- Archives weak links

A **new thought C** is something entailed by two or more of your captures that you did not write. It shows up in catch-up and synthesis, where you **keep or kill** it. Keep can become the live claim on a thread. Kill does not come back.

### 3. Autonomous Idea Development

Background AI agents work on your ideas without prompting:

- **Developer** generates suggested angles, an opening paragraph, and questions to explore
- **Validator** assesses viability of plans and proposals
- **Advisor** provides recommendations with rationale
- **Analyst** produces structured analysis reports
- **Explainer** clarifies concepts in your context
- **Executor** creates action plans and GTM artifacts
- **Signal** detects patterns across your map

The right agent is selected automatically based on what you captured and how you captured it.

### 4. Exploration Sessions

Go deep on any idea with Aevron's thinking partner — a streaming conversational agent that:

- Challenges your assumptions
- Surfaces relevant captures from your map
- Searches the web when warranted
- Extracts durable insights when the session ends

Aevron does not conclude for you. It thinks *with* you.

### 5. What Follows (Synthesis)

When two or more of your captures entail something you did not write, Synthesis names that thought — with what it stands on and when it would be wrong. Review at `/synthesis`. **Keep** or **kill**. Aevron learns which claims survive.

### 6. Memory Import

Bring your thinking history from ChatGPT, Claude, or plain text exports. Aevron scores imported content as idea candidates for your review before adding them to your map.

### 7. Thinker Model

Aevron learns how you think over time:

- **Optional voice samples** help seed a style fingerprint from how you express yourself
- **Daily linguistic extraction** builds a profile of your reasoning patterns
- **Daily cognitive map synthesis** (effective ~every 2 days per user) models your thinking style, active frontiers, and resistances

This model is injected into all agents, making outputs increasingly personalized.

### 8. Feedback Loop

Your reactions shape Aevron's understanding:

- Thumbs up/down on developments
- Keep / kill on claims (implications and syntheses)
- Session outcome feedback after exploration
- Passive signals (what you open vs. ignore)

Keep/kill is which thoughts survive. Linguistic style remains a tie-break, not the learning that matters.

---

## Product Surfaces

| Surface | Route | Purpose |
|---------|-------|---------|
| **Dashboard** | `/dashboard` | Capture, timeline, developed ideas, notifications |
| **Map** | `/graph` | Corpus layout of captures — typed vs implied links |
| **Exploration** | `/exploration` | Live thinking partner sessions |
| **Synthesis** | `/synthesis` | Thoughts that follow from your captures; keep or kill |
| **Archive** | `/archive` | Dormant ideas set aside |
| **Deleted** | `/deleted` | Soft-deleted ideas with restore option |
| **Settings** | `/settings` | Profile, preferences, import, voice samples |

---

## How Aevron Differs

| Dimension | Traditional tools | Aevron |
|-----------|-------------------|--------|
| **Capture** | Manual filing into folders/tags | Zero-friction; structure inferred |
| **Connections** | Manual linking or none | Typed on the map, or silent — C is announced elsewhere |
| **Development** | User must prompt AI each time | Autonomous background agents |
| **Memory** | Static notes | Corpus map that compounds |
| **Personalization** | Generic AI responses | Daily thinker model from your signals (~2-day map refresh) |
| **Privacy** | Often cloud-shared or trained on | Per-user RLS; your corpus is yours alone |
| **AI role** | Assistant that answers | Thinking partner that challenges |

---

## Target Users

Aevron is built for people who think for a living:

- **Founders and operators** tracking strategic decisions, market observations, and product insights
- **Researchers and makers** accumulating sources, hypotheses, and arguments over months
- **Knowledge workers** who generate more ideas than they can develop in the moment
- **Anyone** who has had a thought at 2am they could not finish and could not find again

---

## Technology Foundation

| Layer | Technology |
|-------|------------|
| Application | Next.js 16, React 19, TypeScript |
| Database & Auth | Supabase (Postgres, RLS, pgvector) |
| AI — Reasoning | Anthropic Claude (Sonnet 4.6) |
| AI — Embeddings & Voice | OpenAI (text-embedding-3-small, Whisper) |
| Scheduling | pg_cron + Supabase Edge Functions |
| Realtime | Supabase Realtime |
| Hosting | Vercel + Supabase |

See [Architecture](./architecture.md) for system design detail.

---

## Product Principles

1. **Surface, connect, question — never conclude.** Aevron presents hypotheses, not answers. You remain the thinker.

2. **Capture first, organize never.** The system's job is to handle structure, not the user's.

3. **Compound over time.** Value increases with every capture, connection, and feedback signal.

4. **Private by default.** Your corpus is scoped to you alone via Row Level Security.

5. **Background by design.** Agents work while you are away. Catch-up shows thoughts to keep or kill — not a count of lines Aevron found.

6. **Killed claims stay dead.** What you kill is not re-surfaced. What you keep can become a live claim.

---

## Recently Shipped

- Aevron as an MCP server, a REST connector and an embeddable plugin, all opened by one access key: search captures, read connections, save a capture
- Export or delete the private thinker model from Settings
- Threads that read a source, clip passages and leave with a brief
- Explorer attachments: documents, images, audio and links
- Orchestrator with 7+ specialized output agents
- Meridian bridge developments for held/reflective ideas
- Memory import from external AI tools
- File capture with structure review
- Intent override picker (6-second window post-capture)
- Exploration session extraction → graph mutations
- Weekly digest and re-engagement emails

---

## Getting Started

1. Sign up at `app.aevron.co/signup`
2. Complete onboarding (identity, voice samples, preferences)
3. Capture your first thought on the dashboard
4. Wait ~30 seconds for agents to process
5. Explore connections on the graph
6. Return tomorrow to see what developed overnight

For detailed usage instructions, see [User Manual](./user-manual.md) and [User Guidance](./user-guidance.md).
