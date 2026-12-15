# Aevron

**When did you last finish a thought?**

Aevron captures raw thoughts, maps how they relate, and keeps developing them while you are away. When two things you wrote lead to a third you did not, it shows you that thought, what it stands on, and when it would be wrong. You keep it or kill it.

**[Visit aevron.co](https://www.aevron.co)** · [Start thinking](https://app.aevron.co/signup) · [Architecture](docs/architecture.md) · [Agent pipeline](docs/agentic-pipeline.md)

![The Aevron homepage, with the headline "When did you last finish a thought?" and a catch-up card showing work done while the user was away](docs/images/homepage.png)

Aevron is live with open signup, and 70 people have signed up as of December 2026. I'm Rohan, and I designed and built all of it on my own. This repository is the product's source, published as part of my portfolio.

## An example

> You wrote: "I will not ship until the argument is airtight."
>
> You wrote: "They need a working version on Tuesday."
>
> **What follows:** Tuesday and airtight cannot both be the release gate.
>
> **Would be wrong if:** Tuesday only needs a sketch.

If nothing follows from what you wrote, Aevron says nothing.

## What it does

| Part | What happens there |
|---|---|
| **Capture** | Type, speak, paste a link or upload a file. There are no folders or tags. You can also import history from ChatGPT, Claude or plain text. |
| **Map** | Each capture becomes a node. A link is typed as supports, tests, contradicts, elaborates or same thought, or it stays untyped. |
| **Threads** | Captures about one evolving question are held together over time, with sources and a working question you can edit. |
| **Explorer** | A live session that challenges an idea, brings in your earlier captures, and searches the web when a claim needs checking. |
| **Synthesis** | Thoughts that follow from two or more captures. What you keep can become a thread's live claim. What you kill does not come back. |
| **MCP, connector and plugin** | Use Aevron from other AI tools and pages. See [below](#use-aevron-from-other-tools). |

## Use Aevron from other tools

Create an access key in **Settings → Access keys**. The same key works in all three places, and you can revoke it at any time.

| Option | Use it for | Address |
|---|---|---|
| **MCP server** | Any MCP client that can send a bearer token | `https://app.aevron.co/api/layer/mcp` |
| **Connector** | Apps and scripts, over REST ([OpenAPI document](https://app.aevron.co/api/layer/v1/openapi)) | `https://app.aevron.co/api/layer/v1` |
| **Plugin** | A panel you embed in your own page | `https://app.aevron.co/layer/embed` |

A typical MCP client configuration looks like this:

```json
{
  "mcpServers": {
    "aevron": {
      "url": "https://app.aevron.co/api/layer/mcp",
      "headers": { "Authorization": "Bearer YOUR_ACCESS_KEY" }
    }
  }
}
```

A key can search captures, read their connections and your thinker model, and save new captures. It cannot open Explorer sessions, return synthesis or change the thinker model. Treat it like a password.

## How it works

```mermaid
flowchart LR
  C[Capture] --> D[Decomposer<br/>split if needed]
  D --> T[Embedding + Tagger<br/>find candidates]
  T --> N[Connector<br/>type the link or stay silent]
  N --> I[Implication Engine<br/>what follows?]
  N --> O{Orchestrator}
  O --> A[Developer · Validator · Advisor<br/>Analyst · Explainer · Executor · Signal]
  O --> S[Synthesiser]
  I --> K[Keep or kill]
  S --> K
  E[Explorer session] --> X[Extraction] --> T
  M[Thinker model<br/>rebuilt on a schedule] -.-> N & A & E
```

1. **Find cheaply, judge carefully.** Embeddings propose candidate links. A language model then decides which are real, and weak ones are archived.
2. **Route by intent.** The orchestrator reads what kind of thought was captured and picks the agent that fits, such as testing a plan or explaining a concept.
3. **Learn from decisions.** Keeps, kills, edits and sessions feed a private model of how you think, which calibrates later work.

## Engineering worth a look

- **Silence as an output.** Agents can decline to type a link or state a claim. Parsers and sanitizers reject vague output before it reaches the user. See [`lib/claims`](lib/claims) and [`lib/agents/contracts.ts`](lib/agents/contracts.ts).
- **Explorer's turn planner.** Each turn is classified first, which sets its length, challenge level, research and personalization. The reasoning is in the [redesign decision log](docs/explorer-redesign-decisions.md), and the code is in [`app/agents/explorer-turn-plan.ts`](app/agents/explorer-turn-plan.ts).
- **Sessions that survive failure.** Turn completion is idempotent, and insight extraction runs as a retryable job. The SQL is tested against an in-process Postgres. See [completion jobs](docs/explorer-completion-jobs.md).
- **Evidence rules for finance.** Market questions go through retrieval, a fact ledger, shared calculations and an output gate. See the [finance roadmap](docs/finance-os-9-roadmap.md).
- **Per-person isolation.** Tables use Postgres row-level security. Access keys are stored only as hashes and can be revoked. See [`lib/layer`](lib/layer).

## Stack

| Layer | Technology |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Zustand |
| Map | Sigma.js and Graphology, with Three.js on the marketing site |
| Data | Supabase: Postgres, pgvector, Auth, Realtime, Edge Functions, pg_cron |
| AI | Anthropic Claude for reasoning; OpenAI for embeddings and transcription |
| Hosting | Vercel and Supabase |

## Find your way around

```text
app/agents/       AI agents, one concern per file
app/(main)/       Signed-in product: dashboard, map, threads, synthesis, settings
app/exploration/  Explorer sessions
app/api/          API routes, including the MCP and REST access layer
lib/              Domain logic: claims, threads, capture, exploration, finance
supabase/         Migrations and Edge Functions
scripts/          Audits, regression suites and maintenance tools
docs/             Architecture, guides, plans and decision logs
```

## Run it locally

You need Node.js 20 or later, a Supabase project with the migrations applied, and Anthropic and OpenAI API keys.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3001
```

These checks need no credentials:

```bash
npx tsc --noEmit
npm run verify:api-auth
npm run test:contracts
npm run test:explorer-integrity
```

Scripts named `phase*` and `*-e2e` are development records that write to a live database. Run them only against a disposable project, with `E2E_USER_ID` set to a test account. [Operations](docs/operations.md) covers scheduling and the remaining settings.

## Documentation

- **Product:** [overview](docs/product-overview.md), [user manual](docs/user-manual.md), [how to think with Aevron](docs/user-guidance.md)
- **System:** [architecture](docs/architecture.md), [workflows](docs/workflows.md), [data model](docs/data-model.md), [agents registry](docs/agents-registry.md)
- **Decisions:** [Explorer redesign](docs/explorer-redesign-decisions.md), [threads research model](docs/threads-research-model.md), [thread design](docs/post-capture-thread-design.md)

Plans and audits in `docs/` are dated working documents. Where one disagrees with the code, the code is current.

## About this repository

Aevron is developed in a private repository. This is a cleaned snapshot, so the earlier commit history is not here. Sample data is fictional, and account identifiers have been removed.

## License

Copyright © 2026 Rohan Nallan. All rights reserved. You are welcome to read the code, but reuse needs written permission. See [LICENSE](LICENSE).
