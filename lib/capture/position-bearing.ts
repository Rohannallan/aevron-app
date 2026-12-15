/**
 * Submit-time heuristic: does this message read as a closed position / truth-claim?
 *
 * Independent of mint-vs-reply (semantic capture classifier in persist-decision).
 * Pattern-match only — same cost class as the persist-decision heuristic.
 * Mirrors Connector's closed-cue shapes, not its LLM posture write.
 */

const ARRIVAL_CUES: RegExp[] = [
  /\bi have decided\b/i,
  /\bi['’]ve decided\b/i,
  /\bi decided\b/i,
  /\bfrom tomorrow i will\b/i,
  /\bstarting tomorrow\b.{0,40}\bi will\b/i,
  /\bmy (?:position|decision|stance) is\b/i,
  /\bi am committed\b/i,
  /\bi(?:['’]m| am) no longer\b/i,
  /\bthis is (?:settled|final|decided)\b/i,
  /\bi (?:choose|chose) to\b/i,
  /\bfrom now on i\b/i,
]

/** Identity/arrival "I am X" — not exploratory "I am wondering / not sure". */
const I_AM_ARRIVAL =
  /\bi(?:['’]m| am) (?!wondering|trying|not\b|unsure|confused|torn|considering|exploring|thinking|asking|looking|hoping|afraid|curious|still\b|just\b|a bit\b|a little\b)(?:a |an |the |done\b|ready\b|finished\b|certain\b|clear\b|committed\b)/i

const TRUTH_CLAIM_CUES: RegExp[] = [
  /\bmost people who\b/i,
  /\bthe real reason\b/i,
  /\bpeople who\b.{0,80}\bactually\b/i,
  /\b(?:people|nobody|everyone|most people)\s+(?:always|never)\b/i,
  /\bi believe\b.{0,120}\bbecause\b/i,
  /\bi know (?:that|why|how)\b/i,
]

const SEEKING_OR_OPEN_CUES: RegExp[] = [
  /\bi wonder\b/i,
  /\bi['’]m (?:torn|trying to (?:understand|figure)|not sure|unsure|confused|exploring)\b/i,
  /\bi am (?:torn|trying to (?:understand|figure)|not sure|unsure|confused|exploring)\b/i,
  /\bi keep noticing\b/i,
  /\bi can['’]t figure out\b/i,
  /\bi['’]ve been thinking\b/i,
  /\bi have been thinking\b/i,
  /\bwhat would happen if\b/i,
  /\bshould i\b/i,
  /\bwhat if\b/i,
]

function hasCue(text: string, cues: RegExp[]): boolean {
  return cues.some((re) => re.test(text))
}

/**
 * True when the incoming message itself reads as a closed stance or
 * generalizing truth-claim. False for open journaling, seeking/dilemmas,
 * and pure questions — even when the semantic classifier would silent-mint them.
 */
export function isPositionBearingClosed(text: string): boolean {
  const t = text.trim()
  if (!t) return false

  const arrival = hasCue(t, ARRIVAL_CUES) || I_AM_ARRIVAL.test(t)
  if (arrival) return true

  const truth = hasCue(t, TRUTH_CLAIM_CUES)
  if (!truth) return false

  // Truth-claim phrased as wondering/seeking is not an arrived position.
  if (hasCue(t, SEEKING_OR_OPEN_CUES)) return false
  if (/\?\s*$/.test(t) && !arrival) return false

  return true
}
