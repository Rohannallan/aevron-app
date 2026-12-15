import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ExplorationSession,
  PipelineFollowup,
  PipelineFollowupKind,
  SessionGroundingOutcome,
  SessionPositionBearingPrecheck,
} from '@/app/agents/explorer-types'
import { normalizeSessionState } from '@/app/agents/explorer-engagement'
import type { MintReplyTier1Status } from '@/lib/capture/tier1-grounding'
import { insertNotification } from '@/lib/notifications/insert'
import { threadIdForIdea } from '@/lib/threads/prep-grounding'

type ReconciliationRow = {
  id: string
  user_id: string
  idea_id: string
  session_id: string
  turn_number: number
  grounding_outcome: SessionGroundingOutcome
  position_bearing_precheck: SessionPositionBearingPrecheck
  status: 'awaiting' | 'resolved'
  followup_kind: PipelineFollowupKind | null
  followup_body: string | null
  resolved_at: string | null
  created_at: string
}

function truncateSnippet(text: string, max = 180): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

export function groundingOutcomeFromTier1(
  mintedIdeaId: string | null | undefined,
  status: MintReplyTier1Status | null
): SessionGroundingOutcome {
  if (!mintedIdeaId) return 'not_applicable'
  if (status === 'caught') return 'tier1_caught'
  return 'tier0_only'
}

export function positionBearingPrecheckFromMatches(
  heuristicFired: boolean,
  matchCount: number
): SessionPositionBearingPrecheck {
  if (!heuristicFired) return 'skipped'
  return matchCount > 0 ? 'folded' : 'no_match'
}

export function serializePipelineFollowups(
  followups: PipelineFollowup[] | undefined
): string | null {
  if (!followups?.length) return null

  const lines = [
    'PIPELINE FOLLOW-UP (same session — after an earlier reply; this is not a dashboard ping)',
  ]
  for (const item of followups) {
    const label = item.kind === 'retraction' ? 'correction' : 'addition'
    lines.push(`[${label} after turn ${item.turn_number}] ${item.body}`)
  }
  lines.push(
    'Name this honestly if you speak. A correction is a correction, not a new discovery.'
  )
  return lines.join('\n')
}

export async function stampTurnGroundingOutcome(args: {
  supabase: SupabaseClient
  session: Pick<ExplorationSession, 'id' | 'user_id'>
  assistantMessageId: string
  turnNumber: number
  ideaId: string | null
  groundingOutcome: SessionGroundingOutcome
  positionBearingPrecheck: SessionPositionBearingPrecheck
  matchingAgent?: string | null
}): Promise<void> {
  const {
    supabase,
    session,
    assistantMessageId,
    turnNumber,
    ideaId,
    groundingOutcome,
    positionBearingPrecheck,
    matchingAgent,
  } = args

  const { error: updateError } = await supabase
    .from('session_messages')
    .update({
      grounding_outcome: groundingOutcome,
      position_bearing_precheck: positionBearingPrecheck,
      matching_agent: matchingAgent ?? null,
    })
    .eq('id', assistantMessageId)

  if (updateError) {
    console.error(
      '[explorer] grounding_outcome stamp failed:',
      updateError.message
    )
  }

  let awaiting = false
  if (groundingOutcome === 'tier0_only' && ideaId) {
    awaiting = await insertAwaitingReconciliation({
      supabase,
      userId: session.user_id,
      ideaId,
      sessionId: session.id,
      turnNumber,
      groundingOutcome,
      positionBearingPrecheck,
    })
  }

  console.log(
    `[explorer] grounding_outcome session=${session.id} turn=${turnNumber} idea=${ideaId ?? 'none'} outcome=${groundingOutcome} precheck=${positionBearingPrecheck} awaiting=${awaiting}`
  )
}

async function insertAwaitingReconciliation(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  sessionId: string
  turnNumber: number
  groundingOutcome: SessionGroundingOutcome
  positionBearingPrecheck: SessionPositionBearingPrecheck
}): Promise<boolean> {
  const { error } = await args.supabase.from('explorer_turn_reconciliation').upsert(
    {
      user_id: args.userId,
      idea_id: args.ideaId,
      session_id: args.sessionId,
      turn_number: args.turnNumber,
      grounding_outcome: args.groundingOutcome,
      position_bearing_precheck: args.positionBearingPrecheck,
      status: 'awaiting',
    },
    {
      onConflict: 'idea_id,session_id,turn_number',
      ignoreDuplicates: true,
    }
  )
  if (error) {
    console.error(
      '[explorer] awaiting reconciliation insert failed:',
      error.message
    )
    return false
  }
  return true
}

export async function loadResolvedPipelineFollowups(
  supabase: SupabaseClient,
  sessionId: string
): Promise<PipelineFollowup[]> {
  const { data, error } = await supabase
    .from('explorer_turn_reconciliation')
    .select(
      'id, turn_number, followup_kind, followup_body, resolved_at, created_at, status'
    )
    .eq('session_id', sessionId)
    .eq('status', 'resolved')
    .not('followup_kind', 'is', null)
    .not('followup_body', 'is', null)
    .order('resolved_at', { ascending: true })

  if (error) {
    console.error(
      '[explorer] pipeline followup load failed:',
      error.message
    )
    return []
  }

  const followups: PipelineFollowup[] = []
  for (const row of data ?? []) {
    const kind = row.followup_kind as PipelineFollowupKind | null
    const body = typeof row.followup_body === 'string' ? row.followup_body.trim() : ''
    if (!kind || !body) continue
    followups.push({
      id: row.id as string,
      kind,
      body,
      turn_number: row.turn_number as number,
      created_at: (row.resolved_at as string | null) ?? (row.created_at as string),
    })
  }
  return followups
}

export function mergePipelineFollowups(
  existing: PipelineFollowup[] | undefined,
  incoming: PipelineFollowup[]
): PipelineFollowup[] {
  const byId = new Map<string, PipelineFollowup>()
  for (const item of existing ?? []) byId.set(item.id, item)
  for (const item of incoming) byId.set(item.id, item)
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export async function hydrateSessionPipelineFollowups(
  supabase: SupabaseClient,
  session: ExplorationSession
): Promise<ExplorationSession> {
  const fromTable = await loadResolvedPipelineFollowups(supabase, session.id)
  if (fromTable.length === 0 && !session.state?.pending_pipeline_followups?.length) {
    return session
  }
  const state = normalizeSessionState(session.state)
  return {
    ...session,
    state: {
      ...state,
      pending_pipeline_followups: mergePipelineFollowups(
        state.pending_pipeline_followups,
        fromTable
      ),
    },
  }
}

type EdgeFinding = {
  peerId: string
  insight: string | null
  insightScore: number
  contradiction: boolean
  contradictionReason: string | null
}

async function loadIdeaFindings(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<{ findings: EdgeFinding[]; peerContent: Map<string, string> }> {
  const { data: edges, error } = await supabase
    .from('knowledge_graph_edges')
    .select(
      'source_idea_id, target_idea_id, insight, insight_score, contradiction, contradiction_reason'
    )
    .eq('user_id', userId)
    .is('archived_at', null)
    .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)

  if (error) {
    console.error('[connector] pipeline followup edge load failed:', error.message)
    return { findings: [], peerContent: new Map() }
  }

  const findings: EdgeFinding[] = []
  const peerIds = new Set<string>()
  for (const row of edges ?? []) {
    const source = row.source_idea_id as string
    const target = row.target_idea_id as string
    const peerId = source === ideaId ? target : source
    if (!peerId || peerId === ideaId) continue
    peerIds.add(peerId)
    findings.push({
      peerId,
      insight: typeof row.insight === 'string' ? row.insight.trim() : null,
      insightScore: typeof row.insight_score === 'number' ? row.insight_score : 0,
      contradiction: row.contradiction === true,
      contradictionReason:
        typeof row.contradiction_reason === 'string'
          ? row.contradiction_reason.trim()
          : null,
    })
  }

  const peerContent = new Map<string, string>()
  if (peerIds.size > 0) {
    const { data: peers } = await supabase
      .from('ideas')
      .select('id, raw_content')
      .eq('user_id', userId)
      .in('id', [...peerIds])
    for (const peer of peers ?? []) {
      peerContent.set(peer.id as string, (peer.raw_content as string) ?? '')
    }
  }

  return { findings, peerContent }
}

function formatReconciliationBody(
  findings: EdgeFinding[],
  peerContent: Map<string, string>
): string | null {
  const ranked = [...findings]
    .filter((item) => !item.contradiction)
    .sort((a, b) => {
      const aHas = a.insight ? 1 : 0
      const bHas = b.insight ? 1 : 0
      if (bHas !== aHas) return bHas - aHas
      return b.insightScore - a.insightScore
    })
  const best = ranked[0]
  if (!best) return null

  if (best.insight) {
    return `This connected to something new after that reply: ${best.insight}`
  }
  const snippet = truncateSnippet(peerContent.get(best.peerId) ?? '')
  if (!snippet) return null
  return `This connected to something new after that reply — it now sits next to: "${snippet}"`
}

function formatRetractionBody(
  reason: string | null,
  findings: EdgeFinding[],
  peerContent: Map<string, string>
): string {
  const contradicted = findings.find((item) => item.contradiction)
  const peerSnippet = contradicted
    ? truncateSnippet(peerContent.get(contradicted.peerId) ?? '')
    : ''
  const where = peerSnippet ? `"${peerSnippet}"` : 'another thought you already recorded'
  const payload =
    (reason ?? contradicted?.contradictionReason)?.trim() ||
    'those two claims cannot both be true'
  return `I should correct something — what I said doesn't line up with what you told me in ${where}. ${payload}`
}

export async function reconcileExplorerTurnsForIdea(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  contradiction?: boolean
  contradictionReason?: string | null
}): Promise<void> {
  const { supabase, userId, ideaId } = args

  const { data: rows, error } = await supabase
    .from('explorer_turn_reconciliation')
    .select('*')
    .eq('user_id', userId)
    .eq('idea_id', ideaId)
    .eq('status', 'awaiting')

  if (error) {
    console.error(
      '[connector] awaiting reconciliation lookup failed:',
      error.message
    )
    return
  }
  if (!rows?.length) return

  const { findings, peerContent } = await loadIdeaFindings(supabase, userId, ideaId)
  const contradiction =
    args.contradiction === true || findings.some((item) => item.contradiction)
  const contradictionReason =
    args.contradictionReason?.trim() ||
    findings.find((item) => item.contradiction)?.contradictionReason ||
    null

  for (const raw of rows) {
    const row = raw as ReconciliationRow
    const precheckAlreadyFolded = row.position_bearing_precheck === 'folded'
    const genuineMiss = contradiction && !precheckAlreadyFolded

    let kind: PipelineFollowupKind | null = null
    let body: string | null = null
    if (genuineMiss) {
      kind = 'retraction'
      body = formatRetractionBody(contradictionReason, findings, peerContent)
    } else {
      kind = 'reconciliation'
      body = formatReconciliationBody(findings, peerContent)
    }

    if (!kind || !body) {
      if (precheckAlreadyFolded && contradiction) {
        await supabase
          .from('explorer_turn_reconciliation')
          .update({
            status: 'resolved',
            resolved_at: new Date().toISOString(),
          })
          .eq('id', row.id)
          .eq('status', 'awaiting')
      }
      console.log(
        `[connector] pipeline_followup skip session=${row.session_id} turn=${row.turn_number} idea=${ideaId} contradiction=${contradiction} folded=${precheckAlreadyFolded}`
      )
      continue
    }

    const resolvedAt = new Date().toISOString()
    const { data: resolvedRow, error: updateError } = await supabase
      .from('explorer_turn_reconciliation')
      .update({
        status: 'resolved',
        followup_kind: kind,
        followup_body: body,
        resolved_at: resolvedAt,
      })
      .eq('id', row.id)
      .eq('status', 'awaiting')
      .select('id')
      .maybeSingle()

    if (updateError) {
      console.error(
        '[connector] pipeline followup resolve failed:',
        updateError.message
      )
      continue
    }

    // A replaced turn or another worker can remove/resolve this row meanwhile.
    if (!resolvedRow) continue
    // The reconciliation row is authoritative. Hydration reads it on the next
    // turn; a detached whole-session write here would overwrite newer reasoning.
    const threadId = await threadIdForIdea(supabase, userId, ideaId)
    await insertNotification(supabase, {
      userId,
      type: 'thought_evolution',
      message:
        kind === 'retraction'
          ? 'A position was retracted after later evidence.'
          : 'A thought was reconciled with later evidence.',
      ideaId,
      threadId,
      sessionId: row.session_id,
      payload: {
        kind,
        turn_number: row.turn_number,
      },
    })
    console.log(
      `[connector] pipeline_followup session=${row.session_id} turn=${row.turn_number} idea=${ideaId} kind=${kind}`
    )
  }
}
