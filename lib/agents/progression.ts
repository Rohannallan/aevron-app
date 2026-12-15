// lib/agents/progression.ts
// Contextual next-agent options based on what agent just ran and what it said.
// Called in IdeaPanel to render the "What next?" progression section.

import type { SignalOutput } from '@/app/agents/signal'

export type AgentToRun =
  | 'validator'
  | 'advisor'
  | 'analyst'
  | 'executor'
  | 'explainer'
  | 'developer'
  | 'explorer'
  | 'signal'

export interface NextAgentOption {
  agent: AgentToRun
  label: string
  reason: string
}

export function getNextAgentOptions(
  agentType: string | null,
  output: Record<string, unknown> | null
): NextAgentOption[] {
  if (!agentType) return []

  switch (agentType) {
    case 'validator': {
      const verdict = output?.verdict as string | undefined
      if (verdict === 'pursue') {
        return [
          { agent: 'executor', label: 'Build execution plan', reason: "You've validated it — now plan it" },
          { agent: 'advisor', label: 'Get advice on approach', reason: 'How to pursue this specifically' },
          { agent: 'explorer', label: 'Explore this further', reason: 'Think through the opportunity in depth' },
        ]
      }
      if (verdict === 'pivot') {
        return [
          { agent: 'advisor', label: 'Get advice on the pivot', reason: 'What specifically to change' },
          { agent: 'explorer', label: 'Explore the pivot direction', reason: 'Think through what the pivot means' },
          { agent: 'developer', label: 'Develop the pivoted idea', reason: 'Reframe the idea with the pivot in mind' },
        ]
      }
      if (verdict === 'kill') {
        return [
          { agent: 'explorer', label: 'Explore why it failed', reason: 'Understand what the kill reveals' },
          { agent: 'developer', label: 'Develop adjacent ideas', reason: 'What related idea is worth pursuing instead' },
        ]
      }
      if (verdict === 'wait') {
        return [
          { agent: 'advisor', label: 'Get advice on timing', reason: 'What specifically to wait for' },
          { agent: 'developer', label: 'Develop the idea now', reason: 'Keep thinking while the timing matures' },
          { agent: 'explorer', label: 'Explore the conditions', reason: 'What needs to change before pursuing' },
        ]
      }
      return []
    }

    case 'advisor': {
      const recommendation = output?.recommendation as string | undefined
      if (recommendation === 'yes') {
        return [
          { agent: 'executor', label: 'Build execution plan', reason: "You have the green light — now plan it" },
          { agent: 'explorer', label: 'Explore this further', reason: 'Think through the implications' },
        ]
      }
      if (recommendation === 'no') {
        return [
          { agent: 'explorer', label: 'Explore why not', reason: 'Understand what the no reveals' },
          { agent: 'validator', label: 'Validate the underlying idea', reason: 'Go back upstream and test the fundamentals' },
        ]
      }
      if (recommendation === 'not_yet') {
        return [
          { agent: 'validator', label: 'Get it validated', reason: 'Test if the conditions for yes exist' },
          { agent: 'developer', label: 'Develop it further', reason: 'Keep thinking while waiting' },
          { agent: 'explorer', label: 'Explore the conditions', reason: 'What needs to change' },
        ]
      }
      if (recommendation === 'reframe') {
        return [
          { agent: 'explorer', label: 'Explore the reframe', reason: 'Think through the new framing' },
          { agent: 'validator', label: 'Validate the reframe', reason: 'Test if the reframe has merit' },
          { agent: 'developer', label: 'Develop the reframe', reason: 'Build out the reframed idea' },
        ]
      }
      return []
    }

    case 'analyst': {
      const signal = output?.how_you_compare as Record<string, unknown> | undefined
      const signalValue = signal?.signal as string | undefined
      if (signalValue === 'above') {
        return [
          { agent: 'advisor', label: 'Get advice on next move', reason: 'What to do with strong metrics' },
          { agent: 'executor', label: 'Build execution plan', reason: 'Strong signal — time to act' },
          { agent: 'explorer', label: 'Explore implications', reason: 'What does this mean for the bigger picture' },
        ]
      }
      if (signalValue === 'below') {
        return [
          { agent: 'advisor', label: 'Get advice on the gap', reason: 'What specifically to change' },
          { agent: 'validator', label: 'Validate the approach', reason: 'Is the underlying strategy sound' },
          { agent: 'explorer', label: "Explore what's wrong", reason: 'Think through root causes' },
        ]
      }
      if (signalValue === 'at') {
        return [
          { agent: 'advisor', label: 'Get advice on improvement', reason: 'How to move from average to strong' },
          { agent: 'explorer', label: "Explore what's holding it", reason: "What's preventing breakthrough" },
        ]
      }
      if (signalValue === 'unclear') {
        return [
          { agent: 'advisor', label: 'Get advice on measurement', reason: 'How to get clearer signal' },
          { agent: 'explorer', label: 'Explore the uncertainty', reason: 'What the ambiguity reveals' },
        ]
      }
      return []
    }

    case 'executor': {
      return [
        { agent: 'validator', label: 'Validate this plan', reason: 'Is the plan actually sound' },
        { agent: 'advisor', label: 'Get advice on the plan', reason: 'Pressure-test specific decisions' },
        { agent: 'explorer', label: 'Explore this in depth', reason: 'Think through execution challenges' },
      ]
    }

    case 'explainer': {
      return [
        { agent: 'developer', label: 'Develop this idea', reason: 'Turn understanding into angles' },
        { agent: 'executor', label: 'Build a plan around this', reason: 'Apply the understanding' },
        { agent: 'explorer', label: 'Explore this further', reason: 'Go deeper with a thinking partner' },
      ]
    }

    case 'developer': {
      return [
        { agent: 'validator', label: 'Validate this idea', reason: 'Test if the angles have real merit' },
        { agent: 'executor', label: 'Build execution plan', reason: 'Turn development into action' },
        { agent: 'explorer', label: 'Explore this further', reason: 'Think through the angles in depth' },
      ]
    }

    case 'signal': {
      const signalType = (output as unknown as SignalOutput)?.signal_type
      if (signalType === 'contradicts') {
        return [
          { agent: 'validator', label: 'Validate this contradiction', reason: 'Is the contradiction real?' },
          { agent: 'advisor', label: 'Get advice on this', reason: 'What should I do with this tension?' },
          { agent: 'explorer', label: 'Explore this further', reason: 'Think through the implications' },
        ]
      }
      return [
        { agent: 'developer', label: 'Develop this idea', reason: 'Turn the pattern into angles' },
        { agent: 'executor', label: 'Build a plan around this', reason: 'Act on the signal' },
        { agent: 'explorer', label: 'Explore this further', reason: 'Go deeper with a thinking partner' },
      ]
    }

    default:
      return []
  }
}

const AGENT_ABBREVIATIONS: Record<string, string> = {
  developer: 'D',
  validator: 'V',
  advisor: 'Ad',
  analyst: 'An',
  executor: 'E',
  explainer: 'Ex',
  signal: 'S',
}

/**
 * Given the full progression history for an idea, returns a label
 * for each entry: D1, V1, E1, etc.
 * The number is the sequential count of that agent type on this idea.
 */
export function getProgressionLabels(
  progressions: Array<{ agent_type: string; created_at: string }>
): string[] {
  const counts: Record<string, number> = {}
  return progressions.map((p) => {
    const abbr = AGENT_ABBREVIATIONS[p.agent_type] ?? p.agent_type.slice(0, 2).toUpperCase()
    counts[p.agent_type] = (counts[p.agent_type] ?? 0) + 1
    return `${abbr}${counts[p.agent_type]}`
  })
}
