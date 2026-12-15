import type { FinanceLivePack } from './types'

export type FinanceFy28SensitivityAssessment = {
  status: 'modelled' | 'preliminary'
  missing: string[]
}

export function assessFinanceFy28Sensitivity(pack: FinanceLivePack | null | undefined): FinanceFy28SensitivityAssessment {
  const facts = pack?.facts ?? []
  const has = (metric: string) => facts.some((fact) => fact.metric === metric && fact.value != null)
  const evidence = pack?.raw_evidence ?? ''
  const missing: string[] = []
  if (!has('gross_debt')) missing.push('gross interest-bearing debt and debt-class bridge')
  if (!has('ebitda') || !/adjusted[-\s]to[-\s]reported|reported\s+EBITDA/i.test(evidence)) {
    missing.push('reported EBITDA / adjusted-to-reported bridge')
  }
  if (!/(commissioning\s+(?:date|timing|schedule)|asset\s+addition)/i.test(evidence)) missing.push('asset additions and commissioning timing')
  if (!/(useful\s+li(?:fe|ves)|depreciation\s+schedule|technology\s+mix)/i.test(evidence)) missing.push('technology mix, useful lives and depreciation schedule')
  if (!/other\s+income/i.test(evidence)) missing.push('other income')
  if (!has('tax')) missing.push('tax')
  return { status: missing.length ? 'preliminary' : 'modelled', missing }
}

export function formatFinanceFy28SensitivityAssessment(assessment: FinanceFy28SensitivityAssessment): string {
  return assessment.status === 'modelled'
    ? 'FY28 PAT MODEL STATUS: modelled inputs present; keep assumptions explicit.'
    : `FY28 PAT MODEL STATUS: PRELIMINARY SENSITIVITY ONLY. Missing: ${assessment.missing.join('; ')}. Do not call the output achievable, bankable, or achievable without heroic assumptions.`
}
