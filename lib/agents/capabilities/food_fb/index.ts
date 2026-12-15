import type { CapabilityContext, CapabilityModuleResult } from '../types'

export type FoodUnitEconHints = {
  mentionsOutletEconomics: boolean
  mentionsTamOrCategoryOnly: boolean
  mentionsTransactionsOrTicket: boolean
  mentionsCogsOrLabor: boolean
}

export function scanFoodUnitEconHints(text: string): FoodUnitEconHints {
  const t = text.toLowerCase()
  return {
    mentionsOutletEconomics: /\b(unit economics|outlet|store p&l|payback|contribution margin)\b/.test(
      t
    ),
    mentionsTamOrCategoryOnly:
      /\b(tam|total addressable|80m|market size|category)\b/.test(t) &&
      !/\b(transactions?|ticket|cogs|labor|payback)\b/.test(t),
    mentionsTransactionsOrTicket: /\b(transactions?|ticket size|orders?\/day|daily sales)\b/.test(t),
    mentionsCogsOrLabor: /\b(cogs|labor|rent %|food cost)\b/.test(t),
  }
}

export function runFoodFbCapability(ctx: CapabilityContext): CapabilityModuleResult {
  const hints = scanFoodUnitEconHints(ctx.captureContent)

  const promptBlock = [
    'CAPABILITY MODULE — food_fb (peer to finance)',
    'OUTLET UNIT-ECON CHECKLIST (address explicitly when validating/advising/analysing):',
    '  daily transactions | average ticket | COGS% | labor% | rent as % sales | payback months | repeat rate',
    'LABELS: projection vs observed — never blur them.',
    'GATE: Category/TAM size is context, NOT proof of outlet economics.',
    'GATE: Store count / city count ≠ density or utilization.',
    'REVERSAL CONDITION: state what outlet-level failure would kill the thesis.',
    hints.mentionsTamOrCategoryOnly
      ? 'WARNING: Capture leans on category/TAM language without unit-econ metrics — demand outlet-level falsifiers before confidence.'
      : 'Unit-econ signals present or neutral — still require checklist coverage.',
    `Agent ${ctx.pipelineAgent}: F&B-native output; do not substitute SaaS vanity metrics for outlet P&L.`,
  ].join('\n')

  return {
    moduleId: 'food_fb',
    promptBlock,
    artifacts: { food_unit_econ_hints: hints },
  }
}
