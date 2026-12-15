import type { SupabaseClient } from '@supabase/supabase-js'
import { formatExplorerSessionContext } from '@/lib/exploration/matched-agent-generation'
import type { ConnectorCaptureMeta } from '@/lib/agents/contracts'

export type SessionMessageForOrchestrate = {
  role: string
  content: string
  turn_number: number | null
  matching_agent: string | null
}

/** Routing hints from Explorer stamps + user phrasing — not a substitute for sessionContext. */
export function buildOrchestrateCaptureMetaFromSession(
  messages: SessionMessageForOrchestrate[] = []
): ConnectorCaptureMeta {
  const agents = new Set(
    messages
      .map((m) => m.matching_agent)
      .filter((a): a is string => typeof a === 'string' && a.length > 0)
  )
  const userBlob = messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n')

  const requiresValidation =
    agents.has('validator') ||
    /\b(validate|validation|stress[- ]?test|worth pursuing|falsif(?:y|ier))\b/i.test(
      userBlob
    )
  const requiresExecution =
    agents.has('executor') ||
    agents.has('developer') ||
    /\b(build|draft|roadmap|implement|ship|study plan|syllabus)\b/i.test(userBlob)
  const requiresAnalysis =
    agents.has('analyst') ||
    /\b(analy[sz]e|metrics?|drivers?|numbers|literature|evidence)\b/i.test(userBlob)
  const requiresExplanation =
    agents.has('explainer') ||
    /\b(explain|teach|walk me through|how does|mechanism)\b/i.test(userBlob)
  const requiresRecommendation =
    agents.has('advisor') ||
    /\b(should i|recommend|decide|what (?:do|should) i)\b/i.test(userBlob) ||
    (!requiresValidation &&
      !requiresExecution &&
      !requiresAnalysis &&
      !requiresExplanation)

  return {
    ideaIntent: 'generative',
    posture: 'seeking',
    ideaCount: 1,
    strengthScore: 0.7,
    activeEdgeCount: 0,
    themes: [],
    contradictionFlag: false,
    captureType: 'idea',
    requiresExternal: false,
    requiresValidation,
    requiresExecution,
    requiresRecommendation,
    requiresAnalysis,
    requiresExplanation,
    isSignal: false,
    activePersona: '',
  }
}

export function buildSessionContextFromMessages(
  messages: SessionMessageForOrchestrate[]
): string | undefined {
  if (!messages.length) return undefined
  const formatted = formatExplorerSessionContext(messages)
  return formatted.trim() || undefined
}

export async function loadLatestSessionMessagesForIdea(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  sessionId?: string | null
}): Promise<{ sessionId: string | null; messages: SessionMessageForOrchestrate[] }> {
  let sessionId = args.sessionId ?? null

  if (!sessionId) {
    const { data: session } = await args.supabase
      .from('exploration_sessions')
      .select('id')
      .eq('user_id', args.userId)
      .eq('idea_id', args.ideaId)
      .in('status', ['completed', 'ending', 'active'])
      .is('deleted_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    sessionId = typeof session?.id === 'string' ? session.id : null
  }

  if (!sessionId) {
    return { sessionId: null, messages: [] }
  }

  const { data, error } = await args.supabase
    .from('session_messages')
    .select('role, content, turn_number, matching_agent')
    .eq('session_id', sessionId)
    .in('role', ['user', 'assistant'])
    .order('turn_number', { ascending: true })

  if (error) throw error

  return {
    sessionId,
    messages: (data ?? []).map((row) => ({
      role: typeof row.role === 'string' ? row.role : '',
      content: typeof row.content === 'string' ? row.content : '',
      turn_number: typeof row.turn_number === 'number' ? row.turn_number : null,
      matching_agent:
        typeof row.matching_agent === 'string' ? row.matching_agent : null,
    })),
  }
}
