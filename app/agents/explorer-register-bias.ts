import type { ThinkerGraphProfile } from '@/app/agents/explorer-types'
import type { InputCalibration } from '@/app/agents/explorer-input-calibration'
import type { ClassifierOutput, TurnMode } from '@/app/agents/explorer-turn-types'

export type RegisterBiasAdjust = {
  max_tokens: number
  end_with_question_override: boolean | null
  instruction: string | null
}

const SURFACE_DEPTH = new Set(['surface', 'concise', 'high_impact'])
const DEEP_DEPTH = new Set(['deep', 'comprehensive'])

function parseStringList(raw: unknown): string[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.map(String)
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown
        if (Array.isArray(parsed)) return parsed.map(String)
      } catch {
        /* fall through */
      }
    }
    return [trimmed]
  }
  return []
}

function parseDepthPreference(raw: unknown): string[] {
  return parseStringList(raw)
}

function hasDepth(depths: string[], targets: Set<string>): boolean {
  return depths.some((d) => targets.has(d.toLowerCase()))
}

function tightTokenFloor(calibration: InputCalibration): number {
  return calibration.preference_pivot ? 220 : 180
}

function isFounderPersona(persona: unknown): boolean {
  return parseStringList(persona).some((p) => {
    const normalized = p.toLowerCase()
    return normalized === 'founder' || normalized.includes('founder')
  })
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** Session-level register bias from thinker profile — never overrides tight calibration or substance override. */
export function applyRegisterBias(
  maxTokens: number,
  endWithQuestion: boolean,
  effectiveMode: TurnMode,
  thinkerProfile: ThinkerGraphProfile | null | undefined,
  inputCalibration: InputCalibration | null,
  substanceOverride: boolean,
  engagementEndWithQuestionOverride: boolean | null
): RegisterBiasAdjust {
  if (!thinkerProfile || substanceOverride) {
    return {
      max_tokens: maxTokens,
      end_with_question_override: null,
      instruction: null,
    }
  }

  const depths = parseDepthPreference(thinkerProfile.depth_preference)
  const instructions: string[] = []
  let tokens = maxTokens
  let endOverride: boolean | null = null

  if (effectiveMode === 'converse' && hasDepth(depths, SURFACE_DEPTH)) {
    const floor = inputCalibration?.tight_calibrated
      ? tightTokenFloor(inputCalibration)
      : null
    const reduced = Math.round(tokens * 0.85)
    tokens = floor != null ? Math.max(floor, reduced) : reduced
    instructions.push(
      'REGISTER (surface depth): Default shorter — high signal, no padding unless this turn plan expands room.'
    )
  }

  if (
    (effectiveMode === 'explore' || effectiveMode === 'challenge') &&
    hasDepth(depths, DEEP_DEPTH)
  ) {
    tokens = Math.round(tokens * 1.15)
    instructions.push(
      'REGISTER (deep depth): Default more room for multiple angles when graph-forward exploration warrants it.'
    )
  }

  const sentenceLength = asString(thinkerProfile.style_fingerprint?.sentence_length)?.toLowerCase()
  if (
    effectiveMode === 'converse' &&
    sentenceLength === 'short' &&
    endWithQuestion &&
    engagementEndWithQuestionOverride == null
  ) {
    endOverride = false
    instructions.push(
      'REGISTER (short sentences): Match their directness — no trailing question unless they asked one.'
    )
  }

  return {
    max_tokens: tokens,
    end_with_question_override: endOverride,
    instruction: instructions.length > 0 ? instructions.join(' ') : null,
  }
}

/** Founder + validation: nudge "how do I" toward deliver when classifier left it as converse. */
export function applyRegisterClassifierBias(
  output: ClassifierOutput,
  message: string,
  thinkerProfile: ThinkerGraphProfile | null | undefined
): ClassifierOutput {
  if (!thinkerProfile || output.mode !== 'converse') return output

  const isFounder =
    isFounderPersona(thinkerProfile.persona) ||
    thinkerProfile.founder_primary_goal != null ||
    thinkerProfile.founder_stage != null

  const validationGoal =
    thinkerProfile.founder_primary_goal === 'validation' ||
    thinkerProfile.founder_stage === 'idea' ||
    thinkerProfile.founder_stage === 'pre-seed'

  if (!isFounder || !validationGoal) return output
  if (!/\bhow do i\b/i.test(message)) return output
  if (/\b(think|reason|debate|push back|wrong)\b/i.test(message)) return output

  return {
    ...output,
    mode: 'deliver',
    personalization_shape: 'artifact_synthesis',
    matching_agent: output.matching_agent ?? 'executor',
  }
}
