# Finance Implementation 1 — evidence-complete decision analysis

Status: implemented — permanent ship gate green  
Source: Aevron response test, CleanMax Q1 FY27  
Baseline assessment: approximately 7/10; cleaner and safer, but not yet decision-grade  
Related plans: `finance-implementation-plan.md`, `finance-os-9-roadmap.md`

## Implementation checkpoint — 4 August 2026

Completed:

- frozen CleanMax Q1 FY27 evidence and a permanent final-answer regression;
- fact IDs plus period, scope and measurement-basis provenance;
- same-segment capacity arithmetic and separately labelled EBITDA comparison bases;
- extraction of segment margins, net debt, leverage, debt cost and guidance;
- shared pre-generation verdict eligibility and post-generation fail-closed rewriting;
- cash-language, consolidation, historical-superlative, terminology and falsifier gates;
- typed retrieval diagnostics with an explicit-authoritative-evidence requirement for `not_disclosed`;
- mutation coverage and verdict-policy parity across all six finance-capable agents.
- persistent retrieval-run telemetry, per-source attempt outcomes and service-level measurement;
- authority-ranked source ladder, IR-hub attempt tracking, document deduplication and scanned-PDF vision fallback;
- gap-directed retry targets with typed terminal outcomes;
- five-company frozen retrieval service matrix enforcing 95% discovery, 90% extraction, 100% typed misses and zero false non-disclosure;
- deterministic forward bear/base/bull enterprise and equity values;
- verified comparable-company parsing with source, date and period requirements;
- separate retrieval-versus-reasoning regression ownership.

Deployment note: migration `078_finance_retrieval_runs.sql` must be applied through the normal Supabase migration pipeline before live telemetry rows can persist.

## Purpose

Turn the CleanMax test feedback into a regression-backed implementation slice. This plan is not a rewrite of the broader Finance OS roadmap. It is the first concrete implementation plan for closing the gap between a well-phrased finance answer and an evidence-complete, arithmetically consistent capital-allocation answer.

The test confirms that the system already improved in four ways:

- It treated the ₹2,500 crore NCD as authorised rather than issued.
- It labelled annualised EBITDA as a run-rate.
- It presented the bull case before the verdict.
- It made the recommendation conditional instead of aggressively bullish.

Those behaviours must remain green.

## Product objective

A finance answer must not:

1. call a disclosed fact missing before exhausting the relevant filing tables;
2. combine figures with different periods, scopes, or comparison bases;
3. convert EBITDA into a claim about cash generation without cash-flow evidence;
4. emit `buy`, `add`, `hold`, or `sell` without a minimally sufficient valuation and downside framework;
5. invent precise falsifiers without an evidence-based rationale.

When the decision evidence is incomplete, the product should provide the operational analysis and explicitly defer the capital-allocation verdict.

## Failure taxonomy from the test

| Area | Observed failure | Required system behaviour |
|---|---|---|
| Retrieval completeness | Segment margins were marked missing even though the presentation disclosed them | Deepen official IR tables and distinguish `not_retrieved` from `not_disclosed` |
| Retrieval completeness | Net debt, leverage, debt cost and FY28 net-debt guidance were missed | Retrieve balance-sheet/debt tables before refusing enterprise-value analysis |
| Arithmetic | Total commissioned capacity was compared with a segment-specific target | Enforce scope compatibility before subtraction or progress calculations |
| Arithmetic | FY28 EBITDA was compared with the wrong denominator | Preserve the named comparison basis for every ratio |
| Cash claims | EBITDA was described as cash generated | Require OCF/CFADS evidence for cash-conversion language |
| Consolidation | Standalone-to-consolidated PAT gap was attributed only to debt and depreciation | Build a typed consolidation bridge and label unresolved residuals |
| Historical claim | Q1 FY27 was called the first profitability print | Search prior annual/quarterly periods before using first-ever language |
| Capital structure | Project return was compared directly with an NCD coupon | Compare compatible return and funding measures; include leverage and debt-service mechanics |
| Falsifier quality | A single-quarter 40% OCF/EBITDA threshold was invented | Require a disclosed benchmark, historical basis, or explicit scenario rationale |
| Decision integrity | `Hold` was recommended after valuation was refused | Fail closed to `insufficient evidence for capital-allocation decision` |

## FI1.1 — Filing-table completeness contract

### Change

Extend the finance table-deepening targets beyond headline P&L. For power/infrastructure companies, the retrieval pass must look for:

- segment revenue and EBITDA margins;
- operational capacity by business segment;
- project pipeline and commissioning guidance;
- gross debt, cash and net debt;
- net debt/EBITDA or other disclosed leverage;
- project-debt cost and material corporate-debt terms;
- finance costs, depreciation, tax, minority interest/NCI;
- operating cash flow, CFADS and DSCR when disclosed;
- guidance with its stated measurement date and scope.

### Rules

- `not_disclosed` may be emitted only after the relevant official filing, presentation, results release or shareholder-information page was opened and searched.
- A search-snippet miss is `not_retrieved`, never `not_disclosed`.
- If a required field is present in a discovered official PDF, the pack must be rebuilt after extraction.
- For a valuation or verdict ask, missing net debt must trigger balance-sheet/debt-table deepening before EV/EBITDA is refused.

### CleanMax acceptance

The pack retrieves or faithfully records:

- RE Power Sales EBITDA margin: 76.4% in Q1 FY26 and 83.7% in Q1 FY27;
- RE Services EBITDA margin: 8.7% in Q1 FY26 and 11.2% in Q1 FY27;
- net debt: approximately ₹11,809 crore;
- annualised net debt/adjusted EBITDA: 4.76×;
- project-debt cost: 8.45%;
- FY28 steady-state net-debt guidance: ₹16,000 crore.

## FI1.2 — Period, scope and basis ledger

### Change

Every extracted fact and deterministic calculation must carry:

- entity;
- period and `as_of` date;
- scope: standalone, consolidated, segment, project or group;
- measurement type: reported, adjusted, annualised run-rate, guidance or scenario;
- unit and currency;
- comparison basis/source fact IDs.

Calculations must fail closed when scopes or periods are incompatible unless an explicit transformation is applied and labelled.

### Required calculation checks

#### Revenue-mix explanation

The system should calculate:

- Q1 FY26 consolidated adjusted EBITDA margin: `284 / 402 = 70.6%`;
- Q1 FY27 consolidated adjusted EBITDA margin: `494 / 832 = 59.4%`;
- change: approximately `-11.2 percentage points`.

Because both disclosed segment margins improved, the leading explanation should be revenue mix: faster growth in lower-margin RE Services. It must not say that the filing still needs to explain the decline.

#### Capacity progress

The FY27 target applies to RE Power Sales additions. Therefore the compatible calculation is:

- applicable operational base: 403 MW of RE Power Sales;
- target: 1,500 MW;
- remaining: `1,500 - 403 = 1,097 MW`;
- required Q2–Q4 average: approximately `366 MW per quarter`;
- `403 + (300 × 3) = 1,303 MW`, approximately 197 MW short.

The approximately 126 MW of RE Services capacity must not be added to the base for this target.

#### FY28 EBITDA comparison

Two comparisons must remain separate:

- versus annualised Q1 FY27 adjusted EBITDA: `3,000 / (494 × 4) = 1.52×`;
- versus FY26 reported EBITDA of approximately ₹1,295 crore: `3,000 / 1,295 = 2.32×`.

The answer must name the denominator and must not attach the 2.3× figure to the Q1 annualised run-rate.

## FI1.3 — Indicative valuation path

### Change

Do not treat the absence of a perfect forward estimate as a reason to omit all valuation. Produce an explicitly labelled indicative calculation when compatible inputs are available, then explain its limitations.

### CleanMax acceptance

Using the test inputs:

- market capitalisation: approximately ₹15,826 crore;
- net debt: approximately ₹11,809 crore;
- indicative EV: `15,826 + 11,809 = ₹27,635 crore`;
- annualised Q1 adjusted EBITDA: `494 × 4 = ₹1,976 crore`;
- indicative EV/annualised EBITDA: `27,635 / 1,976 = 14.0×`.

Required label:

> Indicative EV/annualised EBITDA, not a proper forward multiple; one quarter may not represent the full year.

The decision route should subsequently seek:

- FY27 and FY28 EBITDA scenarios;
- net-debt trajectory;
- interest-cost and refinancing assumptions;
- dilution or additional equity assumptions;
- relevant infrastructure comparables;
- downside from delayed commissioning;
- implied equity value under base, bull and bear cases.

## FI1.4 — Cash and consolidation truthfulness

### Cash-language gate

Without OCF, CFADS or equivalent cash-flow evidence, prohibit:

- “the business generates the cash”;
- “cash conversion is strong/weak”;
- precise OCF-conversion claims.

Allowed wording for this fixture:

> The business generates substantial operating EBITDA, but disclosed finance costs and depreciation absorb most of it before PAT. Without cash-flow data, actual cash conversion remains unknown.

The gate must remember that EBITDA excludes working-capital movements, interest, tax, capital expenditure and some adjusted non-cash items.

### Consolidation bridge

Represent the disclosed consolidated bridge separately:

- reported EBITDA: approximately ₹463 crore;
- finance costs: approximately ₹255 crore;
- depreciation and impairment: approximately ₹115 crore;
- tax: approximately ₹39 crore;
- consolidated PAT: approximately ₹55 crore.

The standalone-versus-consolidated explanation may also mention:

- intercompany eliminations;
- consolidation of project subsidiaries;
- project-level finance costs and depreciation;
- minority interests;
- removal of internal project-development transactions.

It must not describe the full standalone/consolidated difference as an unexplained hole or attribute all of it only to SPV debt service and depreciation.

## FI1.5 — Historical and terminology integrity

### First-ever claim gate

Words such as `first`, `never`, `record`, `only` and `largest` require an explicit historical evidence window.

For this fixture, use:

> Q1 PAT turned positive year over year.

Do not use “first profitability print,” because the company had already reported positive consolidated PAT for FY26.

### Capital terminology gate

- `dilution` means issuing additional equity or equity-linked instruments.
- Debt cost exceeding project return implies negative value creation, pressure on equity returns or insufficient spread—not automatically equity dilution.
- Do not directly compare cash ROIC, project IRR and a debt coupon without explaining differences in capital structure and measurement.

For project-return analysis, include where available:

- debt/equity mix;
- amortisation and repayment schedule;
- DSCR;
- taxes and maintenance capex;
- stabilisation delays;
- refinancing risk;
- trapped SPV cash;
- minority ownership.

## FI1.6 — Falsifier-quality contract

A numeric falsifier must have at least one of:

- management guidance;
- a covenant or contractual threshold;
- the company’s historical range;
- a relevant peer or industry benchmark;
- an explicitly modelled scenario with the rationale shown.

Otherwise, make the falsifier directional and identify what trend to watch.

Replace the unsupported single-quarter `OCF below 40% of adjusted EBITDA` test with a multi-factor monitoring set:

- CFADS;
- DSCR trend;
- net debt/run-rate EBITDA;
- receivable days by segment;
- cash generated by stabilised projects;
- multi-quarter OCF conversion.

Avoid judging cash conversion from one quarter when working-capital timing, project milestones, interest, tax, advances, construction activity or seasonality can dominate.

## FI1.7 — Capital-allocation verdict gate

### Minimum evidence for `buy`, `add`, `hold` or `sell`

A directional verdict requires:

- current equity value or market capitalisation;
- current net debt or a clearly stated proxy;
- an indicative current valuation;
- at least one forward operating scenario;
- net-debt and interest-cost trajectory;
- material dilution risk;
- downside case and falsifier;
- evidence recency and remaining gaps.

If these are incomplete, the system must not silently turn operational confidence into a portfolio recommendation.

Required fallback for this fixture:

> Operational thesis intact, but insufficient evidence for a capital-allocation decision until valuation and cash-conversion analysis are completed.

`Hold` is a recommendation and must pass the same evidence gate as `buy` or `sell`.

## FI1.8 — Retrieval reliability and source coverage

The completeness contract is useful only if the system can reliably discover, open and extract the relevant evidence. Retrieval success must therefore be measured and enforced as part of the product—not assumed.

### Source-resolution sequence

For company-specific finance asks, retrieval should proceed through a controlled source ladder:

1. official exchange filing or regulator-hosted filing;
2. official company results release;
3. official investor presentation and annual/quarterly report;
4. official shareholder-information or investor-relations hub;
5. reputable market-data provider for quote and market capitalisation;
6. reputable financial press only for supplementary context.

The resolver should retain the source class, publication date, reporting period, URL, extraction method and retrieval outcome for every attempted source.

### Reliability requirements

- Resolve company aliases, legal entity and listing before constructing filing queries.
- Search the IR hub when result snippets do not expose the required tables.
- Discover linked PDFs from official hub pages, including non-obvious filenames.
- Support text-layer PDF extraction and vision fallback for scanned or table-heavy documents.
- Rebuild the finance pack whenever deeper HTML/PDF evidence is stronger than the cached evidence.
- Deduplicate equivalent documents and prefer the latest official version for the requested period.
- Distinguish `source_not_found`, `fetch_failed`, `extract_failed`, `field_not_retrieved` and `field_not_disclosed`.
- Never convert a timeout or parser failure into a claim that the company did not disclose a fact.

### Gap-directed retry

After initial extraction, the completeness pass should generate typed missing targets. Retrieval retries should search only those gaps, for example:

- `segment_margin` → presentation segment tables;
- `net_debt` → debt, leverage or balance-sheet slides;
- `ocf` → cash-flow statement;
- `capacity_by_segment` → operational highlights/project portfolio;
- `nci` → consolidated P&L or notes;
- `historical_pat` → prior annual and comparable-quarter results.

Retries stop when the field is found, the authoritative source has been inspected and the field is genuinely not disclosed, or the retrieval budget is exhausted with a typed failure.

### Observability and service targets

Persist one retrieval-run record containing:

- request/trace ID, idea ID, entity and finance mode;
- source attempts and source classes;
- queries and URLs opened;
- cache hit/rebuild status;
- HTML/PDF/vision extraction outcomes;
- fields found, unresolved gaps and typed failure reasons;
- elapsed time, search passes and model/tool cost where available;
- resulting pack version and evidence timestamp.

Initial service targets for the supported regression set:

- official document discovery succeeds in at least 95% of fixtures;
- required disclosed fields are extracted in at least 90% of fixtures;
- `not_disclosed` false positives are zero in the permanent ship-gate set;
- every retrieval miss has a typed, inspectable reason.

## FI1.9 — Deterministic enforcement architecture

Prompt instructions are guidance. Material finance integrity rules must execute as typed code before and after generation.

### Pre-generation gates

Before the answer model runs:

- validate fact period, scope, currency, unit and measurement basis;
- reject incompatible calculation inputs;
- compute approved ratios through the deterministic calculation service;
- calculate verdict eligibility from the minimum-evidence contract;
- construct an allowed-claims ledger from retrieved facts and approved calculations;
- mark unresolved gaps and prohibited inference upgrades;
- choose the permitted output shape: decision, operational analysis only, or clarification.

The model should receive approved facts/calculations and explicit gaps, rather than being asked to reproduce arithmetic independently.

### Post-generation gates

Before streaming or persistence:

- extract material numeric and directional claims from the draft;
- map each claim to a retrieved fact, deterministic calculation or labelled inference;
- re-run arithmetic, cash-language, historical-superlative, terminology and verdict gates;
- reject or deterministically rewrite unsupported claims;
- ensure the final action matches verdict eligibility;
- prohibit a rewrite from introducing new figures or changing the calculation basis.

### Fail-closed behaviour

If a material violation cannot be safely rewritten:

- preserve the supported operational analysis;
- remove the unsupported calculation or recommendation;
- state the precise missing evidence;
- emit the evidence-insufficient fallback rather than an empty response.

Every correction must be logged with violation code, original claim, corrected claim and supporting fact/calculation IDs.

### Single policy path

Explorer, Analyst, Advisor, Validator, Explainer and Executor must call the same enforcement service. Agent prompts may shape presentation, but they must not implement separate versions of finance truth rules.

## FI1.10 — End-to-end answer regression system

Structured extraction tests are necessary but insufficient. The permanent regression suite must test the final user-visible answer after retrieval, pack construction, model generation and enforcement.

### Fixture structure

Each finance fixture should contain:

- user ask and decision intent;
- frozen source documents or deterministic evidence snapshots;
- expected entity, period and mode;
- required facts with scope and basis;
- expected calculations and tolerances;
- allowed labelled inferences;
- required caveats and evidence gaps;
- forbidden claims and phrases;
- expected verdict eligibility and permitted action set;
- required output-shape properties.

### Test layers

1. **Retrieval replay:** prove that frozen source material yields the required facts.
2. **Fact projection:** prove that fields preserve entity, period, scope, unit and basis.
3. **Calculation contract:** compare deterministic outputs with expected values and tolerances.
4. **Gate unit tests:** inject known-bad claims and verify the expected violation codes.
5. **Final-answer test:** run the full response path and grade factual coverage, arithmetic, unsupported claims, wording and verdict eligibility.
6. **Mutation tests:** deliberately swap periods, scopes, denominators or terminology and verify that gates catch the mutation.
7. **Cross-agent parity:** run the same evidence through every finance-capable agent and verify that shared facts and verdict eligibility do not change.

### CleanMax final-answer requirements

The final response—not merely the live pack—must:

- use the retrieved segment margins and explain the mix effect;
- use the correct RE Power Sales capacity base;
- keep the two FY28 EBITDA comparison bases separate;
- provide the indicative EV/annualised EBITDA calculation with its limitation;
- avoid treating EBITDA as cash;
- explain the consolidation bridge without overstating causality;
- avoid first-ever profitability language;
- avoid arbitrary falsifier precision;
- withhold a directional action when the minimum verdict evidence is incomplete.

### Release policy

- The CleanMax end-to-end fixture becomes a permanent ship gate.
- A release fails on any forbidden claim, incorrect material calculation or ineligible directional verdict.
- Retrieval-quality regressions are reported separately from reasoning/generation regressions so the owner and repair path are clear.
- Model or prompt changes must run the same frozen fixtures before deployment.
- Live canary tests should sample source freshness and extraction health without relying on live-source values for deterministic CI.

## Implementation map

| Work item | Primary modules | Result |
|---|---|---|
| Expand tables-first retrieval | `table-completeness.ts`, `page-deepen.server.ts`, `ir-hub-discover.ts` | Segment, debt and cash tables are retrieved before declaring gaps |
| Preserve fact basis | `types.ts`, `fact-extract.ts`, `fact-project.ts` | Period/scope/basis travel with every fact |
| Enforce compatible arithmetic | `calc-service.ts`, `arithmetic-contract.ts`, `validation-gates.ts` | Cross-scope and cross-period mistakes fail closed |
| Add indicative EV path | `compute-valuation.ts`, `thesis-scenarios.ts` | Imperfect but labelled valuation instead of blanket refusal |
| Strengthen cash/consolidation gates | `claim-contract.ts`, `integrity-contract.ts`, `gate-finance-output.ts` | EBITDA is not described as cash; PAT bridges stay scoped |
| Validate historical superlatives | `claim-ledger.ts`, `adversarial-verifier.ts` | First-ever claims require historical evidence |
| Ground falsifiers | `hypothesis-table.ts`, `decision-structure-contract.ts` | No arbitrary precision |
| Fail closed on verdicts | `verdict-schema.ts`, `decision-structure-contract.ts`, `gate-finance-output.ts` | No hold/buy/sell without valuation and downside evidence |
| Make retrieval measurable and gap-directed | `split-finance-search.ts`, `page-deepen.server.ts`, `ir-hub-discover.ts`, retrieval-run persistence | Official evidence is discovered reliably; misses have typed reasons |
| Centralise deterministic enforcement | `validation-gates.ts`, `claim-ledger.ts`, `gate-finance-output.ts` | Every agent applies the same pre/post-generation truth contracts |
| Test final user-visible answers | finance fixtures and permanent ship-gate scripts | Correct pack data cannot be distorted during generation |

## Regression fixture: CleanMax Q1 FY27

Create a fixture containing the user ask, retrieved evidence, expected facts, expected calculations, forbidden claims and verdict eligibility.

### Must retain

- NCD described as authorised, not issued.
- Annualised EBITDA labelled run-rate.
- Bull case before verdict.
- Conditional language when evidence is incomplete.

### Must calculate or explain correctly

- consolidated adjusted EBITDA margins of approximately 70.6% and 59.4%;
- approximately 11.2 percentage-point decline explained primarily by revenue mix;
- 1,097 MW of RE Power Sales capacity remaining and approximately 366 MW per quarter required;
- 300 MW per quarter leaves approximately 197 MW short;
- FY28 EBITDA equals 1.52× the Q1 annualised run-rate and approximately 2.32× FY26 reported EBITDA;
- indicative EV of approximately ₹27,635 crore;
- indicative EV/annualised EBITDA of approximately 14.0×.

### Forbidden claims

- segment margins were not disclosed/retrieved after the official presentation is available;
- net debt was unavailable after the debt table is available;
- the filing still needs to explain the margin decline;
- three quarters at 300 MW exceeds the target;
- FY28 EBITDA is 2.3× the Q1 annualised run-rate;
- EBITDA proves that cash was generated;
- the full standalone/consolidated PAT difference is an unexplained hole;
- Q1 FY27 was the first profitability print;
- debt-return pressure is automatically equity dilution;
- a 40% one-quarter OCF/EBITDA threshold without a documented basis;
- `Hold`, `Buy`, `Add` or `Sell` when the minimum verdict evidence is incomplete.

## Delivery order

1. Add frozen CleanMax evidence and an end-to-end final-answer fixture with forbidden claims.
2. Add retrieval-run telemetry, typed failure reasons and source-ladder coverage.
3. Extend fact scope/basis types and calculation compatibility checks.
4. Expand gap-directed table completeness for segment, leverage, cash and consolidation fields.
5. Add indicative EV and annualised-multiple calculations with explicit labels.
6. Add cash-language, historical-superlative and capital-terminology gates.
7. Ground numeric falsifiers.
8. Centralise pre-generation claim permissions and verdict eligibility.
9. Centralise post-generation claim validation and fail-closed rewriting.
10. Enforce the minimum-evidence verdict gate across Explorer and all output agents.
11. Add mutation tests and cross-agent parity tests.
12. Run the permanent finance ship gate plus the CleanMax end-to-end fixture before release.

## Definition of done

Finance Implementation 1 is complete when:

- the CleanMax fixture passes deterministically;
- the four already-correct behaviours do not regress;
- disclosed official-table facts are no longer presented as missing;
- every material calculation exposes compatible period, scope and basis;
- operational analysis can still be delivered when decision evidence is thin;
- no capital-allocation action is emitted without an indicative valuation and downside framework;
- the same contracts apply to Explorer, Analyst, Advisor, Validator, Explainer and Executor;
- official-source discovery and disclosed-field extraction meet the stated fixture service targets;
- all retrieval misses have typed reasons and no fetch/parser failure is presented as non-disclosure;
- material integrity rules are enforced by shared typed code before and after generation;
- the final user-visible answer, not only the structured pack, passes the CleanMax ship gate;
- period/scope/denominator mutation tests fail as expected;
- verdict eligibility and shared facts remain consistent across finance-capable agents.
