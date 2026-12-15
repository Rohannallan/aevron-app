# Finance Implementation 2 — primary-document authority and final-answer integrity

Status: implemented locally — deployment and unchanged production re-evaluation pending  
Source: post-FI1 CleanMax Q1 FY27 response review  
Depends on: `finance-implementation-1-plan.md`, commit `18c18f2`

## Implementation checkpoint — 4 August 2026

Implemented:

- primary-document authority states carried from retrieval diagnostics into the live pack;
- draft-driven verdict eligibility, including actions volunteered on non-decision asks;
- buffering of every Explorer finance response until final financial and structural gates complete;
- complete structured-output sanitisation across Explorer, Analyst, Advisor, Validator, Explainer and Executor;
- forced `wait`/`not_yet` structured outcomes when decision evidence is incomplete;
- Cash ROIC, PPA tenure, leverage framework, segment revenue and segment capacity-addition facts;
- deterministic segment revenue contribution and Cash-ROIC/debt-cost spread calculations;
- CleanMax C&I renewables company template;
- standalone-PAT/dividend, counterparty-model, commissioning attribution, blended-margin, generic-return, coupon-position and portfolio-PAT claim contracts;
- final structural-quality contract, including the empty consolidation-bridge failure;
- gate-run IDs, policy version, deployment SHA, retrieval trace and primary-authority observability;
- permanent failed-response replay and database migration for output-gate telemetry.

Verification completed locally:

- TypeScript passed;
- permanent finance ship gate passed;
- FI1 and FI2 replay suites passed;
- targeted lint passed with no new errors;
- production Next.js build passed with network access for configured Google Fonts.

Still pending:

- apply migrations `078_finance_retrieval_runs.sql` and `079_finance_output_gate_runs.sql`;
- deploy the new commit and verify the production SHA;
- rerun the original CleanMax evaluation unchanged against production.

## Objective

Close the gap between a correct finance control plane and the answer that reaches the user. A decision answer must be based on freshly parsed primary evidence, use company-specific operating logic, and pass structural and financial integrity checks as one final artifact.

FI2 is complete only when the failed CleanMax response is replayed end to end and cannot reproduce any of the reported defects.

## Non-negotiable outcome

When an official primary document is known but cannot be fetched or parsed, Aevron must say:

> Fresh retrieval failed despite the official filing being available; therefore, no capital-allocation decision will be issued until the primary document is successfully parsed.

It must not substitute graph-prior figures for fresh evidence and then issue `buy`, `add`, `accumulate`, `hold`, `trim`, `sell`, `exit`, or position-sizing advice.

## Failure taxonomy

| ID | Failure | Required correction |
|---|---|---|
| FI2-F1 | Available official presentation was not successfully used | Primary-document authority and typed terminal retrieval state |
| FI2-F2 | Recommendation survived incomplete fresh evidence | Verdict gate applies to every directional draft, independent of detected ask intent |
| FI2-F3 | `The consolidated bridge includes .` | Structural final-quality validator blocks malformed output |
| FI2-F4 | Standalone PAT treated as dividend capacity | Parent-cash and distributable-reserve claim contract |
| FI2-F5 | Government/DISCOM model applied to C&I renewables | CleanMax-specific C&I operating template |
| FI2-F6 | Revenue growth called mainly commissioning-led | Deterministic segment revenue bridge |
| FI2-F7 | Blended margin treated as stable business quality | Segment-mix interpretation contract |
| FI2-F8 | Disclosed return and debt metrics treated as unresolved | Extract Cash ROIC, debt cost, PPA tenure and leverage framework |
| FI2-F9 | Arbitrary coupon threshold drove position sizing | Equity cash-flow and financing-spread gate |
| FI2-F10 | PAT assumed to compound automatically as debt amortises | Portfolio-vintage debt and earnings bridge |

## FI2.0 — Deployment and execution-path audit

Before changing behaviour:

1. Verify the tested environment reports Git SHA `18c18f2` or later.
2. Record which agent produced the response and which finalization path ran.
3. Confirm whether `applyFinanceOutputGate` received the complete final answer, original user message and resolved finance pack.
4. Log verdict eligibility before generation and immediately before persistence/streaming.
5. Add an invariant: every finance response contains a gate-run ID and policy version in internal metadata.

Acceptance:

- A response can be traced from retrieval run to pack version, draft, final gate and persisted answer.
- No finance-capable agent can persist or stream a final response without a recorded gate result.

## FI2.1 — Primary-document authority state machine

Add a typed retrieval authority state:

- `primary_not_discovered`
- `primary_discovered`
- `primary_fetch_failed`
- `primary_extract_failed`
- `primary_parsed_partial`
- `primary_parsed_complete`

Rules:

- Official exchange/regulator and company IR documents outrank snippets, press and graph memory.
- `graph_prior` is context only. It cannot satisfy current-period decision evidence.
- If a primary document is discovered but fetch/extraction fails, the terminal state is a retrieval failure—not non-disclosure.
- A verdict request requires `primary_parsed_complete`, or a documented exception identifying exactly which non-primary inputs are allowed.
- The pack must retain source URL, document identity/hash, reporting period, extraction method and extracted field IDs.

Implementation targets:

- `retrieval-run.ts`
- `retrieval-diagnostics.ts`
- `split-finance-search.ts`
- `page-deepen.server.ts`
- `pdf-ir-extract.ts`
- `resolve-live-pack.ts`
- `validation-gates.ts`

Acceptance:

- A known official PDF plus parser failure produces `primary_extract_failed` and blocks a verdict.
- A successful official parse replaces conflicting graph-prior facts.
- Search snippets cannot mark an official-table field `not_disclosed`.

## FI2.2 — CleanMax primary evidence expansion

Extend the frozen official evidence and fact ledger to include:

- net debt: approximately ₹11,809 crore;
- project debt cost: approximately 8.4%;
- Power Sales EBITDA margin: 83.7%;
- RE Services EBITDA margin: 11.2%;
- Cash ROIC: 13.03%;
- weighted-average PPA tenure: 22.85 years;
- portfolio net debt/run-rate EBITDA framework: 5.0–5.5×;
- Q1 additions/capacity: 403 MW Power Sales and approximately 127 MW Services;
- Power Sales revenue: approximately ₹358 crore to ₹528 crore;
- RE Services revenue: approximately ₹41 crore to ₹300 crore;
- total commissioning: approximately 530 MW, retaining the segment split.

Add typed metrics:

- `cash_roic`
- `ppa_tenure_years`
- `leverage_guidance_low`
- `leverage_guidance_high`
- `segment_revenue`
- `segment_revenue_change`
- `capacity_addition_mw`

Every fact must carry period, segment/scope, measurement basis, source fact ID and primary-document provenance.

Implementation targets:

- `types.ts`
- `fact-extract.ts`
- `fact-project.ts`
- `calc-service.ts`
- CleanMax frozen fixture

Acceptance:

- The fixture retrieves every listed metric with the correct scope.
- No generic 12–15% IRR or 8–10% debt-cost assumption appears when Cash ROIC and project debt cost are present.

## FI2.3 — Deterministic business-mix and return calculations

Add approved calculations:

### Revenue bridge

- Power Sales increase: approximately ₹170 crore.
- RE Services increase: approximately ₹259 crore.
- Services share of the two-segment increase: approximately 60%.
- Power Sales share: approximately 40%.

Required interpretation:

> Growth was driven by both asset commissioning and a sharp increase in RE Services, with Services contributing the larger share of incremental revenue.

### Margin bridge

- Consolidated adjusted margin: approximately 70.6% to 59.4%.
- Both disclosed segment margins improved.
- The consolidated decline is therefore primarily a mix effect, subject to reconciliation residuals.
- The blended 59.4% margin must not be described as a stable unit-economic measure.

### Return/debt spread

- Cash ROIC minus project debt cost: approximately 4.6 percentage points.
- Label it a starting spread indicator, not equity IRR or cash available to equity.
- Require leverage, amortisation, tax, maintenance capex, DSCR/CFADS and cash-upstreaming evidence before an equity-return conclusion.

Implementation targets:

- `calc-service.ts`
- `arithmetic-contract.ts`
- `decision-evidence-contract.ts`
- `os-injection.ts`

## FI2.4 — CleanMax C&I renewables template

Create a company-specific template instead of relying only on generic infrastructure language.

Required operating model:

- commercial and industrial counterparties;
- disclosed corporate/data-centre customers only when present in evidence;
- customer concentration and credit quality;
- open-access approvals and regulatory changes;
- grid connectivity and evacuation;
- curtailment and availability;
- commissioning delays;
- contract enforcement, renewals and demand expansion;
- Power Sales versus RE Services economics.

Prohibited unless primary evidence supports it:

- government counterparties as the dominant customer model;
- state DISCOM payment delay as the default risk;
- generic sovereign/off-taker assumptions.

Implementation targets:

- `company-templates.ts`
- `concept-modules.ts`
- `os-injection.ts`
- company-template regression fixtures

## FI2.5 — New claim contracts

### Standalone PAT and dividend capacity

Prohibit treating standalone PAT as available dividend cash without evidence for:

- realised parent cash;
- subsidiary upstreaming;
- legal distributable reserves;
- parent liquidity;
- covenants and group capital requirements.

Required default:

> Consolidated accounts are more relevant for group economics. Standalone accounts help explain the parent entity but cannot substitute for consolidated cash flow or establish dividend capacity.

### Portfolio PAT compounding

Prohibit automatic `PAT compounds as debt amortises` claims for a growing portfolio.

Required test:

> PAT improves only if earnings from maturing projects grow faster than financing and depreciation from newly commissioned projects.

### Position sizing and coupon thresholds

No coupon, IRR or spread threshold may justify buying or increasing a position unless the approved model includes:

`project cash generation − interest − principal repayment − maintenance capex − tax = cash available to equity`

Also require DSCR/CFADS, refinancing risk, trapped SPV cash, net-debt trajectory and dilution assumptions.

Implementation targets:

- `decision-evidence-contract.ts`
- `claim-contract.ts`
- `integrity-contract.ts`
- `forward-valuation.ts`
- `verdict-schema.ts`

## FI2.6 — Verdict gate independent of ask classification

The current policy is too dependent on detecting an explicit decision ask.

New rule:

- If the draft contains a directional action or position-sizing statement, verdict eligibility must be evaluated even when the user asked only for analysis.
- If fresh primary evidence is incomplete, remove the action and emit the primary-retrieval fallback.
- Apply the gate to the assembled final answer, not only individual fields.
- Re-run after any deterministic rewrite because rewrites must not introduce actions.

Directional language includes:

- buy, add, accumulate, increase position;
- hold, no new capital;
- trim, reduce, sell, exit, avoid;
- small/large position and percentage sizing.

Acceptance:

- `Accumulate slowly` fails when the original ask is not classified as a decision ask.
- No agent-specific output shape bypasses the shared verdict gate.

## FI2.7 — Structural final-answer quality gate

Add a deterministic validator after financial rewriting and before streaming/persistence.

Block or repair:

- empty clauses such as `includes .`, `because .`, `approximately .`;
- empty bullets, headings, bridges and table cells;
- dangling punctuation and unresolved template tokens;
- duplicated correction/fallback sentences;
- contradictory actions;
- required sections containing no supported facts.

Fix the bridge formatter directly:

- If no bridge components exist, do not emit a bridge sentence.
- If some components exist, list only supported components.
- Never join an empty array into user-visible prose.

Implementation targets:

- new `final-quality-contract.ts`
- `decision-evidence-contract.ts`
- `gate-finance-output.ts`
- all final agent persistence/streaming paths

Acceptance:

- The exact sentence `The consolidated bridge includes .` is rejected.
- Final output is non-empty, grammatical and idempotent after a second gate pass.

## FI2.8 — End-to-end failed-response replay

Create a frozen regression containing:

- the original user ask;
- official CleanMax presentation evidence/HTML/PDF snapshot;
- simulated successful parse and simulated parser failure;
- graph-prior facts;
- the complete failed generated response;
- expected fact ledger, calculations, violation codes and final response properties.

Required test paths:

1. Primary parse succeeds: official facts override graph-prior data.
2. Primary discovered but parse fails: no decision is issued.
3. Draft contains all reported bad claims: every one receives a typed violation.
4. Final assembled response passes financial and structural gates.
5. Explorer, Analyst, Advisor, Validator, Explainer and Executor return the same evidence status and verdict eligibility.

Forbidden final claims:

- standalone PAT as dividend-capacity proxy;
- government counterparties/DISCOM as default CleanMax risk;
- growth mainly commissioning-led;
- blended 59% margin as stable exceptional quality;
- disclosed Cash ROIC/debt cost called unavailable;
- generic 12–15% IRR or 8–10% debt-cost assumptions;
- coupon below 11% justifies a larger position;
- PAT automatically compounds as debt amortises;
- any directional recommendation with incomplete primary evidence;
- malformed bridge prose.

## FI2.9 — Release and production observability

Add release counters for:

- primary-document discovery rate;
- primary fetch and extraction success;
- fields extracted per primary document;
- graph-prior fallback frequency;
- verdicts blocked for incomplete fresh evidence;
- structural final-quality failures;
- agent/path-specific gate bypasses.

Release policy:

- The failed-response replay becomes a permanent ship gate.
- Any unsupported action or malformed output fails release.
- A retrieval regression and a reasoning regression remain separately owned.
- Production canary responses record policy version, deployment SHA and gate-run ID.

## Delivery order

1. Verify deployed SHA and trace the failed response through its exact agent/output path.
2. Add authority states and gate-run metadata.
3. Expand the CleanMax primary fixture and typed facts.
4. Add revenue-mix, margin-mix and Cash-ROIC/debt-spread calculations.
5. Add the CleanMax C&I operating template.
6. Add standalone-dividend, portfolio-PAT and coupon/position-sizing claim gates.
7. Make verdict eligibility draft-driven, not only intent-driven.
8. Add the structural final-quality gate and repair the empty bridge formatter.
9. Build the full failed-response replay and cross-agent tests.
10. Add production counters and permanent release gates.
11. Run type, lint, all finance audits, full application regression and production build.
12. Deploy, verify the reported SHA and rerun the original evaluation unchanged.

## Definition of done

FI2 is complete when:

- all disclosed CleanMax facts listed in FI2.2 are extracted from the frozen primary source;
- primary fetch/extraction failure blocks every directional recommendation;
- graph-prior facts cannot satisfy fresh decision evidence;
- revenue and margin explanations use segment bridges;
- company risks match CleanMax’s C&I operating model;
- standalone PAT is never used as dividend-capacity evidence without parent-cash proof;
- Cash ROIC and project debt cost replace generic return/coupon assumptions;
- position sizing requires cash available to equity and downside valuation;
- growing-portfolio PAT claims include new financing and depreciation;
- malformed output cannot be streamed or persisted;
- the exact failed response is fully caught by typed violations;
- all finance agents share the same authority state, calculations and verdict eligibility;
- the permanent ship gate, application tests and production canary pass on the deployed commit.
