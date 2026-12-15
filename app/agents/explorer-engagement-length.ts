import type { Engagement, PersonalizationShape, TurnMode } from '@/app/agents/explorer-turn-types'
import type { InputCalibration } from '@/app/agents/explorer-input-calibration'
import { applyProportionalTokenCap } from '@/app/agents/explorer-input-calibration'

export type EngagementLengthAdjust = {
  max_tokens: number
  force_tight_calibrated: boolean
  end_with_question_override: boolean | null
  instruction: string | null
}

const CALIBRATED_MODES = new Set<TurnMode>(['converse', 'acknowledge'])

/** Apply engagement signal to token cap and tight-calibrated posture. */
export function applyEngagementLength(
  maxTokens: number,
  engagement: Engagement | null,
  effectiveMode: TurnMode,
  personalizationShape: PersonalizationShape,
  inputCalibration: InputCalibration | null,
  substanceOverride: boolean
): EngagementLengthAdjust {
  let tokens = maxTokens
  let forceTight = false
  let endWithQuestionOverride: boolean | null = null
  let instruction: string | null = null

  if (!engagement || substanceOverride) {
    return {
      max_tokens: tokens,
      force_tight_calibrated: false,
      end_with_question_override: null,
      instruction: null,
    }
  }

  if (
    engagement === 'non_answered' &&
    CALIBRATED_MODES.has(effectiveMode) &&
    personalizationShape === 'calibrated_reply'
  ) {
    forceTight = true
    endWithQuestionOverride = false
    instruction =
      'ENGAGEMENT (non_answered): Thinker dodged your last question. One short line — no re-ask, no escalation, no belief arcs.'
    const tightCalibration: InputCalibration = {
      word_count: inputCalibration?.word_count ?? 1,
      preference_pivot: false,
      tight_calibrated: true,
    }
    tokens = Math.min(300, applyProportionalTokenCap(tokens, tightCalibration))
  }

  if (
    engagement === 'engaged' &&
    effectiveMode === 'converse' &&
    personalizationShape === 'calibrated_reply' &&
    !(inputCalibration?.tight_calibrated && inputCalibration.preference_pivot)
  ) {
    instruction =
      'ENGAGEMENT (engaged): Thinker substantively answered your last question. Build on their answer — do not restart the thread.'
    tokens = Math.round(tokens * 1.25)
  }

  if (engagement === 'pivoted' && effectiveMode === 'converse') {
    instruction =
      'ENGAGEMENT (pivoted): Thinker moved on without answering. Follow the new thread — do not re-ask the prior question.'
  }

  return {
    max_tokens: tokens,
    force_tight_calibrated: forceTight,
    end_with_question_override: endWithQuestionOverride,
    instruction,
  }
}
