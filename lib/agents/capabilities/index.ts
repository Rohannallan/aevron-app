export type {
  CapabilityModuleId,
  CapabilityContext,
  CapabilityModuleResult,
  CapabilityBundle,
} from './types'
export { buildCapabilityBundle, listPeerCapabilityModules } from './registry'
export { computeFinanceMetrics, extractFinanceFigures } from './finance/compute-metrics'
export type { ComputedFinanceMetrics, ExtractedFinanceFigures } from './finance/compute-metrics'
export {
  scanFinanceArithmeticRisks,
  flattenAnalystOutputForScan,
} from './finance/arithmetic-validate'
export type { FinanceArithmeticWarning } from './finance/arithmetic-validate'
export { scanFoodUnitEconHints } from './food_fb'
