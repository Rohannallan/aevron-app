# Finance browse + integrity implementation plan

> Living plan. Updated 2026-08-04 after ITC Explorer critique and Infosys capture critique.  
> Goal: ChatGPT-class facts **without** abandoning Aevron memory — fail-closed pack + graph synthesis.

## Product balance (non-negotiable)

| Layer | Owns | Must not |
|--------|------|----------|
| Graph / memory | Prior theses, contradictions, threads | Invent live ₹ / margins |
| Finance evidence service | Quote, results, page extracts, typed gaps | Replace the product |
| Agent | Judgment over pack + graph | Precise TA/decision when pack thin |

**Rule:** Memory decides what matters. Facts constrain what may be said. Agents are where they meet.

---

## Phase A — Integrity gates (ship first)

Triggered by **ITC** and **Infosys** feedback. Gates rewrite body; do not rely on prompt alone.

### A1. Quote / decision structure (ITC) — partially shipped

| Failure | Gate |
|---------|------|
| Precise entry/S/R/invalidation with `last_price not_retrieved` | `price_levels_without_quote` |
| 52w range → “support / accumulation” | `fake_ta_from_range` |
| Wrong 52w midpoint | `range_midpoint_mismatch` |
| TipRanks / target upside % wrong | `target_upside_mismatch` |
| “Next proof point Q1” when Q1 already in pack | `stale_proof_point` |

**Code:** `lib/agents/finance-domain/decision-structure-contract.ts`  
**Audit:** `scripts/finance-decision-structure-audit.ts`

### A2. Currency / unit integrity (Infosys — P0)

| Failure | Required behavior |
|---------|-------------------|
| `$1,072 million` operating profit read as `₹107.2 crore` (~100× wrong) | **Never** parse `$` / USD amounts into INR crore via `million→/10`. Prefer ₹ lines; else leave field `not_retrieved` |
| Stated op margin **21.1%** coexists with implied margin **~0.2%** from bad EBITDA | Sanity refuse: trust disclosed margin + revenue; strip absurd EBITDA ₹ claim |
| P/B **193×** with mcap ~₹4.5L Cr and equity ~₹91k Cr | Reasonableness: P/B outside ~0.2–40× (configurable) → rewrite / refuse |
| Price ₹1,168 vs mcap implying ~₹1,130 | Consistency: mcap ÷ shares ≈ price; if diverge >5%, flag and prefer vendor quote |
| Analyst target upside “11%” vs ~24–28% arithmetic | Extend upside gate beyond TipRanks wording |

### A3. False gaps (Infosys)

| Failure | Required behavior |
|---------|-------------------|
| “OCF / cash bridge not retrieved” while FCF ₹9,051 Cr / 116% conversion in release | If `ocf_fcf` filled **or** evidence has FCF/OCF ₹, rewrite “cash missing” → cite pack FCF |
| “Deal composition undisclosed” while “61% net new” disclosed | If evidence/pack has net-new %, strip false-undisclosed for that item |
| Wage-hike speculation when QoQ bridge is in the release | Prefer pack-stated other income / tax / one-offs over invented drivers |

### A4. Still open (prompt + pack, then gate)

- Primary reporting period before mixing FY/TTM/Q  
- Demerged segments (e.g. ITC Hotels) not as current divisions  
- “Debt-free” vs low leverage + net liquidity  
- “Cheap vs history” without historical band  
- “Optionality not in the price” without SOTP  
- Market causality (“sold off because of PAT”) without event evidence  

---

## Phase B — Structured quotes (browse #3)

1. Expand listing registry (ITC, INFY, …) — started  
2. Vendor chain: Yahoo → optional NSE/official → typed `not_retrieved`  
3. Cache quote 5–15 min per ticker  
4. Decision levels **only** when `last_price.source === 'market'` (or explicit user mark)

**Done when:** Infosys/ITC “current price?” fills market quote in &lt;3s or refuses levels.

---

## Phase C — Cheap search, escalate only (latency / cost)

State machine (fresh serverless budgets — `/api/capture/orchestrate` already splits capture):

```
S0 plan → required fields
S1 quote (vendor, ≤3s)
S2 results Haiku multi-pass (short-circuit if pack sufficient)
S3 page-fetch deepen (1–2 allowlisted URLs if gaps)
S4 Sonnet escalate ONLY if still thin AND decision/valuation ask
S5 synthesize (Analyst / Explorer) with pack + graph
```

Default: **Haiku** for search. Sonnet is escalation, not the default results model.

---

## Phase D — Open pages when needed (browse #2)

| Piece | Spec |
|--------|------|
| `fetchEvidencePage(url)` | HTML/PDF text, 15–30k cap, ~5s timeout |
| Allowlist | IR, exchange, Moneycontrol, Screener, ET, company IR hosts |
| Trigger | After S2 if revenue/PAT/FCF/last_price still gapped and URL score high |
| Budget | Max 2 fetches/turn; never on connector path |

**Done when:** Infosys FCF / op profit ₹ lines come from release text, not misparsed USD snippets.

---

## Phase E — Grounding + multi-step UX (browse #4–7)

- Every material ₹ claim: period + source_type + as_of  
- Thin pack → short shape (table + gaps); no TA/decision essay  
- Stream `@@AEVRON_STATUS@@` (quote → results → page → write)  
- Pack chip in UI: Quote ✓/✗ · Results · Period  

---

## Acceptance fixtures (must stay green)

| Fixture | Source |
|---------|--------|
| ITC: no ₹ accumulate band without quote | ITC feedback |
| ITC: TipRanks 11% vs ₹464/@₹287 | ITC feedback |
| ITC: stale next Q1 | ITC feedback |
| Infosys: `$1072m` ≠ ₹107.2 Cr EBITDA | Infosys feedback |
| Infosys: 21.1% op margin vs 0.2% implied → refuse bad EBITDA | Infosys feedback |
| Infosys: FCF present → cannot say cash bridge missing | Infosys feedback |
| Infosys: P/B ~5× not 193× | Infosys feedback |
| Infosys: target upside arithmetic | Infosys feedback |

Audits: `scripts/finance-decision-structure-audit.ts`, `scripts/finance-integrity-audit.ts` (Infosys cases), `scripts/finance-domain-golden.ts`.

---

## Ship order

1. **A2–A3 integrity** (USD parse + margin/P/B/cash gates) ← next code  
2. **B quote reliability**  
3. **C Haiku default / Sonnet escalate**  
4. **D page fetch**  
5. **E status streaming + thin-pack UI**

---

## Explicit non-goals

- Scraping all of Moneycontrol as primary quote feed  
- Putting full multi-pass Sonnet inside Tagger/Connector  
- Replacing the knowledge graph with a ChatGPT clone  
