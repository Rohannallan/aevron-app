# Finance Implementation 3 — metric identity and decision consistency

Status: implemented and regression-verified  
Source: post-FI2 CleanMax evaluation, score 8/10  
Depends on: FI2 commit `77ecf98`

## Objective

Ensure that a retrieved number retains its exact financial identity—metric, numerator, denominator, unit, period, scope, accounting basis and shareholder category—from primary evidence through calculation and final prose. Eliminate recommendations that contradict an evidence-withheld verdict.

## Release blockers

1. Market-cap/EBITDA must never be labelled EV/EBITDA.
2. `No capital-allocation decision` must never coexist with staged-entry, starter-position or accumulation advice.

## Workstreams

### FI3.1 Valuation identity

- Add enterprise value as a deterministic stored calculation.
- Validate every EV/EBITDA claim against `(market cap + net debt) / compatible EBITDA`.
- Validate every market-cap/EBITDA claim against `market cap / compatible EBITDA`.
- Rewrite a mislabelled 7.8× EV/EBITDA claim to the supported 13.8× current EV/annualised EBITDA.
- Keep current EV/FY28 guidance separate from a future FY28 EV using guided debt.
- Reject valuation labels that omit net debt while calling the result EV.

### FI3.2 Scope and ratio identity

- Represent Power Sales, Services and total portfolio capacity separately.
- Store ratio numerator, denominator, accounting basis and scope.
- Distinguish cash SG&A/adjusted EBITDA from SG&A/total income.
- Prevent quarterly finance cost from being labelled debt or annualised debt.

### FI3.3 Comparison compatibility

- Add shareholder categories: promoter foreign entity, public FPI and other.
- Permit ownership trends only within the same category across two dates.
- Store comparison type: sequential, year-over-year or multi-year.
- Rewrite June 2025→June 2026 debt-cost movement as year-over-year.

### FI3.4 Consolidation and FY28 sensitivity

- Expand the consolidation bridge to include revenue/profit eliminations, SPV economics, subsidiary costs and NCI.
- Do not claim a full reconciliation when elimination data is missing.
- Use gross interest-bearing debt—not net debt—as the finance-cost base.
- Require reported EBITDA or an explicit adjusted-to-reported bridge.
- Require asset additions, commissioning timing, technology mix and useful-life assumptions for depreciation.
- Label incomplete PAT output as a preliminary sensitivity and prohibit confidence claims such as `without heroic assumptions`.

### FI3.5 Peers, concentration and NCD proceeds

- Peer ranges require named, dated, period-matched comparable observations.
- Remove generic peer ranges when verified peer rows are absent.
- Treat data-centre concentration as both near-term contracted support and future concentration risk.
- Model NCD use of proceeds: new debt, refinancing, repayments and retained cash.
- Default to gross-debt exposure before use-of-proceeds assumptions; never add the facility to net debt automatically.

### FI3.6 Cumulative commissioning and final action consistency

- Replace single-quarter MW falsifiers with cumulative target progress.
- Track commissioned MW, stabilised MW, availability, EBITDA added and net debt per MW.
- Expand directional language to staggered entry, starter position, gradual accumulation, entry across quarters and initial allocation.
- When a decision is withheld, remove all directional allocation language from the assembled final response.

## Regression fixture

The permanent FI3 replay will include every reported defect:

- 7.8× labelled EV/EBITDA;
- 3,493 MW labelled total capacity;
- incomplete consolidation explanation and ₹2,547 crore annualised-debt misclassification;
- SG&A denominator mislabelling;
- foreign-promoter/FPI category mismatch;
- year-over-year debt cost labelled sequential;
- under-specified FY28 PAT model and overconfident conclusion;
- unverified 10–14× peer range;
- concentration described only as an accelerant;
- automatic 16% net-debt increase from the NCD;
- arbitrary Q2 commissioning threshold;
- decision-withheld followed by staggered entry.

## Delivery order

1. Implement valuation-identity and final-action release blockers.
2. Add capacity, ratio, ownership and period types/extraction.
3. Add consolidation and FY28 sensitivity contracts.
4. Add peer, concentration, NCD and cumulative commissioning contracts.
5. Add FI3 replay and permanent release gate.
6. Run TypeScript, lint, all finance gates and production build.

## Definition of done

- Current EV and both current valuation denominators are calculated and correctly labelled.
- No supported-but-wrong valuation multiple survives final validation.
- Capacity, SG&A, ownership and debt-cost trends retain their correct scope/category/period.
- FY28 PAT remains explicitly preliminary until its debt and depreciation bridges are sufficient.
- Unverified peers and arbitrary quarterly falsifiers are removed.
- NCD debt impact is conditional on use of proceeds.
- Decision-withheld answers contain no allocation action.
- The complete 8/10 failed-response replay passes the permanent ship gate.

## Completion record

- Added deterministic enterprise value and EV/EBITDA identity enforcement.
- Added typed ratio denominator, ownership-category and comparison-period fields plus extraction.
- Added FY28 model sufficiency assessment and preliminary-only prompt enforcement.
- Added conditional NCD use-of-proceeds calculation and cumulative commissioning progress.
- Added final decision/allocation consistency enforcement.
- Added `finance-implementation-3-audit.ts` to the permanent finance ship gate; all finance audits pass.
