# Aevron User Guidance

> **Last updated:** August 2026  
> **Related:** [User Manual](./user-manual.md) · [Product Overview](./product-overview.md)

This guide helps you get the most from Aevron — not by listing features, but by explaining *how to think with it*, what to expect, and how to build habits that compound.

---

## The Mental Model

### Aevron Is Not a Notebook

Do not think of Aevron as a place to store notes. Think of it as a **thinking partner that works while you sleep**.

| Notebook mindset | Aevron mindset |
|------------------|----------------|
| "I need to organize this" | "I just need to capture this" |
| "Let me find that note" | "Aevron will surface it when it matters" |
| "I should develop this idea now" | "Aevron will develop it; I'll review later" |
| "This connects to that" | "Aevron will type the relation, or stay silent. A new thought shows up to keep or kill — not as a line on the map." |

Your job is to **capture honestly**. Aevron's job is everything else.

### Capture First, Perfect Never

The single most important habit: **capture the thought in the moment, however rough**.

- Half sentences are fine
- Contradictory thoughts are fine (Aevron detects contradictions — that is a feature)
- Emotional venting is fine (distress captures are held safely, not developed)
- Questions without answers are fine
- "I don't know why but..." is fine

Aevron's Decomposer handles structure. You do not need to decide whether something is one idea or three.

### The Map Compounds

Every capture makes the next one smarter. After 50 captures, Aevron knows your themes. After 200, it can name what follows. After 500, the thinker model has a genuine model of how you think.

**The best time to start was months ago. The second best time is now.** Even 5 captures a week creates a meaningful map within a month.

---

## Capture Guidance

### What to Capture

Capture anything you would regret losing:

- Observations about your business or market
- Half-formed hypotheses
- Things you read that sparked a thought (use URL capture)
- Decisions you are wrestling with
- Contradictions you notice in your own thinking
- Questions you cannot answer yet
- Reactions to meetings, conversations, or events
- Strategic instincts you cannot yet justify

### What Not to Worry About

- **Formatting** — no markdown, tags, or folders needed
- **Completeness** — fragments are more honest than polished notes
- **Duplication** — similar captures strengthen the map
- **Sensitivity** — your corpus is private (RLS-scoped to you alone)

### Capture Modalities: When to Use Each

| Situation | Best modality |
|-----------|---------------|
| Quick thought while working | Text capture |
| Thought while walking or driving | Voice capture |
| Article or post sparked ideas | URL capture |
| Existing document or export | File capture |
| Multi-faceted project or plan | Text capture with **Project** toggle |
| Bulk import from ChatGPT/Claude | Memory import |

### The Intent Picker

After capturing, you have 6 seconds to choose an intent. **Most of the time, skip it.** Aevron's Connector classifies your capture and the Orchestrator routes correctly.

Use the intent picker when you know exactly what you want:
- You wrote a business plan and want it **validated**, not developed
- You have a question and want a concept **explained**, not forced into a finished artifact
- You have a decision and want **advice**, not analysis

### Project Captures

Toggle **Project** when your capture contains multiple related ideas that belong together — a product spec, a strategy document, a research plan. Aevron creates a parent idea and decomposes children, building connections between them.

Do not use Project for single thoughts, even long ones.

---

## Working with Developments

### Developments Are Starting Points, Not Finished Work

When Aevron develops an idea, it gives you:
- Suggested angles (directions to take)
- A starting development in your voice
- Questions to explore (what to think about next)

**None of these are conclusions.** They are hypotheses designed to accelerate your thinking, not replace it.

### How to Use a Development

1. Read the suggested angles. Which one surprises you? Which one bores you? **Boredom is signal** — tell Aevron via feedback.
2. Read the opening paragraph. Does it sound like you? If not, thumbs down — Aevron recalibrates.
3. Pick one question to explore. Start an exploration session from it.
4. If the development is wrong, thumbs down. Aevron re-runs with your rejection as context.

### When to Ignore a Development

Not every idea needs development. If a capture was a fleeting observation, archive it. Aevron will not re-develop dormant ideas unless they gain new links on the map.

---

## Exploration Sessions

### When to Explore

Start an exploration session when:
- A development raised a question you want to think through out loud
- You notice a contradiction and want to resolve it
- An idea feels important but you cannot articulate why
- You are stuck on a decision
- Aevron named a thought that follows from yours (keep or kill it — then explore if you keep it)

### How to Get the Most from Exploration

**Do not treat Aevron as a search engine.** Do not ask "what is X?" — capture that as an Explainer-intent idea instead.

**Do treat Aevron as a sparring partner:**
- "I think X because Y, but I am not sure about Z"
- "This contradicts what I captured last week about..."
- "I keep coming back to this idea but I cannot move forward"
- "What am I not seeing about this?"

**Push back.** Aevron is designed to challenge you. If you disagree with something it says, say so. The session extraction captures position updates.

### Ending Sessions Well

Do not just close the tab. Click **End session** so Aevron can extract:
- New ideas that emerged
- How your position changed
- Connections that strengthened

Sessions without proper endings still exist in history but do not mutate your graph.

---

## The Corpus Map

### When to Visit the Map

- After a week of capturing, visit `/graph` to see layout — not to be told a new thought
- When you feel like your thinking is fragmented — the map shows adjacency
- When preparing for a big decision — look for typed contradictions
- When you cannot remember what you captured on a topic — search

### Reading the Map

- **Dense clusters** = themes you think about often
- **Bridge nodes** = captures sitting between clusters
- **Contradiction edges** = productive tension — do not resolve these quickly
- **Implied (dashed) links** = proximity, not a typed claim
- **Isolated nodes** = captures not yet linked (normal for new ideas)

The map does **not** announce C. Catch-up and synthesis do.

### Do Not Over-Curate

You do not need to manually connect ideas, fix layouts, or delete weak edges. Aevron archives weak links automatically. Connector types or stays silent.

---

## Synthesis

### What Synthesis Is

Synthesis is a **new thought C** — entailed by two or more of your captures, not written by you, showable and killable.

### How to React

| Reaction | What it means | What to do |
|----------|---------------|------------|
| **Keep this** | The thought survives | It can become a working conjecture on its thread (research mode) or the legacy live claim |
| **Kill this** | This is not a thought you will stand on | It will not come back |

Synthesis is rare by design. If you have many captures but no syntheses yet, keep capturing.

---

## Threads (research arcs)

When **Threads** research mode is on, each arc is organized around your **working question** — text you own, usually seeded from your captures.

| Surface | What you see |
|---------|----------------|
| **Thread list** | Title + working question preview + chips (pending proposed thoughts, open subproblems, working conjectures) |
| **Thread detail** | 2×2 inquiry grid: working question, what we know, key insights, next actions; evidence accordion below |
| **Proposed thoughts** | Keep or kill entailed C before they become working conjectures |
| **Subproblems** | Open gaps from question-shaped captures; mark closed when resolved |
| **Continue exploring** | Opens Explorer seeded on your working question (or pinned conjecture) |

Legacy **live claim** and open-tensions sidebar are hidden in research mode. PM tools (priority, declare, action items) remain in header chips and the Next actions card.

---

## Feedback: Which Thoughts Survive

### Feedback Is Not Optional

Aevron learns which **claims survive**. Voice calibration is a tie-break. Without keep/kill, C will keep asking.

**Minimum viable feedback habit:** keep or kill one claim a week.

### What Each Signal Teaches

| Your action | What Aevron learns |
|-------------|-------------------|
| Keep a claim | "This thought survives" |
| Kill a claim | "Do not revive this premise pair" |
| Thumbs up on development | "This framing works for this user" |
| Thumbs down on development | "Avoid this angle; try differently" |
| Helpful on a link | "This typed relation is valued" |
| Dismiss a link | "This pair / theme is noise" |
| Session moved thinking | "This exploration style works" |

### Feedback Phases

Aevron tracks a feedback phase on your profile:

1. **Learning** (default) — collecting signals, outputs may be inconsistent
2. **Confident** (after 15 positive signals) — outputs stabilize around your preferences
3. **Recalibrating** (after 2 rejections while confident) — thinker model rebuilds; expect temporary inconsistency

If outputs suddenly feel off after a long good streak, you may be in recalibrating. Keep giving feedback — it resolves within a week.

---

## Held Ideas and Meridian

### Why Ideas Get Held

Aevron holds ideas instead of developing them when:
- The capture is reflective or closed-position (you stated a belief, not a question)
- The capture expresses personal distress (safety gate)
- The Connector classified the posture as seeking understanding, not generation

**This is not a failure.** Held ideas are waiting for you to choose what to do.

### When to Use Meridian

| Action | When |
|--------|------|
| **Develop it** | You are ready to turn a reflective capture into something generative |
| **Explore with Aevron** | You want to think through the idea conversationally first |

Do not force-develop held ideas immediately. Sit with them. The hold is intentional.

---

## Memory Import

### What to Import

Import when you have substantial thinking history in ChatGPT or Claude that you want in your graph. Good candidates:
- Long research threads
- Strategy conversations
- Ongoing projects with many exchanges

### What Not to Import

- Casual chats
- Code debugging sessions
- One-off questions

The Importer scores candidates — be selective during approval. Quality over quantity.

### After Import

Imported ideas are tagged but not fully processed immediately. Give Aevron a day (or trigger activity by capturing new related ideas) for connections to form.

---

## Building Habits

### The Daily Capture Habit

**Minimum:** 1 capture per day, however small.

**Ideal:** 3–5 captures per day at natural breakpoints:
- After a meeting (what surprised you?)
- After reading something (what did you disagree with?)
- Before bed (what are you still thinking about?)
- Morning (what occurred to you overnight?)

### The Weekly Review Habit

Once a week, spend 10 minutes:
1. Check the "since last visit" banner
2. Read one development you have not opened
3. Visit the graph — notice new clusters
4. Give feedback on one output (thumbs up or down)
5. Start one exploration session on whatever feels most alive

### The Monthly Synthesis Check

Once a month:
1. Visit `/synthesis` — any new hidden theses?
2. Review archived ideas — anything to restore?
3. Update voice samples in Settings if your expression style has evolved

---

## Common Questions

### "Nothing is happening after I capture"

Agents run in the background. Processing takes 15–60 seconds. Look for the processing indicator on the idea card. If it stays stuck:
- The idea may need more captures in your graph for connections to form (cold start)
- URL captures are tagged immediately; Connector runs on the next **daily** sweep

### "The development does not sound like me"

1. Thumbs down the development
2. Add more voice samples in Settings
3. Allow up to 2 days for the thinker model to refresh your cognitive map (daily cron with per-user skip)
4. Capture more — the model needs signal

### "I have many ideas but no connections"

This is normal in the first 1–2 weeks. Typed links need enough captures. Keep capturing. Connector will type a relation or stay silent.

### "Aevron connected two ideas that are not related"

**Dismiss** the link. It leaves your active map immediately, and Aevron cools that pair (and similar themes) so it is less likely to re-propose the same mistake. You can optionally tap a reason (Wrong pair / Weak insight / Not now). Prefer keeping a link but hiding it from agents? Use **Exclude from agents**. You can also **pin** links you want kept, or **link** two captures yourself when Aevron stayed silent. Autonomy stays the default — you only step in when you want to.

### "Should I edit my captures after the fact?"

No. Captures are immutable raw input. If your thinking changed, capture a new idea referencing the old one. Aevron will connect them.

### "How private is my data?"

Your corpus is scoped to your account via database Row Level Security. No other user can see your ideas. Aevron does not train models on your data.

---

## Principles to Remember

1. **Capture honestly, capture often.** Everything else follows.
2. **Developments are hypotheses.** You are the thinker; Aevron is the sparring partner.
3. **Contradictions are features.** Do not rush to resolve them.
4. **Feedback is how Aevron learns you.** Dismiss, form, and pin teach future connections — a few seconds per week makes a difference.
5. **The graph compounds.** Trust the long game.
6. **Exploration is for thinking, not answering.** Bring your uncertainty, not your questions.
7. **Held ideas are intentional.** Sit with them before forcing development.

---

## Quick Reference Card

| I want to... | Do this |
|--------------|---------|
| Capture a quick thought | Text in capture bar |
| Capture while mobile | Voice capture |
| Capture from an article | URL capture |
| Import old AI conversations | Settings → Import |
| See how my ideas connect | Visit `/graph` |
| Think through an idea deeply | Start exploration session |
| Review what Aevron developed | Check developed ideas section |
| Fix a bad development | Thumbs down → auto re-run |
| See hidden patterns | Visit `/synthesis` |
| Teach Aevron my style | Add voice samples in Settings |
| Set aside an idea | Archive it |
| Develop a reflective capture | Meridian → Develop it |
