# Finance Implementation 5 — authoritative valuation bridge

Status: implemented and regression-verified

## Objective

Route every valuation, leverage, margin, cash-flow and ownership conclusion through one provenance-aware ledger and one deterministic enterprise-value-to-equity bridge.

## Release blockers

1. Primary filing/presentation facts outrank market-vendor and media facts; secondary variance is retained, not silently substituted.
2. Every EBITDA multiple names its denominator: reported TTM, adjusted quarterly annualised, management run-rate or guidance.
3. Every scenario enforces `EV = EBITDA × multiple`, `equity = EV − net debt`, and `price = equity ÷ diluted shares`.
4. Disclosed margins and recomputed margins coexist as separate rows; discrepancies are surfaced.
5. Disclosed leverage and recomputed leverage coexist as separate rows; denominator mismatch is surfaced.
6. OCF/FCF retains annual, quarterly or TTM period and definition.
7. Ownership trends require the same ownership category across two dates.
8. A claimed multiple must agree with its stated EV and EBITDA arithmetic.

## Verification

- Replay the wrong ₹2 crore EV bridge and EV/share scenario table.
- Replay the 21× claim paired with ₹27,243 crore EV and ₹12,800 crore EBITDA.
- Replay 4.76× disclosed leverage beside 5.98× Q1 annualised leverage.
- Replay the 50% reported-versus-59.4% recomputed margin discrepancy.
- Replay FY26-versus-TTM OCF/FCF labels and promoter/FPI category mismatch.
- Add FI5 to the permanent finance ship gate.

## Completion record

- Added provenance scoring so official filings and presentations outrank market vendors and media while retaining secondary-source variance.
- Added explicit disclosed-versus-recomputed EBITDA margin and leverage rows.
- Added a post-generation scenario validator enforcing EV, net debt, equity value, shares and implied price.
- Added cash-flow period enforcement and broader same-category ownership protection.
- Added arithmetic validation for externally asserted EV/EBITDA figures, including the inconsistent ₹27,243/₹12,800/21× example.
- Added the FI5 replay to the permanent finance ship gate; FI1–FI5 and all legacy gates pass.
