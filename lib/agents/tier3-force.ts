/**
 * When to force Tier 3 external retrieval beyond per-agent regex eligibility.
 */

import { detectFinanceMode } from '@/lib/agents/finance-domain/mode-intent'

/** Capture looks like filings / earnings / capital-allocation disclosure work. */
export function isFilingsOrEarningsIntent(captureContent: string): boolean {
  return /\b(10-?q|10-?k|8-?k|earnings|quarterly\s+results|financials?|sec\s+filing|buyback|repurchase|authori[sz]ed|operating\s+margin|free\s+cash\s+flow|customer\s+concentration|hyperscaler|data\s+center\s+revenue|peg\s+ratio|forward\s+p\/?e|pat|ebitda|revenue|fy\s*\d{2,4}|q[1-4]\s*fy)\b/i.test(
    captureContent
  )
}

/**
 * Force Tier 3 when Connector said so, content needs filings/facts, or finance domain ask.
 * Applies to Analyst, Advisor, Validator, Explainer, Executor (all share shouldForceTier3).
 */
export function shouldForceTier3(
  captureContent: string,
  options?: { requiresExternal?: boolean }
): boolean {
  if (options?.requiresExternal) return true
  if (isFilingsOrEarningsIntent(captureContent)) return true
  if (detectFinanceMode(captureContent).isFinanceDomainAsk) return true
  return false
}

export type OutputAgentRunOptions = {
  requiresExternal?: boolean
  activePersona?: string
  /**
   * Extra reasoning material (Explorer session transcript, etc.).
   * Appended to the agent's existing system context — does not change
   * the agent's prompt, schema, or persist path when omitted.
   */
  sessionContext?: string
  /**
   * When false, run generation only: no idea_progressions insert,
   * agent-status flips, or notifications. Default true (async path).
   */
  persist?: boolean
}

export function shouldPersistAgentOutput(options?: OutputAgentRunOptions): boolean {
  return options?.persist !== false
}

export function sessionContextSegment(
  options?: OutputAgentRunOptions
): string | null {
  const text = options?.sessionContext?.trim()
  return text ? text : null
}
