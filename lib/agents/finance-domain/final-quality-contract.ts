export type FinanceFinalQualityViolationCode =
  | 'malformed_empty_clause'
  | 'unresolved_template_token'
  | 'contradictory_directional_actions'
  | 'allocation_after_decision_withheld'

export type FinanceFinalQualityViolation = {
  code: FinanceFinalQualityViolationCode
  severity: 'critical' | 'high'
  message: string
}

export function enforceFinanceFinalQualityContract(text: string): {
  text: string
  rewritten: boolean
  violations: FinanceFinalQualityViolation[]
} {
  const original = (text ?? '').trim()
  const violations: FinanceFinalQualityViolation[] = []
  const lines: string[] = []
  const decisionWithheld = /\b(?:no\s+capital-allocation\s+decision|decision\s+(?:is\s+)?withheld|cannot\s+(?:issue|support)\s+(?:a\s+)?(?:buy|hold|sell|capital-allocation)\s+decision)\b/i.test(original)
  const allocationAction = /\b(?:staggered\s+entr(?:y|ies)|starter\s+position|gradual(?:ly)?\s+accumulat(?:e|ion)|entry\s+across\s+quarters?|begin\s+building\s+(?:a\s+)?position|initial\s+allocation|start\s+with\s+(?:a\s+)?small\s+position)\b/i
  for (const line of original.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) {
      lines.push(line)
      continue
    }
    if (/\b(?:includes|because|approximately|equals|of|at)\s*[.:;!?]\s*$/i.test(trimmed)) {
      violations.push({ code: 'malformed_empty_clause', severity: 'critical', message: `Malformed empty clause removed: ${trimmed}` })
      continue
    }
    if (/\{\{[^}]+\}\}|\[[A-Z_]{3,}\]|<REPLACE_ME>/i.test(trimmed)) {
      violations.push({ code: 'unresolved_template_token', severity: 'critical', message: 'Unresolved template token removed from final finance output.' })
      continue
    }
    if (decisionWithheld && allocationAction.test(trimmed)) {
      violations.push({
        code: 'allocation_after_decision_withheld',
        severity: 'critical',
        message: 'Capital-allocation action removed because the answer explicitly withheld a decision.',
      })
      continue
    }
    lines.push(line)
  }
  const joined = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const hasPositive = /\b(?:buy|add|accumulate|increase\s+(?:the\s+)?position)\b/i.test(joined)
  const hasNegative = /\b(?:sell|exit|avoid|reduce\s+(?:the\s+)?position)\b/i.test(joined)
  if (hasPositive && hasNegative) {
    violations.push({ code: 'contradictory_directional_actions', severity: 'critical', message: 'Final answer contains contradictory directional actions.' })
  }
  return { text: joined, rewritten: joined !== original, violations }
}
