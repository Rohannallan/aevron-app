import type { PatternNote, RetrievedIdea } from '@/app/agents/explorer-types'
import type { RetrievedIdeaRef } from '@/lib/exploration/retrieved-ideas'
import {
  buildCognitiveSignals,
  type CognitiveSignal,
} from '@/lib/exploration/cognitive-signals'
import { sanitizeVisibleExplorerReply } from '@/lib/exploration/visible-response'

export const TURN_META_PREFIX = '@@AEVRON_META@@'
export const TURN_KEEPALIVE_LINE = '@@AEVRON_KEEPALIVE@@\n'
export const TURN_STATUS_PREFIX = '@@AEVRON_STATUS@@'

export type TurnStreamStatus = {
  v: 1
  label: string
  step?: 'quote' | 'results' | 'page' | 'pack' | 'write' | 'committed'
  attempt?: { assistantMessageId: string; turnNumber: number }
}

/** Incremental framing: control JSON can be split at ANY network byte boundary. */
export class TurnStreamDecoder {
  private pending = ''

  push(chunk: string): { text: string; statuses: TurnStreamStatus[]; metas: TurnStreamMeta[] } {
    this.pending += chunk
    const result = { text: '', statuses: [] as TurnStreamStatus[], metas: [] as TurnStreamMeta[] }
    const prefixes = [TURN_META_PREFIX, TURN_STATUS_PREFIX, TURN_KEEPALIVE_LINE.trimEnd()]
    while (this.pending) {
      const indexes = prefixes.map((prefix) => this.pending.indexOf(prefix)).filter((index) => index >= 0)
      if (!indexes.length) {
        let held = 0
        for (const prefix of prefixes) {
          for (let length = 1; length < prefix.length && length <= this.pending.length; length++) {
            if (this.pending.endsWith(prefix.slice(0, length))) held = Math.max(held, length)
          }
        }
        result.text += this.pending.slice(0, this.pending.length - held)
        this.pending = held ? this.pending.slice(-held) : ''
        break
      }
      const first = Math.min(...indexes)
      result.text += this.pending.slice(0, first)
      this.pending = this.pending.slice(first)
      const newline = this.pending.indexOf('\n')
      if (newline < 0) break
      const line = this.pending.slice(0, newline)
      this.pending = this.pending.slice(newline + 1)
      try {
        if (line.startsWith(TURN_STATUS_PREFIX)) {
          const status = JSON.parse(line.slice(TURN_STATUS_PREFIX.length)) as TurnStreamStatus
          if (typeof status.label === 'string') result.statuses.push(status)
        } else if (line.startsWith(TURN_META_PREFIX)) {
          const meta = JSON.parse(line.slice(TURN_META_PREFIX.length)) as TurnStreamMeta
          if (Array.isArray(meta.ideas) && Array.isArray(meta.signals)) result.metas.push(meta)
        }
      } catch {
        // Malformed internal frames are never shown as assistant prose.
      }
    }
    return result
  }

  finish(): string {
    const trailing = this.pending
    this.pending = ''
    const prefixes = [TURN_META_PREFIX, TURN_STATUS_PREFIX, TURN_KEEPALIVE_LINE]
    return trailing.startsWith('@@AEVRON') || prefixes.some((prefix) => prefix.startsWith(trailing)) ? '' : trailing
  }
}

/** Strip keepalive lines injected during long buffered generation. */
export function stripTurnStreamControlLines(text: string): string {
  return text.replaceAll(TURN_KEEPALIVE_LINE, '')
}

/** Encode a user-visible prep status line (stripped from final assistant prose). */
export function encodeTurnStreamStatusLine(
  status: TurnStreamStatus | string
): string {
  const payload: TurnStreamStatus =
    typeof status === 'string'
      ? { v: 1, label: status }
      : { ...status, v: 1 }
  return `${TURN_STATUS_PREFIX}${JSON.stringify(payload)}\n`
}

/** Remove status control lines from stream text. */
export function stripTurnStreamStatusLines(text: string): string {
  return text.replace(/@@AEVRON_STATUS@@[^\n]*\n?/g, '')
}

/** Latest status label in a buffer (for live UI). */
export function extractLatestTurnStreamStatus(text: string): string | null {
  let latest: string | null = null
  const re = /@@AEVRON_STATUS@@([^\n]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const raw = m[1].trim()
    if (!raw) continue
    try {
      const o = JSON.parse(raw) as { label?: string }
      if (o?.label?.trim()) latest = o.label.trim()
    } catch {
      latest = raw
    }
  }
  return latest
}

function isPartialTurnMetaPrefix(buffer: string): boolean {
  if (!buffer || buffer.startsWith(TURN_META_PREFIX)) return false
  // Status lines can arrive before meta in theory — don't treat as incomplete meta.
  if (buffer.startsWith(TURN_STATUS_PREFIX)) return false
  if (TURN_META_PREFIX.startsWith(buffer)) return true
  // A partial keepalive/status line can leave "@@AEVRON_" before the meta line completes.
  return buffer.startsWith('@@AEVRON') && !buffer.includes('\n')
}

/**
 * Extract a complete JSON object starting at `start`, respecting strings/escapes.
 * Returns the index after the closing `}`, or -1 if incomplete.
 */
export function findJsonObjectEnd(text: string, start: number): number {
  if (text[start] !== '{') return -1

  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < text.length; i++) {
    const ch = text[i]

    if (inString) {
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === '\\') {
        escaped = true
        continue
      }
      if (ch === '"') inString = false
      continue
    }

    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i + 1
    }
  }

  return -1
}

function parseMetaPayload(jsonText: string): TurnStreamMeta | null {
  try {
    const meta = JSON.parse(jsonText) as TurnStreamMeta
    return meta?.v === 1 ? meta : null
  } catch {
    return null
  }
}

/** Remove a leaked meta payload (prefix + JSON object) from assistant text. */
export function stripTurnStreamMetaLine(text: string): string {
  const metaIndex = text.indexOf(TURN_META_PREFIX)
  if (metaIndex === -1) return text

  const jsonStart = metaIndex + TURN_META_PREFIX.length
  // Skip whitespace / accidental newlines between prefix and `{`
  let i = jsonStart
  while (i < text.length && /\s/.test(text[i])) i += 1

  if (text[i] !== '{') {
    // Incomplete or malformed — drop from prefix to end if meta was at start
    return metaIndex === 0 ? '' : text.slice(0, metaIndex)
  }

  const jsonEnd = findJsonObjectEnd(text, i)
  if (jsonEnd === -1) {
    return metaIndex === 0 ? '' : text.slice(0, metaIndex)
  }

  let after = jsonEnd
  if (text[after] === '\r') after += 1
  if (text[after] === '\n') after += 1

  const before = text.slice(0, metaIndex)
  const rest = text.slice(after)
  return before.trim() ? `${before}${rest}` : rest
}

/**
 * Safety net: if meta JSON leaked without its prefix (e.g. keepalive split the
 * line and the client treated the remnant as prose), drop it before real text.
 */
export function stripLeakedTurnMetaResidue(text: string): string {
  if (!text) return text

  const head = text.slice(0, 400)
  const looksLikeMeta =
    head.includes('"signals"') ||
    head.includes('"retrievalCount"') ||
    head.includes('"kind":"memory_surfaced"') ||
    head.includes('"kind":"recurring_belief"') ||
    head.includes('"kind":"theme_emerging"') ||
    head.includes('"kind":"unfinished_thought"') ||
    head.includes('"lastRetrievedAt"') ||
    /^[\s\[{"]/.test(text) && head.includes('"turnNumber"') ||
    /^(?:[a-zA-Z]*)":\d/.test(text.trimStart()) // mid-key leak like unt":3

  if (!looksLikeMeta) return text

  // Prefer the canonical close of TurnStreamMeta: signals/ideas array + object
  const closeIdx = text.indexOf('}]}')
  if (closeIdx !== -1) {
    let after = closeIdx + 3
    if (text[after] === '\r') after += 1
    if (text[after] === '\n') after += 1
    const rest = text.slice(after)
    // Only strip if something prose-like follows (or nothing)
    if (!rest || /^\s*[A-Za-z“"]/.test(rest) || /^\s*$/.test(rest)) {
      return rest
    }
  }

  // Fallback: first line that looks like sentence prose, not JSON
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const t = line.trim()
    if (!t) continue
    if (/^[\[\]{}",:\d]/.test(t)) continue
    if (t.includes('":') || t.startsWith('{') || t.startsWith('[')) continue
    if (/^[A-Za-z“"]/.test(t) && t.length > 20) {
      return lines.slice(i).join('\n')
    }
  }

  return text
}

/** Remove control/meta/status lines from stream text. Does not trim — chunks often start with a space. */
export function sanitizeTurnStreamText(text: string): string {
  return sanitizeVisibleExplorerReply(
    stripLeakedTurnMetaResidue(
      stripTurnStreamMetaLine(
        stripTurnStreamStatusLines(stripTurnStreamControlLines(text))
      )
    )
  )
}

export type TurnStreamMeta = {
  v: 1
  turnNumber: number
  ideas: RetrievedIdeaRef[]
  signals: CognitiveSignal[]
}

export function toIdeaRef(
  idea: RetrievedIdea,
  createdAt?: string | null,
  retrievalCount?: number,
  lastRetrievedAt?: string | null
): RetrievedIdeaRef {
  return {
    id: idea.id,
    content: idea.content,
    insight: idea.insight,
    createdAt: createdAt ?? null,
    themes: idea.themes,
    retrievalCount,
    lastRetrievedAt: lastRetrievedAt ?? null,
  }
}

export function buildTurnStreamMeta(
  retrievedIdeas: RetrievedIdea[],
  patternNotes: PatternNote[],
  turnNumber: number,
  ideaCreatedAt: Map<string, string> = new Map(),
  ideaRetrievalCounts: Map<string, number> = new Map(),
  ideaLastRetrievedAt: Map<string, string> = new Map()
): TurnStreamMeta {
  const ideas = retrievedIdeas.map((idea) =>
    toIdeaRef(
      idea,
      ideaCreatedAt.get(idea.id) ?? null,
      ideaRetrievalCounts.get(idea.id),
      ideaLastRetrievedAt.get(idea.id) ?? null
    )
  )
  const signals = buildCognitiveSignals(
    retrievedIdeas,
    patternNotes,
    turnNumber,
    ideaCreatedAt,
    ideaRetrievalCounts,
    ideaLastRetrievedAt
  )
  return { v: 1, turnNumber, ideas, signals }
}

export function encodeTurnStreamMetaLine(meta: TurnStreamMeta): string {
  return `${TURN_META_PREFIX}${JSON.stringify(meta)}\n`
}

export type ParsedTurnStream = {
  meta: TurnStreamMeta | null
  text: string
}

export function parseTurnStreamBuffer(buffer: string): {
  meta: TurnStreamMeta | null
  text: string
  remainder: string
  metaComplete: boolean
} {
  // Peel status lines first so early prep status never looks like missing meta.
  const withoutStatus = stripTurnStreamStatusLines(stripTurnStreamControlLines(buffer))
  const stripped = withoutStatus.trimStart().length === 0 && buffer.includes(TURN_STATUS_PREFIX)
    ? ''
    : withoutStatus

  if (!stripped) {
    return {
      meta: null,
      text: '',
      remainder: buffer.includes(TURN_META_PREFIX) ? buffer : '',
      metaComplete: false,
    }
  }

  if (!stripped.startsWith(TURN_META_PREFIX)) {
    if (isPartialTurnMetaPrefix(stripped)) {
      return {
        meta: null,
        text: '',
        remainder: stripped,
        metaComplete: false,
      }
    }

    // Still waiting for meta — hold buffer (do not treat status/prose as complete).
    if (
      stripped.startsWith('@@AEVRON') ||
      /@@AEVRON_META@@/.test(buffer) ||
      buffer.includes(TURN_STATUS_PREFIX)
    ) {
      return {
        meta: null,
        text: '',
        remainder: stripped || buffer,
        metaComplete: false,
      }
    }

    // Meta missing/truncated — still strip any leaked graph-panel JSON before prose.
    return {
      meta: null,
      text: stripLeakedTurnMetaResidue(stripped),
      remainder: '',
      metaComplete: true,
    }
  }

  let jsonStart = TURN_META_PREFIX.length
  while (jsonStart < stripped.length && /\s/.test(stripped[jsonStart])) {
    jsonStart += 1
  }

  if (jsonStart >= stripped.length) {
    return {
      meta: null,
      text: '',
      remainder: stripped,
      metaComplete: false,
    }
  }

  if (stripped[jsonStart] !== '{') {
    // Corrupt header — drop prefix and treat the rest as text (after leak scrub).
    return {
      meta: null,
      text: stripLeakedTurnMetaResidue(stripped.slice(jsonStart)),
      remainder: '',
      metaComplete: true,
    }
  }

  const jsonEnd = findJsonObjectEnd(stripped, jsonStart)
  if (jsonEnd === -1) {
    // Still receiving the meta object — do not prematurely split on inner newlines.
    return {
      meta: null,
      text: '',
      remainder: stripped,
      metaComplete: false,
    }
  }

  const meta = parseMetaPayload(stripped.slice(jsonStart, jsonEnd))
  let textStart = jsonEnd
  if (stripped[textStart] === '\r') textStart += 1
  if (stripped[textStart] === '\n') textStart += 1

  return {
    meta,
    text: stripped.slice(textStart),
    remainder: '',
    metaComplete: true,
  }
}
