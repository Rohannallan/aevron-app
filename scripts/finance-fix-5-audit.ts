/**
 * Fix-5 — arithmetic hard gate + prior-period Δpp fail-closed.
 * Run: node --import tsx scripts/finance-fix-5-audit.ts
 */

import {
  computeImpliedEbitdaMargin,
  computePriorEbitdaMargin,
  computeMarginDeltaPp,
  enforceFinanceArithmeticContract,
  enforceFinanceClaimContract,
  applyFinanceOutputGate,
  buildExplorerFinancePhraseBlock,
  buildFinancePrivateCompanyGateBlock,
  buildFinanceConceptBlock,
  detectFinanceMode,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  buildFinanceLivePackStub,
  listingMetaForAlias,
  FINANCE_MARGIN_TOLERANCE_PP,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

function buildPack(evidence: string): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: evidence,
  })
  let fields = extractFinanceLiveFields(`${ask}\n\n${evidence}`, 'company', {
    valuationAsk: true,
    entityHint: 'Clean Max Enviro',
  }).fields
  fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
  fields = applyUserStatedPriceToFields(fields, ask)
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

async function main(): Promise<void> {
  console.log('=== FIX-5 ARITHMETIC HARD GATE + PRIOR Δpp AUDIT ===\n')

  // ── 1. Implied margin from pack revenue + EBITDA (same period) ────────────
  const marginPack = buildPack(
    'Clean Max Enviro Energy Solutions Q1 FY27 revenue ₹832 crore. Q1 FY27 EBITDA ₹494 crore.'
  )
  const implied = computeImpliedEbitdaMargin(marginPack)
  assert(implied != null, 'implied: pack with revenue+EBITDA yields a margin')
  assert(
    implied != null && Math.abs(implied.marginPct - 59.375) < 0.5,
    'implied: 494/832 → ~59.4%'
  )
  assert(FINANCE_MARGIN_TOLERANCE_PP === 3, 'implied: tolerance is ±3pp')
  assert(
    computePriorEbitdaMargin(marginPack) == null,
    'implied: no prior fields → prior margin null'
  )
  assert(
    computeMarginDeltaPp(marginPack) == null,
    'implied: no prior → delta null'
  )

  const noRevenuePack = buildPack('Q1 EBITDA ₹494 crore only, no topline stated')
  assert(
    computeImpliedEbitdaMargin(noRevenuePack) == null,
    'implied: EBITDA without revenue → null (gate stays open)'
  )
  assert(
    computeImpliedEbitdaMargin(null, { revenue: 832, ebitda: 494 }) != null &&
      Math.abs(
        computeImpliedEbitdaMargin(null, { revenue: 832, ebitda: 494 })!.marginPct -
          59.375
      ) < 0.1,
    'implied: metrics extract fallback works without pack'
  )

  // ── 2. Wrong current margin → rewritten to computed figure ────────────────
  const wrongMargin = enforceFinanceArithmeticContract({
    text: 'Growth is strong. EBITDA margin was ~40% in Q1, which is a concern. Capex continues.',
    message: ask,
    pack: marginPack,
  })
  assert(
    wrongMargin.violations.some((v) => v.code === 'margin_arithmetic_mismatch'),
    'gate: ~40% vs implied ~59.4% flags margin_arithmetic_mismatch'
  )
  assert(wrongMargin.rewritten, 'gate: wrong margin body is rewritten')
  assert(/59\.4/.test(wrongMargin.text), 'gate: rewritten body carries computed ~59.4%')
  assert(!/~40\s*%/.test(wrongMargin.text), 'gate: false ~40% claim gone from body')
  assert(
    /Growth is strong/.test(wrongMargin.text) && /Capex continues/.test(wrongMargin.text),
    'gate: unrelated sentences survive rewrite'
  )
  assert(
    /prior-period margin is not in the pack/i.test(wrongMargin.text),
    'gate: replacement explains why no pp claim when prior missing'
  )

  // ── 3. False pp compression on a wrong endpoint → stripped + computed ─────
  const falsePp = enforceFinanceArithmeticContract({
    text: 'EBITDA margin compressed 31 percentage points from ~71% to ~40% this quarter.',
    message: ask,
    pack: marginPack,
  })
  assert(
    falsePp.violations.some((v) => v.code === 'margin_arithmetic_mismatch'),
    'gate: from ~71% to ~40% (implied ~59.4%) flagged'
  )
  assert(
    !/31\s*percentage/.test(falsePp.text) && !/~40\s*%/.test(falsePp.text),
    'gate: false pp claim + wrong endpoint stripped'
  )
  assert(/59\.4/.test(falsePp.text), 'gate: computed margin replaces the false claim')
  assert(
    /prior-period margin is not in the pack/i.test(falsePp.text),
    'gate: no prior in pack → no pp claim language'
  )

  // ── 4. FAIL-CLOSED: bare pp / plausible prior with no prior pack ──────────
  const failClosedTransition = enforceFinanceArithmeticContract({
    text: 'EBITDA margin compressed 12 percentage points from ~71% to ~59%.',
    message: ask,
    pack: marginPack,
  })
  assert(
    failClosedTransition.violations.some((v) => v.code === 'margin_arithmetic_mismatch'),
    'gate: from ~71% to ~59% without pack prior → FAIL CLOSED'
  )
  assert(failClosedTransition.rewritten, 'gate: transition pp claim rewritten')
  assert(
    !/12\s*percentage/.test(failClosedTransition.text) &&
      !/~71\s*%/.test(failClosedTransition.text),
    'gate: inventable prior/pp stripped'
  )

  const correctSingle = enforceFinanceArithmeticContract({
    text: 'EBITDA margin is ~59% on Q1 numbers.',
    message: ask,
    pack: marginPack,
  })
  assert(
    correctSingle.violations.length === 0 && correctSingle.rewritten === false,
    'gate: correct single margin untouched'
  )

  const barePp = enforceFinanceArithmeticContract({
    text: 'Margins compressed 12 percentage points year over year.',
    message: ask,
    pack: marginPack,
  })
  assert(
    barePp.violations.some((v) => v.code === 'margin_arithmetic_mismatch'),
    'gate: bare pp claim without pack prior → FAIL CLOSED'
  )
  assert(
    !/12\s*percentage/.test(barePp.text),
    'gate: bare 12pp stripped from body'
  )
  assert(
    /prior-period margin is not in the pack/i.test(barePp.text),
    'gate: bare pp rewritten with pack-implied current + no-pp note'
  )

  // Qualitative "margin contraction" without a numeric pp — also fail-closed
  const bareQual = enforceFinanceArithmeticContract({
    text: 'That margin contraction deserves attention if RE Services is dilutive.',
    message: ask,
    pack: marginPack,
  })
  assert(
    bareQual.violations.some((v) => v.code === 'margin_arithmetic_mismatch'),
    'gate: qualitative margin contraction without pack prior → FAIL CLOSED'
  )
  assert(
    !/That margin contraction deserves attention/i.test(bareQual.text),
    'gate: bare contraction sentence stripped'
  )

  assert(
    enforceFinanceArithmeticContract({
      text: 'EBITDA margin was ~40% in Q1.',
      message: ask,
      pack: noRevenuePack,
    }).violations.length === 0,
    'gate: no revenue in pack → no margin flags (fail open)'
  )

  // ── 4b. CleanMax fixture: prior packed → pack-computed ~11pp allowed path ─
  const yoyEvidence = `
Clean Max Enviro Q1 FY27 results table:
Revenue from Operations ₹832 crore ₹402 crore
Adjusted EBITDA ₹494 crore ₹284 crore
Q1 FY27 vs Q1 FY26.
`
  const yoyPack = buildPack(yoyEvidence)
  const prior = computePriorEbitdaMargin(yoyPack)
  const yoyDelta = computeMarginDeltaPp(yoyPack)
  assert(prior != null, 'yoy: prior margin extracted')
  assert(
    prior != null && Math.abs(prior.marginPct - (284 / 402) * 100) < 0.5,
    'yoy: prior ≈ 70.6% (284/402)'
  )
  assert(yoyDelta != null, 'yoy: delta computed')
  assert(
    yoyDelta != null && Math.abs(Math.abs(yoyDelta.deltaPp) - 11.2) < 0.6,
    'yoy: |Δpp| ≈ 11.2'
  )

  // Bare invented 25pp with prior packed → rewrite to pack delta
  const wrongDelta = enforceFinanceArithmeticContract({
    text: 'The EBITDA margin compression of ~25 percentage points is the key tension.',
    message: ask,
    pack: yoyPack,
  })
  assert(
    wrongDelta.violations.some((v) => v.code === 'margin_arithmetic_mismatch'),
    'yoy: wrong 25pp flagged'
  )
  assert(/pack-computed/i.test(wrongDelta.text), 'yoy: rewritten to pack-computed delta')
  assert(!/25\s*percentage/.test(wrongDelta.text), 'yoy: false 25pp gone')

  // Correct ~11pp with prior packed → allow (within ±3pp of |delta|)
  const goodDelta = enforceFinanceArithmeticContract({
    text: `EBITDA margin is ~59.4%. The pack shows ~11 percentage point compression vs prior.`,
    message: ask,
    pack: yoyPack,
  })
  assert(
    goodDelta.violations.length === 0 && goodDelta.rewritten === false,
    'yoy: ~11pp within pack delta tolerance → untouched'
  )

  // Table can show pack prior/delta instead of forever refused
  const tableIn = enforceFinanceArithmeticContract({
    text: '| EBITDA Margin | 40% | 71% | -31pp |',
    message: ask,
    pack: yoyPack,
  })
  assert(tableIn.rewritten, 'yoy: bad table rewritten')
  assert(/pack-implied/i.test(tableIn.text), 'yoy: table has pack-implied current')
  assert(/pack-computed/i.test(tableIn.text), 'yoy: table has pack-computed Δ')

  // Table without prior still refuses pp
  const tableNoPrior = enforceFinanceArithmeticContract({
    text: '| EBITDA Margin | 40% | 71% | -31pp |',
    message: ask,
    pack: marginPack,
  })
  assert(/pp claim refused/i.test(tableNoPrior.text), 'gate: no prior → table pp refused')

  // ── 5. Idempotence + Fix-1 path wiring ────────────────────────────────────
  const again = enforceFinanceArithmeticContract({
    text: wrongMargin.text,
    message: ask,
    pack: marginPack,
  })
  assert(
    again.violations.length === 0 && again.rewritten === false,
    'gate: rewrite is idempotent'
  )
  const viaContract = enforceFinanceClaimContract({
    text: 'NSE:CLEANMAX is listed. EBITDA margin was ~40% in Q1. EV/EBITDA cannot be stated this turn — market_cap not_retrieved.',
    message: ask,
    pack: marginPack,
  })
  assert(
    viaContract.violations.some((v) => v.code === 'margin_arithmetic_mismatch') &&
      /59\.4/.test(viaContract.text),
    'wiring: enforceFinanceClaimContract runs the arithmetic gate'
  )
  const viaGate = applyFinanceOutputGate({
    text: 'EBITDA margin sits around 40% per my read.',
    message: ask,
    pack: marginPack,
  })
  assert(
    !viaGate.ok &&
      viaGate.violations.some((v) => v.code === 'margin_arithmetic_mismatch') &&
      /59\.4/.test(viaGate.rewrittenText),
    'wiring: applyFinanceOutputGate (Fix-1 path) also runs arithmetic'
  )

  // CleanMax contradiction: table refuses + prose 11pp without prior must not both ship
  const contradiction = enforceFinanceArithmeticContract({
    text: [
      '| Metric | Q1 FY27 | Q1 FY26 | YoY |',
      '| EBITDA Margin | ~59% | prior not_retrieved | pp claim refused |',
      '',
      'The EBITDA margin compression of ~11 percentage points is the single most important unanswered question.',
    ].join('\n'),
    message: ask,
    pack: marginPack,
  })
  assert(
    contradiction.violations.some((v) => v.code === 'margin_arithmetic_mismatch'),
    'cleanmax: prose 11pp without prior pack is gated'
  )
  assert(
    !/~11\s*percentage/.test(contradiction.text),
    'cleanmax: inventable 11pp must not remain in user-facing body'
  )

  // ── 6. Prompt shrink checks ───────────────────────────────────────────────
  const phrase = buildExplorerFinancePhraseBlock(detectFinanceMode(ask), ask)
  assert(
    /FINANCE HEADER/.test(phrase) && /authoritative/i.test(phrase),
    'shrink: explorer phrase names FINANCE HEADER authority'
  )
  assert(
    /narrate below/i.test(phrase) && /never restate/i.test(phrase),
    'shrink: explorer phrase demotes to narrate-below, no restating'
  )
  const voiceSection = phrase.split('FINANCE LIVE FIELD CHECKLIST')[0] ?? phrase
  assert(
    (voiceSection.match(/Forbidden/g) ?? []).length <= 1,
    'shrink: single Forbidden list in explorer voice (essays collapsed)'
  )
  assert(
    /do NOT ask them to restate/.test(phrase) &&
      /LISTING FACT/.test(phrase) &&
      /VALUATION COMPUTE/.test(phrase) &&
      /Analysis asks/.test(phrase),
    'shrink: fail-closed rules kept (mark / FACT / COMPUTE / analysis scope)'
  )
  const gateBlock = buildFinancePrivateCompanyGateBlock()
  assert(
    /FINANCE HEADER/.test(gateBlock) && /authoritative/i.test(gateBlock),
    'shrink: private gate demotes to header/compute authority'
  )
  assert(
    gateBlock.split('\n').length <= 8,
    'shrink: private gate compact (≤8 lines, was 11)'
  )
  assert(
    /Unlisted ≠/.test(gateBlock) && /unknown ≠ unlisted/i.test(gateBlock),
    'shrink: private gate keeps hard unlisted rules'
  )
  const concepts = buildFinanceConceptBlock('company')
  assert(
    /FINANCE HEADER/.test(concepts) && /narrate below/i.test(concepts),
    'shrink: concepts reference header authority'
  )
  assert(
    /no invented pp compression/i.test(concepts),
    'shrink: valuation concept encodes margin arithmetic rule'
  )

  console.log('\nFix-5 audit: complete')
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
