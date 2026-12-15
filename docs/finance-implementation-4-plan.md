# Finance Implementation 4 — end-to-end numerical integrity

Status: implemented and regression-verified

## Objective

Make the finance pipeline fail closed when units, periods, scopes, accounting bases, or source facts conflict. A fluent answer must never repair or override a polluted ledger.

## Release blockers

1. INR million/billion/lakh values are normalized to crore before projection or calculation.
2. Materially contradictory current facts quarantine the affected metric.
3. PAT attributable to owners, consolidated PAT, and NCI reconcile with signs and periods intact.
4. Revenue and EBITDA calculations require compatible period, scope, and basis.
5. EV uses market capitalisation plus verified net debt; P/E uses compatible owner earnings.
6. Price ranges require a valuation/cash-flow or technical basis, not merely a live quote.
7. Cash-generation claims require OCF/FCF/CFADS evidence.
8. The exact 4.5/10 failure replay passes from raw evidence through final output.

## Workstreams

- Canonical money normalization and fact identity.
- Compatible fact selection and contradiction quarantine.
- Deterministic PAT reconciliation, TTM P/E, EV, margin, leverage and range-position calculations.
- General numerical claim validation against the calculation ledger.
- Evidence-qualified price recommendations and cash-language enforcement.
- End-to-end raw-evidence regression in the permanent ship gate.

## Verification

- TypeScript and targeted lint.
- All prior finance implementation audits.
- FI4 raw-evidence replay.
- Permanent finance ship gate.
- Production build.

## Completion record

- Canonical INR normalization now converts million, billion, lakh and trillion amounts to crore at projection/calculation boundaries.
- Compatible fact groups are checked for material conflicts; conflicted valuation inputs are quarantined.
- Period-specific owner PAT extraction no longer mistakes `Q1`/`FY26` tokens for monetary values.
- Deterministic calculations now cover owner-PAT/NCI reconciliation, TTM owner earnings, P/E and 52-week-range position.
- The final numerical contract corrects owner PAT, segment unit errors, net debt, P/E, range position and unmatched leverage-growth claims.
- Entry ranges require a valuation/equity-return/technical model even when a market quote exists.
- The complete 4.5/10 raw-evidence replay is included in the permanent ship gate.
