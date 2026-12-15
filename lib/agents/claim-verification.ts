/**
 * Mint-path claim verification. Separate from Explorer's
 * nonDeliverWarrantsValidator (live conversation) — this is the Connector /
 * orchestrate heuristic for "check this claim" captures that would otherwise
 * be classified as observational questions and routed to Signal.
 */

const EXPLICIT_CHECK =
  /\b(fact[- ]?check|verify (this|that|whether|the|it)|is it true|is (this|that) (true|accurate|correct|right)|check (this|that|it) against|stress[- ]?test|does the (data|evidence|research)|according to (the )?(data|research|numbers)|what'?s the (actual|real) (number|rate|figure|size|tam)|is that (a )?real (number|figure|market)|prove (this|me |it )wrong|disprove|where am i wrong)\b/i

const CHECKABLE_GENERALIZATION =
  /\b(most people who|studies show|research shows|the data (shows|say|says)|statistically|it'?s a fact that)\b/i

const PATTERN_NOTICE =
  /\b(i keep noticing|i noticed|just saw|a customer (said|told)|feedback from)\b/i

/**
 * True when the capture is asking to verify a checkable empirical claim —
 * not when it is merely noticing a pattern (Signal) or planning execution.
 */
export function isClaimVerificationRequest(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (EXPLICIT_CHECK.test(t)) return true
  if (PATTERN_NOTICE.test(t) && !EXPLICIT_CHECK.test(t) && !/\b(true|accurate|verify|fact[- ]?check)\b/i.test(t)) {
    return false
  }
  if (CHECKABLE_GENERALIZATION.test(t) && (/\?/.test(t) || /\b(wrong|right|true|false)\b/i.test(t))) {
    return true
  }
  return false
}
