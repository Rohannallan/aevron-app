/**
 * P1.1 — Company-type analytical templates (infra, IT services, retail, EMS).
 */

import type { FinanceLiveFieldKey, FinanceLivePack } from './types'
import { resolveFinanceEntity } from './multi-pass-search'

export type FinanceCompanyTemplateId =
  | 'cleanmax_cni_renewables'
  | 'infra_renewables'
  | 'it_services'
  | 'retail_qcom'
  | 'ems'
  | 'fmcg'
  | 'generic'

export type FinanceCompanyTemplate = {
  id: FinanceCompanyTemplateId
  label: string
  requiredMetrics: FinanceLiveFieldKey[]
  preferredCalcs: string[]
  forbiddenComparisons: string[]
  segmentHandling: string
  notes: string[]
}

const TEMPLATES: Record<FinanceCompanyTemplateId, FinanceCompanyTemplate> = {
  cleanmax_cni_renewables: {
    id: 'cleanmax_cni_renewables',
    label: 'CleanMax commercial & industrial renewables',
    requiredMetrics: ['revenue', 'ebitda_or_op', 'pat', 'ocf_fcf', 'business_mix', 'net_debt'],
    preferredCalcs: ['ebitda_margin_pct', 'ebitda_margin_delta_pp', 'cash_roic_minus_project_debt_cost_pp'],
    forbiddenComparisons: [
      'Treat government counterparties or state DISCOM payment delay as the default customer-risk model',
      'Treat blended EBITDA margin as stable unit economics across Power Sales and RE Services',
      'Treat standalone PAT as dividend capacity',
      'Treat Cash ROIC minus debt cost as equity IRR or cash available to equity',
    ],
    segmentHandling:
      'Analyse Power Sales and RE Services separately; use the segment revenue bridge and disclosed segment margins before interpreting group growth or quality.',
    notes: [
      'Primary model is C&I renewables: corporate counterparty concentration, open-access approvals, grid evacuation, curtailment, contract enforcement, customer demand and commissioning delays.',
      'Name customers or data-centre counterparties only when present in primary evidence.',
      'PAT improves only when earnings from maturing projects outgrow financing and depreciation from newly commissioned projects.',
    ],
  },
  infra_renewables: {
    id: 'infra_renewables',
    label: 'Infrastructure / renewables',
    requiredMetrics: ['revenue', 'ebitda_or_op', 'pat', 'ocf_fcf', 'one_offs', 'business_mix'],
    preferredCalcs: ['ebitda_margin_pct', 'ebitda_margin_delta_pp', 'ebitda_yoy_pct', 'ncd_debt_impact'],
    forbiddenComparisons: [
      'Compare consol EBITDA margin to standalone PAT margin',
      'Treat board-approved NCD as issued net debt',
      'Annualize Q without labeling run-rate',
    ],
    segmentHandling:
      'Segment P&L if present (RE Services, etc.) before claiming unresolved business mix.',
    notes: [
      'Separate growth vs margin compression narratives.',
      'Cash conversion (OCF vs EBITDA) is first-class for project-heavy infra.',
    ],
  },
  it_services: {
    id: 'it_services',
    label: 'IT services',
    requiredMetrics: ['revenue', 'ebitda_or_op', 'pat', 'ocf_fcf', 'last_price'],
    preferredCalcs: ['ebitda_margin_pct', 'revenue_yoy_pct', 'mcap_ebitda_proxy'],
    forbiddenComparisons: [
      'Convert USD million operating profit into ₹ crore via /10 without ₹ line',
      'Ignore TCV/large deal vs revenue mix if only one is in pack',
    ],
    segmentHandling: 'Vertical/geo mix only from pack; no invented peer share.',
    notes: ['Prefer company currency (often USD for large IT) with unit discipline.'],
  },
  retail_qcom: {
    id: 'retail_qcom',
    label: 'Retail / quick commerce',
    requiredMetrics: ['revenue', 'ebitda_or_op', 'ocf_fcf', 'business_mix'],
    preferredCalcs: ['ebitda_margin_pct', 'revenue_yoy_pct'],
    forbiddenComparisons: ['Treat GMV as revenue without disclosure label'],
    segmentHandling: 'Store / dark-store / marketplace segments if disclosed.',
    notes: ['Unit economics only if disclosed — else not_retrieved.'],
  },
  ems: {
    id: 'ems',
    label: 'EMS / manufacturing',
    requiredMetrics: ['revenue', 'ebitda_or_op', 'pat', 'ocf_fcf'],
    preferredCalcs: ['ebitda_margin_pct', 'ebitda_yoy_pct'],
    forbiddenComparisons: ['Peer multiples not in pack'],
    segmentHandling: 'Customer concentration notes if present.',
    notes: ['Working capital and inventory cycles matter — OCF bridge preferred.'],
  },
  fmcg: {
    id: 'fmcg',
    label: 'FMCG',
    requiredMetrics: ['revenue', 'ebitda_or_op', 'pat', 'last_price'],
    preferredCalcs: ['ebitda_margin_pct', 'revenue_yoy_pct'],
    forbiddenComparisons: ['TA bands without market quote'],
    segmentHandling: 'Cigarettes/FMCG/others only when segment facts exist.',
    notes: ['Volume vs price/mix only if disclosed.'],
  },
  generic: {
    id: 'generic',
    label: 'Generic company',
    requiredMetrics: ['revenue', 'ebitda_or_op', 'pat', 'period'],
    preferredCalcs: ['ebitda_margin_pct'],
    forbiddenComparisons: ['Unsourced peer multiples', 'USD→INR crore silent conversion'],
    segmentHandling: 'Only discuss segments present in the fact ledger.',
    notes: [],
  },
}

const ALIAS_TEMPLATE: Record<string, FinanceCompanyTemplateId> = {
  cleanmax: 'cleanmax_cni_renewables',
  infosys: 'it_services',
  infy: 'it_services',
  tcs: 'it_services',
  wipro: 'it_services',
  eternal: 'retail_qcom',
  zomato: 'retail_qcom',
  dixon: 'ems',
  itc: 'fmcg',
  reliance: 'generic',
  hdfcbank: 'generic',
  hdfc: 'generic',
  sbin: 'generic',
  nvidia: 'generic',
  tesla: 'generic',
}

export function resolveFinanceCompanyTemplate(
  message: string,
  pack?: FinanceLivePack | null
): FinanceCompanyTemplate {
  const ent = resolveFinanceEntity(message, { priorEntityHint: pack?.entity })
  // entity lock often returns alias via listing — try lowercase tokens
  const blob = `${pack?.entity ?? ''} ${message}`.toLowerCase()
  for (const [alias, id] of Object.entries(ALIAS_TEMPLATE)) {
    if (blob.includes(alias) || ent.legal.toLowerCase().includes(alias)) {
      return TEMPLATES[id]
    }
  }
  // Soft industry cues
  if (/\b(renewable|solar|infra|power\s+evacuat|NCD)\b/i.test(blob)) {
    return TEMPLATES.infra_renewables
  }
  if (/\b(IT\s+services|software\s+services)\b/i.test(blob)) {
    return TEMPLATES.it_services
  }
  return TEMPLATES.generic
}

export function formatFinanceCompanyTemplateBlock(
  template: FinanceCompanyTemplate
): string {
  return [
    `COMPANY TEMPLATE — ${template.label} (${template.id})`,
    `Required metrics: ${template.requiredMetrics.join(', ')}`,
    `Preferred calcs: ${template.preferredCalcs.join(', ')}`,
    `Segment handling: ${template.segmentHandling}`,
    template.forbiddenComparisons.length
      ? `Forbidden: ${template.forbiddenComparisons.join('; ')}`
      : null,
    ...template.notes.map((n) => `Note: ${n}`),
  ]
    .filter(Boolean)
    .join('\n')
}
