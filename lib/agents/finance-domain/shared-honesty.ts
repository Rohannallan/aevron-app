/**
 * Phase G — shared finance honesty stack for every agent (no per-agent forks).
 * LISTING FACT + VALUATION COMPUTE + private-company gate + OS ledger stack.
 */

import type { FinanceLivePack } from './types'
import { buildValuationComputeBlockForPack } from './compute-valuation'
import {
  buildFinanceListingFactBlockForMessage,
  buildFinancePrivateCompanyGateBlock,
} from './multi-pass-search'
import { buildFinanceOsInjection } from './os-injection'

/**
 * Deterministic honesty blocks shared by Explorer + prepareAgentDomainContext.
 * Order is fixed so agents cannot fork listing / compute / fail-closed rules.
 */
export function buildSharedFinanceHonestyBlocks(input: {
  message: string
  pack?: FinanceLivePack | null
  evidence?: string | null
  /** When false, skip full OS ledger inject (rare). Default true. */
  includeOsLedger?: boolean
}): string {
  const message = input.message ?? ''
  const pack = input.pack ?? null
  const evidence = input.evidence ?? pack?.raw_evidence ?? undefined
  const os =
    input.includeOsLedger === false
      ? null
      : buildFinanceOsInjection({ message, pack }).block
  return [
    buildFinanceListingFactBlockForMessage(message, evidence),
    buildValuationComputeBlockForPack(pack, message),
    buildFinancePrivateCompanyGateBlock(),
    os,
  ]
    .filter(Boolean)
    .join('\n\n')
}
