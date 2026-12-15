/**
 * Persist-decision classifier: semantic judgment (Haiku) mapped to Mint/Reply flags.
 */

import {
  classifyCaptureSemantic,
  type CaptureSemanticState,
} from '@/lib/capture/capture-semantic-classifier'

export const IDEA_PERSIST_DECISIONS = ['mint', 'strengthen_only', 'reply_only'] as const
export type IdeaPersistDecision = (typeof IDEA_PERSIST_DECISIONS)[number]

export const SESSION_PERSIST_DECISIONS = ['reply_only', 'strengthen_only'] as const
export type SessionPersistDecision = (typeof SESSION_PERSIST_DECISIONS)[number]

export type CaptureDecisionKind = IdeaPersistDecision | 'skip'

export type CaptureDecision = {
  persistDecision: CaptureDecisionKind
  mint: boolean
  reply: boolean
  semanticState?: CaptureSemanticState
  modelState?: CaptureSemanticState
  confidence?: number
  lowConfidence?: boolean
  reasoning?: string
}

const ACK_TOKENS = new Set([
  'ok',
  'okay',
  'thanks',
  'thank',
  'you',
  'thx',
  'ty',
  'got',
  'it',
  'cool',
  'nice',
  'sure',
  'yep',
  'yeah',
  'yes',
  'k',
  'kk',
  'np',
  'cheers',
  'great',
  'awesome',
  'perfect',
  'alright',
  'right',
  'noted',
  'done',
])

function tokenizeAck(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

export function isTrivialAcknowledgment(text: string): boolean {
  const words = tokenizeAck(text)
  if (words.length === 0 || words.length > 5) return false
  return words.every((w) => ACK_TOKENS.has(w))
}

function semanticToCaptureDecision(semantic: Awaited<ReturnType<typeof classifyCaptureSemantic>>): CaptureDecision {
  const base = {
    semanticState: semantic.state,
    modelState: semantic.modelState,
    confidence: semantic.confidence,
    lowConfidence: semantic.lowConfidence,
    reasoning: semantic.reasoning,
  }

  switch (semantic.state) {
    case 'EXPLORER':
      return {
        ...base,
        persistDecision: 'reply_only',
        mint: true,
        reply: true,
      }
    case 'AUTO_OUTPUT':
      return {
        ...base,
        persistDecision: 'mint',
        mint: true,
        reply: false,
      }
    case 'SILENT':
    default:
      return {
        ...base,
        persistDecision: 'mint',
        mint: true,
        reply: false,
      }
  }
}

export async function classifyCaptureContent(raw: string): Promise<CaptureDecision> {
  const text = raw.trim()
  if (!text) {
    return { persistDecision: 'skip', mint: false, reply: false }
  }

  if (isTrivialAcknowledgment(text)) {
    return { persistDecision: 'skip', mint: false, reply: false }
  }

  const semantic = await classifyCaptureSemantic(text)
  return semanticToCaptureDecision(semantic)
}

export function explorerEntryTypeForReply(
  text: string,
  hasIdea: boolean
): 'free' | 'angle' | 'question' {
  if (!hasIdea) return 'free'
  const t = text.trim()
  if (
    /\?\s*$/.test(t) ||
    /^(what|why|how|when|where|who|which|is this|should i|what if)\b/i.test(t)
  ) {
    return 'question'
  }
  return 'angle'
}
