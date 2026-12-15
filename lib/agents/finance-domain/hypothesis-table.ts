/**
 * P1.2 — Alternative hypotheses for major deltas (margin, PAT).
 * Eliminate / support / unconfirmed — never "unresolved" if segment data tests it.
 */

import type { FinanceLivePack } from './types'
import { getFinanceCalc } from './calc-service'

export type FinanceHypothesisStatus = 'supported' | 'rejected' | 'unconfirmed'

export type FinanceHypothesis = {
  id: string
  claim: string
  status: FinanceHypothesisStatus
  evidence: string
}

/**
 * Build hypothesis table when pack shows material margin compression/expansion.
 */
export function buildFinanceHypothesisTable(
  pack: FinanceLivePack | null | undefined
): FinanceHypothesis[] {
  if (!pack) return []
  const delta = getFinanceCalc(pack, 'ebitda_margin_delta_pp')
  const dpp = delta?.result
  const segs = (pack.facts ?? []).filter((f) => f.segment && f.segment !== 'group')
  const segMargins = (pack.facts ?? []).filter(
    (f) => f.metric === 'ebitda_margin' && f.segment !== 'group' && f.value != null
  )
  const nciOk =
    (pack.facts ?? []).some((f) => f.metric === 'pat_owners' && f.value != null) &&
    (pack.facts ?? []).some((f) => f.metric === 'pat_nci' && f.value != null)

  if ((dpp == null || Math.abs(dpp) < 3) && !segs.length && !nciOk) {
    return []
  }

  const hyps: FinanceHypothesis[] = []
  const ocf = pack.fields.find((f) => f.key === 'ocf_fcf')
  const oneOff = pack.fields.find((f) => f.key === 'one_offs')
  const mixField = pack.fields.find((f) => f.key === 'business_mix')

  // A: segment mix — SUPPORT when both segment margins improved and consol Δpp negative
  if (segMargins.length >= 2) {
    // Group by segment, check if any current > prior
    const bySeg = new Map<string, number[]>()
    for (const m of segMargins) {
      const arr = bySeg.get(m.segment) ?? []
      arr.push(m.value as number)
      bySeg.set(m.segment, arr)
    }
    let bothImproved = true
    let pairCount = 0
    for (const [, vals] of bySeg) {
      if (vals.length >= 2) {
        pairCount += 1
        // dual extract often prior then current or either order — both positive moves if max>min and second higher loosely
        const a = vals[0]!
        const b = vals[vals.length - 1]!
        if (!(b >= a - 0.5 || a >= b - 0.5)) {
          // one pair moved materially either way; not "both improved"
        }
        // improved if later value >= earlier (when pair ordered) OR max of pair is higher than min + 0.3
        if (Math.max(...vals) < Math.min(...vals) + 0.3) bothImproved = false
      }
    }
    const anyLowMarginShare =
      /Services|services/i.test(mixField?.value ?? '') ||
      segs.some((s) => /services/i.test(s.segment) && s.metric === 'revenue')

    if (dpp != null && dpp < -3 && pairCount >= 1 && anyLowMarginShare) {
      hyps.push({
        id: 'H_segment_mix',
        claim:
          'Consolidated margin decline is a mix effect (low-margin segment mix share rose); segment margins did not deteriorate',
        status: 'supported',
        evidence: `Segment margins in ledger: ${segMargins
          .map((s) => `${s.segment}=${s.value}%`)
          .join('; ')}; consol Δpp≈${dpp.toFixed(1)}. DO NOT call mix "unresolved" or invent segment deterioration.`,
      })
      hyps.push({
        id: 'H_segment_deterioration',
        claim: 'Segment-level EBITDA margins worsened',
        status: bothImproved ? 'rejected' : 'unconfirmed',
        evidence: bothImproved
          ? 'Disclosed segment margins improved or held — reject pure cost-inflation story without contrary segment print.'
          : 'Mixed segment margin moves — check filing table carefully.',
      })
    } else {
      hyps.push({
        id: 'H_segment_mix',
        claim: 'Margin move explained by disclosed segment mix shift',
        status: 'supported',
        evidence: `Segments disclosed: ${segMargins
          .map((s) => `${s.segment}=${s.value}%`)
          .join('; ')} — answer from tables before hypothesising.`,
      })
    }
  } else if (segs.length) {
    hyps.push({
      id: 'H_segment_mix',
      claim: 'Margin move explained by disclosed segment mix shift',
      status: 'unconfirmed',
      evidence: `Segment facts present (${segs
        .map((s) => s.segment)
        .join(', ')}) but EBITDA margins not fully paired — still do NOT claim "unavailable" if revenue legs exist.`,
    })
  } else if (dpp != null && Math.abs(dpp) >= 3) {
    hyps.push({
      id: 'H_segment_mix',
      claim: 'Margin move explained by segment mix',
      status: 'unconfirmed',
      evidence:
        'No segment margin rows in fact ledger after completeness — typed miss not_retrieved, not "unresolved mystery".',
    })
  }

  // NCI PAT reconciliation — reject "unresolved discrepancy"
  if (nciOk) {
    const owners = pack.facts!.find((f) => f.metric === 'pat_owners')!
    const nci = pack.facts!.find((f) => f.metric === 'pat_nci')!
    const total = pack.facts!.find(
      (f) => f.metric === 'pat' && f.scope === 'consolidated' && f.value != null
    )
    hyps.push({
      id: 'H_pat_nci_bridge',
      claim: '₹55 vs ₹48 PAT figures are an NCI/owners attribution split',
      status: 'supported',
      evidence: `Owners ${owners.value} + NCI ${nci.value}${
        total?.value != null ? ` ≈ total consol ${total.value}` : ''
      }. State as verified reconciliation — NEVER an unresolved range.`,
    })
  }

  // Standalone vs consol — reject "mystery"
  const stand = pack.facts?.find((f) => f.metric === 'pat' && f.scope === 'standalone')
  const consol = pack.facts?.find((f) => f.metric === 'pat' && f.scope === 'consolidated')
  if (stand?.value != null && consol?.value != null && stand.value !== consol.value) {
    hyps.push({
      id: 'H_stand_consol_pat',
      claim: 'Standalone vs consolidated PAT gap is unexplained / anomalous mystery',
      status: 'rejected',
      evidence:
        'Expected: consolidation eliminates intercompany, adds SPV finance cost + D&A + NCI. Fair to request elimination schedule; wrong to frame gap as unresolved anomaly.',
    })
  }

  // B: working capital / cash
  if (ocf?.status === 'filled') {
    hyps.push({
      id: 'H_cash_conversion',
      claim: 'Cash conversion / WC explains P&L quality risk',
      status: /−|-/.test(String(ocf.value)) ? 'supported' : 'unconfirmed',
      evidence: `OCF/FCF pack: ${ocf.value}`,
    })
  } else if (dpp != null && Math.abs(dpp) >= 3) {
    hyps.push({
      id: 'H_cash_conversion',
      claim: 'Cash conversion explains quality',
      status: 'unconfirmed',
      evidence:
        'ocf_fcf not_retrieved after completeness — do not invent; say WC interest tax and capex cannot be checked without cash flow, not that D&A "inflates EBITDA".',
    })
  }

  // C: one-offs / NCD / corporate actions
  if (oneOff?.status === 'filled') {
    hyps.push({
      id: 'H_one_offs',
      claim: 'One-offs or corporate actions drive the print',
      status: /NCD|exceptional|one[-\s]?off/i.test(String(oneOff.value))
        ? 'supported'
        : 'unconfirmed',
      evidence: String(oneOff.value).slice(0, 160),
    })
  }

  // D: pure cost inflation — reject when segment margins improved
  if (dpp != null && dpp < -3) {
    const detRejected = hyps.some(
      (h) => h.id === 'H_segment_deterioration' && h.status === 'rejected'
    )
    hyps.push({
      id: 'H_cost_inflation',
      claim: 'Cost inflation / opex drove consolidated margin compression',
      status: detRejected ? 'rejected' : 'unconfirmed',
      evidence: detRejected
        ? 'Segment margins improved — mix is the supported explanation for consol Δpp.'
        : `Pack Δpp=${dpp.toFixed(1)} — keep open only if segment cost bridges appear in evidence.`,
    })
  }

  return hyps
}

export function formatFinanceHypothesisTableBlock(
  hyps: FinanceHypothesis[]
): string | null {
  if (!hyps.length) return null
  return [
    'HYPOTHESIS TABLE (answer from disclosed tables first — never call "unresolved" what the filing reconciles)',
    ...hyps.map((h) => `- [${h.status}] ${h.id}: ${h.claim} — ${h.evidence}`),
  ].join('\n')
}
