# Finance OS → 9/10 — implementation roadmap

> Living plan derived from the post-CleanMax architecture note (2026-08).  
> Principle: **do not elaborate reasoning further — constrain it with a financial operating system.**  
> Product balance stays: memory decides what matters; facts constrain what may be said; agents synthesize.

**Implementation status (2026-08):** P0–P2 core + full pipeline: tables-first HTML/**PDF IR** + **IR hub PDF discover** + **pdf-parse→vision fallback** for scanned decks; Stage A+B re-resolve after deepen; hard decision-impact graph filter; OS FINANCE AUTHORITY ledger inject. Audits: `finance-os-ship-gate`, `finance-full-os-deepen-audit`, `finance-ir-hub-vision-audit`. Env: `FINANCE_PAGE_FETCH=0`, `FINANCE_PDF_IR=0`, `FINANCE_PDF_VISION=0`, `FINANCE_IR_HUB=0`.

---

## North star

```
Stage A  Extract facts only (structured)
    ↓
Stage B  Code validates + computes (ledger of formulas)
    ↓
Stage C  LLM interprets only over validated ledger
    ↓
Stage D  Hostile verifier (separate pass) → pass | revise | block
```

**Operational 9/10 acceptance (must all hold):**
- 100% of material figures linked to source (+ period + scope)
- 100% of calculations reproducible from stored inputs
- Zero currency/unit mismatches; zero Q-vs-annual denominator errors
- Zero TA levels without market quote (or full TA stack)
- No “missing” after completeness second pass finds the metric
- No valuation recommendation without valuation framework
- Speculative language not written as fact (claim types)
- ≤10% duplicated thesis across sections
- Graph edges only if decision-impact threshold met

**Non-goals:** replace Explorer with a ChatGPT clone; run full Sonnet multi-pass on every agent; invent paid data vendors as P0.

---

## Current baseline (keep)

| Layer | Location | Status |
|-------|----------|--------|
| Live pack + modes | `lib/agents/finance-domain/*` | Shared across Explorer + Tier-3 |
| Extract (regex) | `extract-live-fields.ts` | Thin schema; prior rev/EBITDA started |
| Quote vendor + cache | `market-data.ts`, `quote-cache.ts` | PR1-ish |
| Results Haiku/Sonnet | `results-fetch.ts` | PR2 |
| Page deepen | `page-fetch.ts` | PR3 (HTML; PDF thin) |
| Deterministic valuation refuse | `compute-valuation.ts` | EV/peers refuse |
| Post-write gates | claim / arithmetic / integrity / decision-structure | Rewrites body |
| Thin pack short shape | `thin-pack.ts` | Decision without quote/P&L |
| Status UX | turn-stream + GraphPanel | Prep labels |
| Capture budget | orchestrate split 300s | Infra OK |

**Gap:** narrative still often **starts before** a validated fact+calc table is authoritative; gates clean up after the essay.

---

## Target architecture

```mermaid
flowchart TB
  subgraph stageA [Stage A Extraction]
    Ret[Search quote results pages]
    Ext[Structured fact extractor]
    Ret --> Ext
  end
  subgraph stageB [Stage B Validate and compute]
    Schema[Fact schema + completeness]
    Calc[Calc service formulas]
    Gates[Hard gates block or fill]
    Schema --> Calc --> Gates
  end
  subgraph stageC [Stage C Interpretation]
    LLM[Explorer or Analyst over ledger only]
    LedgerInject[Inject fact table + claim ledger]
    LedgerInject --> LLM
  end
  subgraph stageD [Stage D Verify]
    Adv[Adversarial verifier]
    LLM --> Adv
    Adv -->|pass| Out[User output]
    Adv -->|revise| LLM
    Adv -->|block| Thin[Thin refuse shape]
  end
  Ext --> Schema
  Gates --> LedgerInject
```

All stages live under `lib/agents/finance-domain/` and are consumed by Explorer + `prepare-agent-domain-context` (capture agents).

---

## P0 — Reliability foundation (must ship first)

Without these, longer analysis only makes better-sounding errors.

### P0.1 Financial fact schema (replace flat pack over time)

**Files:** `types.ts` (new `FinanceFact` type), migrate pack gradually; keep `FinanceLiveField` as projection for backward compat.

Each material number:

| Field | Purpose |
|-------|---------|
| company / entity_key | No mixed-company |
| metric | Canonical enum (revenue, adj_ebitda, pat, ocf, net_debt…) |
| value | number |
| currency / unit | INR crore etc. |
| period + period_type | Q1 FY27, quarterly/TTM/annual |
| scope | standalone \| consolidated \| unknown |
| segment | group \| named segment |
| accounting_type | reported \| adjusted \| estimated |
| corporate_action_status | proposed \| board_approved \| issued \| completed \| n/a |
| source_quality | filing \| presentation \| management \| media \| vendor |
| source_ref | url \| title + page when known |
| confidence | low/mid/high |
| restated | bool |

**Done when:** extraction can emit a JSON fact array and pack projects from it; audits for Infosys USD and CleanMax standalone/consolidated use facts, not free text.

### P0.2 Stage A extraction path (facts only)

**Files:** new `fact-extract.ts` (Haiku structured or pure deterministic + light LLM JSON); wire after `split-finance-search` / page-fetch in `resolve-live-pack.ts`.

- Input: evidence string + entity lock
- Output: `FinanceFact[]` only — **no causal language**
- Prefer tables; dual-column YoY → current + prior facts
- Segment lines → `segment` set
- NCD/board wording → `corporate_action_status: board_approved` not issued

**Done when:** unit tests for CleanMax Q1 table (rev/EBITDA/PAT, standalone vs consol, NCD approved not issued).

### P0.3 Stage B calculation service

**Files:** expand `compute-valuation.ts` → `calc-service.ts` (or sibling) with explicit stored formulas.

Compute + store:

- margins, YoY growth, Δpp  
- annualized run-rate (labeled)  
- EV/EBITDA only if mcap + net_debt (existing refuse)  
- share_count_implied = mcap/price (sanity)  
- target upside (existing)  

Schema:

```ts
{ metric, formula, inputs, result, display, refused?: reason }
```

**Done when:** every gate that checks margins/growth reads `CalcResult`, never re-parses prose.

### P0.4 Hard validation gates (pre-write, not only post-write)

**Files:** `validation-gates.ts` + run **before** model generation for finance turns; also re-run after for defense.

| Gate | Action |
|------|--------|
| Unit conflict | Block USD→INR crore misparse (already partial) |
| Margin disclosed vs calc >0.5pp | Block full analysis / force investigate |
| Period mix without explicit label | Strip or force primary period |
| Scope mix standalone PAT vs consol EBITDA | Require bridge or refuse comparison |
| Corporate action as debt | Rewrite “adds to net debt” without `issued` |
| Thin pack decision/TA | Existing thin-pack + decision-structure |

**Done when:** CleanMax-style “NCD adds ₹2,500 Cr to net debt” cannot ship on board_approved only.

### P0.5 Retrieval completeness pass (“missing” is expensive)

**Files:** `completeness-pass.ts`; invoke after first pack resolve when mode requires OCF/segment/FCF and field is `not_retrieved`.

Second pass targeting:
- IR / presentation / BSE-NSE release  
- cash-flow section synonyms  
- segment notes  
- footnotes (page-fetch allowlist)

Only then set `not_retrieved` + typed miss.

**Done when:** scripts fixture with known FCF/segment in evidence cannot produce “cash/segment missing” narrative.

### P0.6 Claim ledger (internal, then wording)

**Files:** `claim-ledger.ts` — types: reported | calculated | management | estimate | inference | scenario.

- Build ledger from facts + calcs (verified rows)
- Inject short wording rules into prompt
- Gate speculative status strings (“adds debt”, “caused by”) without evidence

**Done when:** audit that board NCD becomes “if fully issued…” wording or strips.

### P0.7 Wire into Explorer/capture path

**Order in Explorer finance turn:**
1. split search + quote  
2. page deepen  
3. Stage A extract → pack projection  
4. Stage B calcs + pre-gates (block → thin shape)  
5. inject **ledger only** (+ header) into model  
6. generate  
7. existing post-gates  
8. (P1) verifier  

**Files:** `app/agents/explorer.ts`, `prepare-agent-domain-context.ts`, `gate-finance-output.ts`.

### P0 acceptance fixtures

| Fixture | Expectation |
|---------|-------------|
| Infosys $1072m | never ₹107.2 Cr EBITDA |
| Infosys FCF in pack | cannot say cash missing |
| CleanMax margin Δ | pack-computed or refused; no free ~11pp |
| CleanMax NCD | not “net debt +2500” unless issued |
| CleanMax segment margins in fixture evidence | not “unresolved mix” without testing segments |
| ITC no quote | no ₹ accumulate band |

---

## P1 — From reliable to 8.5/10

### P1.1 Company-type analytical templates

**Files:** `company-templates.ts` keyed by industry tags (infra, IT services, retail/qcom, EMS).

Each template: required metrics list, preferred calcs, forbidden comparisons, segment handling.

Wire into mode checklist (`live-fields.ts`) by alias registry industry (CleanMax → infra).

### P1.2 Alternative hypothesis engine

**Files:** `hypothesis-table.ts` — for major Δ (margin down, PAT turn):

1. Load segment/footnote facts  
2. Attempt eliminate A/B/C  
3. Inject “rejected / supported / unconfirmed” table — **do not call unresolved if segment data tests it**

### P1.3 Evidence-strength labels in user output (compact)

Short chip: Verified calcs · Inferences · Gaps — not a full academic bibliography.

### P1.4 Valuation / TA decision routes (hard)

Existing decision-structure + VALUATION COMPUTE:

- **Fundamental route** incomplete (no mcap/net debt/scenarios) → no buy/sell/entry  
- **Technical route** incomplete (no market quote / history) → no S/R  

Thin pack already forces short shape; extend to capture Analyst/Advisor verdict path.

### P1.5 Contradiction adjudication pipeline

**Files:** graph contradiction UX:

1. Detect incompatibility  
2. Align period/scope/framework  
3. Adjudicate on evidence  
4. Residual uncertainty  
Ban “arithmetically impossible under any valuation framework” without a built model.

### P1.6 Balance-sheet / cash reconciliation

Light: OCF vs EBITDA WC check; net debt rollforward only when facts exist; else refuse leverage conclusion.

---

## P2 — Consistent 9/10 product

| Item | Notes |
|------|--------|
| Historical thesis tracking | Diff vs prior session pack for same entity |
| Bull/base/bear models | Stored scenarios, not free essay |
| Industry benchmarks | Peers only from pack |
| Graph connection suppression | Decision-impact score; suppress Tesla/NVIDIA decorative links |
| Short evolving thesis shape | Verified snapshot → What changed → Means → Counter → Unknowns (≤3) → Measure next → 1–2 connections |
| Final verification agent | Separate Haiku pass, checklist, `pass\|revise\|block` — **never same model instance as author** |
| PDF IR deepen | Server-only path so PDF pages feed Stage A |
| Post-analysis pack chip UX | Quote ✓ Results ✓ Period · Scope |

### P2 output shape (enforce in `mode-output-shape` + thin-pack)

1. Verified snapshot (5–8 metrics from ledger)  
2. What changed (≤3)  
3. What it means (1 thesis)  
4. Counterargument (required)  
5. Unknowns (≤3, completeness-passed)  
6. Measure next (≤3)  
7. Connected thought (≤2, impact-gated)

---

## Delivery slices (PR order)

Ship small stackable PRs; keep audits green each step.

| PR | Scope | Approx |
|----|--------|--------|
| OS-1 | `FinanceFact` schema + pack projection + extract Stage A for P&L/scope/status | medium |
| OS-2 | Calc service ledger (margins, growth, Δpp, run-rate, EV refuse) | medium |
| OS-3 | Pre-write validation gates + corporate_action_status | medium |
| OS-4 | Completeness second pass | medium |
| OS-5 | Claim ledger + wording gate | medium |
| OS-6 | Explorer/capture wiring inject ledger-first | large |
| OS-7 | Templates + hypotheses (P1) | medium |
| OS-8 | Adversarial verifier + short shape + graph suppress (P2) | large |

**Infra notes:** Stage A/B stay cheap (Haiku + TS). Verifier optional env flag first. Completeness pass shares page-fetch budget (max 2–3). Capture stays orchestrate-split.

---

## Test strategy

- Unit: extract + calc + gates offline (tsx audits like `finance-fix-5`)  
- Golden: Infosys + CleanMax + ITC fixtures as permanent ship gate  
- Integration: Explorer dry-run injects ledger, not raw evidence dump  
- Regression: thin pack never grows into essay when calcs refuse  

---

## What not to do first

- More prompt essays for “better analysis”  
- Sonnet-on-every results pass  
- Full SOTP engine as P0  
- Graph redesign as P0  

---

## Success definition

After P0+OS-6: reliability bar for “can ship finance turns without inventing numbers.”  
After P1: decision/valuation and company-shape quality → **~8.5**.  
After P2 + verifier + short form: **~9 operational** against the acceptance table at top.

**One sentence:** build a **ledger-first financial OS** in `finance-domain`, then make the existing strong analyst **only talk about that ledger**.
