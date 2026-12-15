/**
 * Risk preference hint from thinker profile (soft — not a hard DB field).
 */

export type FinanceRiskBias = 'growth' | 'balanced' | 'preservation' | 'unknown'

export function inferFinanceRiskBias(input: {
  persona?: string[] | null
  domainFrame?: string | null
  captureSnippet?: string
}): FinanceRiskBias {
  const blob = [
    ...(input.persona ?? []),
    input.domainFrame ?? '',
    input.captureSnippet ?? '',
  ]
    .join(' ')
    .toLowerCase()

  if (/\b(preserve|capital preservation|drawdown|risk[- ]averse|conservative)\b/.test(blob)) {
    return 'preservation'
  }
  if (/\b(founder|growth|venture|asymmetric|aggressive|moonshot)\b/.test(blob)) {
    return 'growth'
  }
  if (/\b(invest|portfolio|allocate|finance)\b/.test(blob)) return 'balanced'
  return 'unknown'
}

export function buildRiskPreferenceBlock(bias: FinanceRiskBias): string {
  if (bias === 'unknown') {
    return 'RISK PREFERENCE: unknown — state assumptions; do not invent the thinker\'s risk tolerance.'
  }
  return `RISK PREFERENCE (inferred, soft): ${bias}. Use to shape urgency/sizing language only — never to skip falsifiers or invent live data.`
}
