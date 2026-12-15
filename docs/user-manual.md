# Aevron User Manual

> **Last updated:** August 2026  
> **Related:** [User Guidance](./user-guidance.md) · [Product Overview](./product-overview.md) · [Workflows](./workflows.md)

This manual covers every feature in Aevron — what it does, where to find it, and how to use it.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Dashboard](#2-dashboard)
3. [Capturing Ideas](#3-capturing-ideas)
4. [Viewing and Managing Ideas](#4-viewing-and-managing-ideas)
5. [Developed Ideas](#5-developed-ideas)
6. [Corpus map](#6-corpus-map)
7. [Exploration Sessions](#7-exploration-sessions)
8. [Synthesis](#8-synthesis)
9. [Notifications](#9-notifications)
10. [Archive and Trash](#10-archive-and-trash)
11. [Settings](#11-settings)
12. [Memory Import](#12-memory-import)
13. [Feedback Controls](#13-feedback-controls)

---

## 1. Getting Started

### Creating an Account

1. Go to `app.aevron.co/signup`.
2. Enter your email and password.
3. Confirm your email if prompted.
4. You will be redirected to set your display name.

### Setting Your Display Name

1. On first login, you arrive at `/welcome/name`.
2. Enter the name you want displayed in the app.
3. Click save to continue to onboarding.

### Onboarding

Onboarding walks you through five steps:

| Step | What to do |
|------|------------|
| **Welcome** | Read the introduction |
| **Identity** | Select your persona (founder, researcher, strategist, etc.), primary domain, and thinking phase |
| **Voice** | Answer prompts about how your thinking evolves so Aevron can calibrate to you |
| **Preferences** | Set research depth, evidence preference, output depth, and who needs to act on your thinking |
| **Output** | Choose what you are working toward (decisions, written pieces, strategy, research, etc.) |
| **Import** (optional) | Upload a ChatGPT or Claude export to seed your graph |
| **Complete** | Review and enter the dashboard |

You can update all onboarding choices later in Settings.

### Logging In

1. Go to `app.aevron.co/login`.
2. Enter email and password.
3. You land on the dashboard.

---

## 2. Dashboard

The dashboard (`/dashboard`) is your home base.

### Layout

| Area | Location | Contents |
|------|----------|----------|
| **Sidebar** | Left | Navigation to all app sections |
| **Capture bar** | Top center | Primary input for new ideas |
| **Timeline** | Main area | All your ideas, newest first |
| **Developed ideas** | Below timeline | Ideas with AI-generated developments |
| **Notifications** | Top right | Contradictions, new developments |

### Since Last Visit Banner

When you return after being away, catch-up shows what happened: developments, links on the map, tensions, and thoughts to keep or kill.

### Sidebar Navigation

| Item | Route | Description |
|------|-------|-------------|
| All Ideas | `/dashboard` | Full timeline |
| Map | `/graph` | Corpus layout of captures |
| Synthesis | `/synthesis` | Thoughts that follow; keep or kill |
| Exploration | `/exploration` | Thinking partner sessions |
| Archive | `/archive` | Dormant ideas |
| Deleted | `/deleted` | Soft-deleted ideas |
| Settings | `/settings` | Profile and preferences |

---

## 3. Capturing Ideas

The capture bar supports four input modes. Switch modes using the icons on the left side of the bar.

### Text Capture

1. Click the capture bar (or it may be focused by default).
2. Type your thought — any length, any format. Fragments are fine.
3. Press Enter or click the send arrow.
4. Your idea appears immediately in the timeline.
5. Agents process it in the background (you will see a processing indicator).

**Mark as Project:** Toggle the project icon before capturing. Aevron will decompose the capture into a parent idea and related child ideas.

**Intent picker:** After capturing, a brief window (6 seconds) appears allowing you to choose what Aevron should do with the idea:

| Intent | What happens |
|--------|--------------|
| Develop | Generate angles, opening, and questions |
| Validate | Assess viability of a plan or proposal |
| Execute | Create an action plan |
| Advise | Provide recommendations |
| Analyse | Produce a structured analysis |
| Explain | Clarify a concept in your context |

If you do not select an intent, Aevron chooses automatically based on what you wrote.

### Voice Capture

1. Click the microphone icon in the capture bar.
2. Click to start recording.
3. Speak your thought.
4. Click to stop recording.
5. Aevron transcribes your audio and captures it as text.
6. The transcribed idea enters the standard pipeline.

### URL Capture

1. Click the link icon in the capture bar.
2. Paste a URL.
3. Aevron fetches the page and extracts 3–5 discrete ideas.
4. Review the extracted ideas and select which ones to keep.
5. Click capture. Selected ideas are added to your graph.

**Note:** URL-captured ideas are tagged immediately. Connector runs on the next **daily** sweep. Development requires capture-time orchestrator routing (not scheduled).

### File Capture

1. Click the paperclip icon or drag a file onto the capture bar.
2. Supported formats: PDF, DOCX, TXT, and other document types.
3. Aevron extracts text and shows a **review panel** proposing how to structure the content:
   - Single idea
   - Parent with child ideas
   - Multiple independent ideas
4. Review and confirm the structure.
5. Confirmed ideas enter the standard pipeline.

**Multiple files:** You can attach up to the maximum allowed document count. Aevron will ask whether to combine or capture separately.

---

## 4. Viewing and Managing Ideas

### Idea Cards

Each idea in the timeline shows:

- Raw capture content (truncated)
- Connection count badge
- Theme tags
- Processing status indicator (while agents run)
- Contradiction flag (if detected)

### Idea Panel

Click any idea card to open the **Idea Panel** — a detailed side view with:

| Section | Contents |
|---------|----------|
| **Content** | Full raw capture text |
| **Connections** | Linked ideas with AI-generated insights |
| **Agent output** | Development, validation, analysis, etc. (depends on routing) |
| **Themes** | Derived theme tags |
| **Actions** | Archive, delete, Meridian (for held ideas) |

### Connection Details

Click a connection to see:
- The connected idea's content
- AI insight explaining the relationship
- Insight score (strength of connection)
- Contradiction indicator (if applicable)
- Feedback controls (helpful / dismiss / pin / exclude / edit insight)

### Idea Status

Ideas progress through statuses visible as processing indicators:

| Status | Meaning |
|--------|---------|
| Raw | Just captured |
| Tagged | Similar ideas found |
| Connecting | AI scoring connections |
| Connected | Connections established |
| Developing | Output agent running |
| Developed | Development complete |
| Held | Reflective capture awaiting your action |

### Meridian Actions (Held Ideas)

For ideas in `held` status, two actions appear:

- **Develop it** — Aevron creates a bridge development without forcing premature conclusions
- **Explore with Aevron** — Opens an exploration session seeded from this idea

---

## 5. Developed Ideas

The **Developed Ideas** section on the dashboard shows ideas where Aevron has generated structured output.

### Development Content

Each development includes:

| Field | Description |
|-------|-------------|
| **Suggested angles** | 3+ directions to take the idea |
| **Opening development** | A starting development in your voice |
| **Questions to explore** | 5 questions to deepen the idea |

### Viewing a Development

1. Click a developed idea card or open it from the Idea Panel.
2. A modal shows the full development content.
3. Use feedback controls (thumbs up/down) to signal quality.

### Version History

If Aevron re-develops an idea (after negative feedback or new connections), a new version is created. The latest version is shown by default.

### Specialized Outputs

Depending on how your capture was routed, you may see different output types:

| Agent | Output |
|-------|--------|
| Validator | Viability verdict, risks, key assumptions |
| Advisor | Recommendations with rationale |
| Analyst | Structured analysis report |
| Explainer | Concept explanation |
| Executor | Action plan or GTM artifact |
| Signal | Pattern detected across your graph |

---

## 6. Corpus Map

Navigate to `/graph` from the sidebar (**Map**).

### Map View

- **Nodes** represent your captures. Labels appear on hover or select — not at rest.
- **Edges** are structure: typed (grounded) or implied (dashed). Thickness is strength.
- **Contradiction edges** are visually distinct.
- The map is **not** where a new thought C is announced.

### Interactions

| Action | How |
|--------|-----|
| Pan | Click and drag the background |
| Zoom | Scroll wheel or pinch |
| Select node | Click a node to inspect type labels |
| Filter | All / Grounded / Implied in the top bar |
| Search | Use the search bar across captures |

### Semantic Search

1. Type a query in the graph search bar.
2. Aevron embeds your query and finds semantically similar ideas.
3. Matching nodes are highlighted.

### Contradiction Workflow

Ideas flagged with contradictions appear with visual indicators. Use the graph to explore tension between connected ideas and decide how to resolve them (often via an exploration session).

---

## 7. Exploration Sessions

Navigate to `/exploration` or start a session from an idea card.

### Starting a Session

1. Click **Explore with Aevron** on an idea card, or start from the exploration home.
2. A session opens with your idea as context.
3. Aevron greets you with an opening that references your idea and map.

### During a Session

- Type messages in the chat input.
- Aevron responds in real time (streaming).
- Aevron may reference captures from your map, challenge your assumptions, or search the web.
- Sessions can run as long as you need.

### Ending a Session

1. Click **End session** when you are done.
2. Aevron extracts durable insights from the conversation:
   - New ideas surfaced during the session
   - Position updates to existing ideas
   - Strengthened connections
   - A session thesis summarizing the arc
3. Extracted ideas enter your map.

### Session Feedback

After ending, you can indicate whether the session moved your thinking. This signal helps Aevron personalize future sessions.

---

## 8. Synthesis

Navigate to `/synthesis` from the sidebar.

### What Synthesis Shows

When two or more of your captures entail something you did not write, Synthesis names that **thought C** — not a caption on a map edge.

Each synthesis includes:
- What follows (the claim)
- Would be wrong if
- The captures it stands on
- An angle only you can take

### Keep or kill

- **Keep this** — the thought survives; it can become the live claim on its thread
- **Kill this** — the thought does not come back

Aevron learns which claims survive. Linguistic style is a tie-break, not the point.

---

## 9. Notifications

The notification bell in the top bar shows unread events.

### Notification Types

| Type | Trigger |
|------|---------|
| **Contradiction** | Connector detected conflicting ideas |
| **New development** | Developer created first development for an idea |
| **New version** | Developer created an updated development |
| **Pattern** | Signal agent detected a cross-graph pattern |

### Managing Notifications

- Click the bell to see recent notifications.
- Notifications are marked read when fetched.
- Click a notification to navigate to the relevant idea.

---

## 10. Archive and Trash

### Archive

Ideas you want to set aside without deleting:

1. Open the Idea Panel.
2. Click **Archive**.
3. The idea moves to `/archive` with `dormant` status.
4. Dormant ideas are excluded from active agent processing but remain in your graph.

Restore from the archive page.

### Delete

Ideas you want to remove:

1. Open the Idea Panel.
2. Click **Delete**.
3. The idea moves to `/deleted` (soft delete).
4. After a grace period, permanently purged by background cleanup.

Restore from the deleted page before the grace period expires.

---

## 11. Settings

Navigate to `/settings` from the sidebar.

### Thinker Profile

Update your persona, primary domain, thinking phase, and output type. These shape how agents frame their outputs.

### Voice Samples

Optionally add samples of how you think and express yourself. Changes trigger a re-analysis of your style fingerprint, which feeds the daily thinker model pipeline.

### Preferences

| Setting | Effect |
|---------|--------|
| Research depth | How deeply agents explore topics |
| Evidence preference | What kind of evidence agents prioritize |
| Audience | Who needs to understand or act on your thinking |
| Output depth | How developed generated output should typically be |
| Founder stage / goal / constraint | Founder-specific context for agents |

### Onboarding Replay

Replay the dashboard introduction overlay to re-familiarize yourself with the interface.

---

## 12. Memory Import

Available in Settings or during onboarding.

### Supported Formats

| Source | Format |
|--------|--------|
| ChatGPT | JSON export |
| Claude | JSON export |
| Plain text | `.txt` or `.md` files |

### Import Process

1. Go to Settings → Import (or `/onboarding/import`).
2. Upload your export file.
3. Aevron's Importer agent scores content as idea candidates.
4. Review candidates — each shows extracted content and a relevance score.
5. Select candidates to approve.
6. Click approve. Selected ideas enter your map and receive standard tagging.

Imported ideas do not immediately receive full Connector processing. They are processed on the next daily sweep or when you interact with them.

---

## 13. Feedback Controls

Feedback is how you teach Aevron what works for you.

### Development Feedback

On any development modal or idea panel:
- **Thumbs up** — signal this development is useful
- **Thumbs down** — signal this development missed the mark; Aevron re-runs the Developer with your rejection as context

### Connection Feedback

On any connection in the Idea Panel or Map:
- **Helpful** — reinforces this link (slight strength nudge) and teaches Aevron
- **Dismiss** — removes the connection from your active graph; optional reason chips (Wrong pair / Weak insight / Not now). Use **Show dismissed** in the connections popover to restore.
- **Pin** — keeps a connection from being auto-archived
- **Exclude from agents** — keeps the link on your graph but hides it from developments
- **Edit insight** — click the insight sentence to rewrite it (Connector won’t overwrite)
- **Link to another idea** — form a connection Aevron missed (search, pick on map, or Shift+drag on the graph)
- **Connections while away** — optional dashboard batch to Keep / Dismiss mid-strength links

Aevron still forms connections by default. Ownability is optional — you intervene when something is wrong or missing. After each action you’ll see a brief **Noted** acknowledgment; repeated dismissals make Connector pickier on similar themes (dashboard may show a short **Recalibrating connections** note).

### Claim verdicts

On catch-up (implication questions) and on the synthesis page:
- **Keep this** — the thought survives
- **Kill this** — it will not be re-surfaced

### Synthesis Feedback

Covered by keep/kill above. Historical surprise reactions (`yes_new` / `already_knew`) are how keep/kill is stored on syntheses.

### Session Feedback

After ending an exploration session:
- Indicate whether the session moved your thinking

### What Feedback Does

| Signal | Effect |
|--------|--------|
| Positive development feedback | Reinforces patterns in thinker model |
| Negative development feedback | Re-triggers Developer; may shift feedback phase to recalibrating |
| Connection feedback | Dismiss archives + teaches priors; helpful/pin/form/exclude/edit update the graph and future auto-connect |
| Synthesis surprise | Shapes what Aevron surfaces as unexpected |
| Session moved | Personalizes exploration approach |
| Passive (opens/ignores) | Tracked automatically; 30-day lookback in thinker model |

**Feedback phases:** Aevron starts in `learning` mode, becomes `confident` after 15 positive signals, and enters `recalibrating` if you reject twice while confident.

---

## Keyboard & Accessibility Notes

- The capture bar accepts standard text input; Enter submits.
- Tab navigation works across sidebar links and capture controls.
- Voice capture requires microphone permission in your browser.
- File drag-and-drop works on the capture bar area.

---

## Getting Help

- For best practices and mental models, see [User Guidance](./user-guidance.md).
- For system behavior detail, see [Workflows](./workflows.md).
- For product positioning, see [Product Overview](./product-overview.md).
