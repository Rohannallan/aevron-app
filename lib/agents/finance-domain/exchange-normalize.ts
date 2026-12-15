/**
 * Context-gated exchange alias rewrite for finance asks.
 *
 * Example: thread already established NSE, current ask says "NSC" (typo) →
 * rewrite to NSE before detectFinanceMode / entity resolve.
 *
 * Unconditional NSC→NSE is unsafe (NSC is also Norfolk Southern's NYSE ticker).
 */

export type NormalizeFinanceExchangeAliasesOpts = {
  /** Concatenated recent thread / entry-angle text used as context gate */
  recentText?: string | null
}

const NSE_CONTEXT_RE = /\b(?:NSE|National\s+Stock\s+Exchange)\b/i
/** Venue-ish framing — reduces risk of rewriting a US equity ticker ask. */
const VENUE_PHRASE_RE =
  /\b(?:screener|screen(?:ing)?|listed\s+on|on\s+the|for\s+the|exchange|stocks?\s+on|universe|bhavcopy)\b/i

/**
 * Rewrite known exchange typos when thread context already named the venue.
 * Returns the original message when the gate does not fire.
 */
export function normalizeFinanceExchangeAliases(
  message: string,
  opts?: NormalizeFinanceExchangeAliasesOpts
): { message: string; rewritten: boolean; aliases: string[] } {
  const text = message.trim()
  if (!text) return { message, rewritten: false, aliases: [] }

  const recent = (opts?.recentText ?? '').trim()
  const aliases: string[] = []
  let out = text

  // NSC → NSE only when thread already mentioned NSE and the ask looks venue-/screen-shaped.
  if (
    /\bNSC\b/.test(out) &&
    NSE_CONTEXT_RE.test(recent) &&
    (VENUE_PHRASE_RE.test(out) ||
      /\b(stock|shares?|ticker|RSI|MACD|SMA|volume|criteria)\b/i.test(out))
  ) {
    out = out.replace(/\bNSC\b/g, 'NSE')
    aliases.push('NSC→NSE')
  }

  if (aliases.length === 0) {
    return { message, rewritten: false, aliases: [] }
  }

  console.log(
    `[finance-exchange] rewritten aliases=${aliases.join(',')} ` +
      `msg=${JSON.stringify(out.replace(/\s+/g, ' ').trim().slice(0, 120))}`
  )
  return { message: out, rewritten: true, aliases }
}

/** Build recent-text blob from session messages for the exchange gate. */
export function financeExchangeContextFromMessages(
  messages: Array<{ content?: string | null }>,
  extras?: Array<string | null | undefined>
): string {
  const parts: string[] = []
  for (const m of messages) {
    if (m.content?.trim()) parts.push(m.content.trim())
  }
  for (const e of extras ?? []) {
    if (e?.trim()) parts.push(e.trim())
  }
  return parts.join('\n')
}
