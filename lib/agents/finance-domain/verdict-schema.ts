/**
 * Advisor finance verdict schema — decision mode only.
 */

import type { FinanceVerdict, FinanceVerdictAction } from './types'

export const FINANCE_VERDICT_ACTIONS: FinanceVerdictAction[] = [
  'add',
  'hold',
  'trim',
  'exit',
  'wait',
  'avoid',
  'no_new_capital',
]

export function buildAdvisorFinanceVerdictPromptBlock(livePackEmpty: boolean): string {
  return `FINANCE VERDICT MODE (required — decision support under assumptions, not regulated personal advice)

Emit finance_verdict in your JSON with ALL fields:
- action: add | hold | trim | exit | wait | avoid | no_new_capital
- urgency: now | into_next_catalyst | only_after_proof_point
- horizon: string
- conviction: high | medium | low (on the judgment)
- thesis_one_liner: one sentence
- assumptions: 2–4 strings
- falsifier: one concrete reverse condition
- live_anchors: 2–5 figures with period/source from LIVE PACK only
- graph_delta: what changed vs prior captures (or "no prior")
- mode_basis: fundamental | technical | sector | mixed | company
- do_not_do: explicit anti-action
- next_proof_point: single catalyst/disclosure to watch
- disclaimer_frame: short decision-support disclaimer

ACTION DEFINITIONS:
- add = increase exposure under assumptions
- hold = keep; don't add meaningfully
- trim = reduce; thesis not fully dead
- exit = close
- wait = no trade; missing proof or setup
- avoid = don't initiate
- no_new_capital = can hold existing; no fresh buy until X

GATES:
${
  livePackEmpty
    ? '- LIVE PACK EMPTY: action MUST be wait or no_new_capital. State blockers. Do not add/exit.'
    : '- No add/exit on high conviction if anchors are mostly inference.'
}
- Technical basis requires invalidation in falsifier or do_not_do.
- Map recommendation: add→yes-ish, exit/avoid→no, wait/no_new_capital/hold→not_yet or yes with hold framing, reframe if question is wrong.

Keep existing recommendation + recommendation_reasoning fields in sync with finance_verdict.action.`
}

export function parseFinanceVerdict(raw: unknown): FinanceVerdict | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const action = String(o.action ?? '') as FinanceVerdictAction
  if (!FINANCE_VERDICT_ACTIONS.includes(action)) return null
  const urgency = String(o.urgency ?? 'only_after_proof_point')
  const conviction = String(o.conviction ?? 'low')
  return {
    action,
    urgency:
      urgency === 'now' || urgency === 'into_next_catalyst' || urgency === 'only_after_proof_point'
        ? urgency
        : 'only_after_proof_point',
    horizon: String(o.horizon ?? '').slice(0, 200),
    conviction: conviction === 'high' || conviction === 'medium' || conviction === 'low' ? conviction : 'low',
    thesis_one_liner: String(o.thesis_one_liner ?? '').slice(0, 400),
    assumptions: Array.isArray(o.assumptions) ? o.assumptions.map(String).slice(0, 6) : [],
    falsifier: String(o.falsifier ?? '').slice(0, 400),
    live_anchors: Array.isArray(o.live_anchors) ? o.live_anchors.map(String).slice(0, 8) : [],
    graph_delta: String(o.graph_delta ?? '').slice(0, 400),
    mode_basis: (['fundamental', 'technical', 'sector', 'mixed', 'company'].includes(
      String(o.mode_basis)
    )
      ? String(o.mode_basis)
      : 'company') as FinanceVerdict['mode_basis'],
    do_not_do: String(o.do_not_do ?? '').slice(0, 300),
    next_proof_point: String(o.next_proof_point ?? '').slice(0, 300),
    disclaimer_frame: String(o.disclaimer_frame ?? '').slice(0, 300),
  }
}

export function forceFinanceVerdictWait(
  verdict: FinanceVerdict | null | undefined,
  reason: string
): FinanceVerdict {
  return {
    action: 'wait',
    urgency: 'only_after_proof_point',
    horizon: verdict?.horizon || 'Until fresh primary evidence and the decision framework are complete',
    conviction: 'low',
    thesis_one_liner: reason,
    assumptions: verdict?.assumptions ?? [],
    falsifier: verdict?.falsifier || 'Fresh primary evidence and downside valuation change the evidence state',
    live_anchors: verdict?.live_anchors ?? [],
    graph_delta: verdict?.graph_delta || 'Graph-prior context cannot replace current primary evidence',
    mode_basis: verdict?.mode_basis ?? 'company',
    do_not_do: 'Do not add, accumulate, trim, sell or size the position from incomplete fresh evidence.',
    next_proof_point: 'Successful primary-document parse and completed valuation/cash-conversion model',
    disclaimer_frame: verdict?.disclaimer_frame || 'Decision support remains evidence-incomplete.',
  }
}
