import type { SupabaseClient } from '@supabase/supabase-js'
import {
  isFamilyRelationship,
  parseConnectionPriors,
  type ConnectionAgencyAction,
  type ConnectionDismissReason,
  withBoostedPair,
  withDismissedPair,
  withoutDismissedPair,
} from '@/lib/connections/agency'

export type ConnectionAgencyResult =
  | {
      ok: true
      action: ConnectionAgencyAction
      edge: {
        id: string
        source_idea_id: string
        target_idea_id: string
        feedback: 'helpful' | 'not_helpful' | null
        archived_at: string | null
        user_archived: boolean
        user_pinned: boolean
        exclude_from_agents: boolean
        insight_locked: boolean
        dismiss_reason: ConnectionDismissReason | null
        relationship_type: string | null
        insight: string | null
        insight_score: number | null
        strength_score: number | null
        contradiction: boolean | null
        origin: string
      }
    }
  | { ok: false; status: number; error: string }

type EdgeRow = {
  id: string
  user_id: string
  source_idea_id: string
  target_idea_id: string
  feedback: 'helpful' | 'not_helpful' | null
  archived_at: string | null
  user_archived: boolean | null
  user_pinned: boolean | null
  exclude_from_agents?: boolean | null
  insight_locked?: boolean | null
  dismiss_reason?: string | null
  relationship_type: string | null
  insight: string | null
  insight_score: number | null
  strength_score: number | null
  contradiction: boolean | null
  origin: string | null
}

const DISMISS_REASONS = new Set<ConnectionDismissReason>([
  'wrong_pair',
  'weak_insight',
  'not_useful_now',
])

export function parseDismissReason(
  raw: unknown
): ConnectionDismissReason | null {
  if (typeof raw !== 'string') return null
  return DISMISS_REASONS.has(raw as ConnectionDismissReason)
    ? (raw as ConnectionDismissReason)
    : null
}

async function loadIdeaThemes(
  supabase: SupabaseClient,
  ideaIds: string[]
): Promise<string[]> {
  const { data } = await supabase.from('ideas').select('themes').in('id', ideaIds)
  const themes = new Set<string>()
  for (const row of data ?? []) {
    const list = row.themes
    if (!Array.isArray(list)) continue
    for (const t of list) {
      if (typeof t === 'string' && t.trim()) themes.add(t.trim())
    }
  }
  return [...themes].slice(0, 24)
}

async function emitAgencyEvent(
  supabase: SupabaseClient,
  opts: {
    userId: string
    edgeId: string | null
    sourceIdeaId: string
    targetIdeaId: string
    action: ConnectionAgencyAction
    themes: string[]
    meta?: Record<string, unknown>
  }
): Promise<void> {
  const { error } = await supabase.from('connection_agency_events').insert({
    user_id: opts.userId,
    edge_id: opts.edgeId,
    source_idea_id: opts.sourceIdeaId,
    target_idea_id: opts.targetIdeaId,
    action: opts.action,
    themes: opts.themes,
    meta: opts.meta ?? {},
  })
  if (error) {
    console.error('[connection-agency] event insert failed:', error.message)
  }
}

export async function updateConnectionPriors(
  supabase: SupabaseClient,
  userId: string,
  mutate: (priors: ReturnType<typeof parseConnectionPriors>) => ReturnType<
    typeof parseConnectionPriors
  >
): Promise<void> {
  const { data: profile, error: readError } = await supabase
    .from('user_profiles')
    .select('connection_priors')
    .eq('user_id', userId)
    .maybeSingle()

  if (readError) {
    console.error('[connection-agency] priors read failed:', readError.message)
    return
  }

  const next = mutate(parseConnectionPriors(profile?.connection_priors))
  const { error: writeError } = await supabase
    .from('user_profiles')
    .update({ connection_priors: next })
    .eq('user_id', userId)

  if (writeError) {
    console.error('[connection-agency] priors write failed:', writeError.message)
  }
}

function mapEdge(edge: EdgeRow) {
  return {
    id: edge.id,
    source_idea_id: edge.source_idea_id,
    target_idea_id: edge.target_idea_id,
    feedback: edge.feedback,
    archived_at: edge.archived_at,
    user_archived: Boolean(edge.user_archived),
    user_pinned: Boolean(edge.user_pinned),
    exclude_from_agents: Boolean(edge.exclude_from_agents),
    insight_locked: Boolean(edge.insight_locked),
    dismiss_reason: parseDismissReason(edge.dismiss_reason),
    relationship_type: edge.relationship_type,
    insight: edge.insight,
    insight_score: edge.insight_score,
    strength_score: edge.strength_score,
    contradiction: edge.contradiction,
    origin: edge.origin ?? 'tagger',
  }
}

const EDGE_SELECT =
  'id, user_id, source_idea_id, target_idea_id, feedback, archived_at, user_archived, user_pinned, exclude_from_agents, insight_locked, dismiss_reason, relationship_type, insight, insight_score, strength_score, contradiction, contradiction_reason, origin'

export async function applyConnectionAgency(
  supabase: SupabaseClient,
  userId: string,
  edgeId: string,
  action: 'helpful' | 'dismiss' | 'restore',
  opts?: { reason?: ConnectionDismissReason | null }
): Promise<ConnectionAgencyResult> {
  const { data: edge, error: edgeError } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('id', edgeId)
    .single()

  if (edgeError || !edge || edge.user_id !== userId) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  const row = edge as EdgeRow

  if (action === 'dismiss' && isFamilyRelationship(row.relationship_type)) {
    return {
      ok: false,
      status: 400,
      error: 'Structural connections cannot be dismissed',
    }
  }

  const now = new Date().toISOString()
  const themes = await loadIdeaThemes(supabase, [
    row.source_idea_id,
    row.target_idea_id,
  ])
  const reason = opts?.reason ?? null

  if (action === 'helpful') {
    const nudgedStrength = Math.min(
      1,
      Math.max(0, (typeof row.strength_score === 'number' ? row.strength_score : 0) + 0.05)
    )
    const { data: updated, error: updateError } = await supabase
      .from('knowledge_graph_edges')
      .update({
        feedback: 'helpful',
        feedback_given_at: now,
        strength_score: nudgedStrength,
      })
      .eq('id', edgeId)
      .select(EDGE_SELECT)
      .single()

    if (updateError || !updated) {
      console.error('[connection-agency] helpful update:', updateError)
      return { ok: false, status: 500, error: 'Internal server error' }
    }

    await updateConnectionPriors(supabase, userId, (priors) =>
      withBoostedPair(priors, row.source_idea_id, row.target_idea_id, 1.1, themes)
    )

    await emitAgencyEvent(supabase, {
      userId,
      edgeId,
      sourceIdeaId: row.source_idea_id,
      targetIdeaId: row.target_idea_id,
      action: 'connection.helpful',
      themes,
      meta: { strength_nudge: 0.05 },
    })

    return {
      ok: true,
      action: 'connection.helpful',
      edge: mapEdge(updated as EdgeRow),
    }
  }

  if (action === 'dismiss') {
    const { data: updated, error: updateError } = await supabase
      .from('knowledge_graph_edges')
      .update({
        feedback: 'not_helpful',
        feedback_given_at: now,
        archived_at: now,
        user_archived: true,
        dismiss_reason: reason,
      })
      .eq('id', edgeId)
      .select(EDGE_SELECT)
      .single()

    if (updateError || !updated) {
      console.error('[connection-agency] dismiss update:', updateError)
      return { ok: false, status: 500, error: 'Internal server error' }
    }

    await updateConnectionPriors(supabase, userId, (priors) =>
      withDismissedPair(priors, row.source_idea_id, row.target_idea_id, themes)
    )

    await emitAgencyEvent(supabase, {
      userId,
      edgeId,
      sourceIdeaId: row.source_idea_id,
      targetIdeaId: row.target_idea_id,
      action: 'connection.dismiss',
      themes,
      meta: {
        relationship_type: row.relationship_type,
        reason: reason ?? null,
      },
    })

    return {
      ok: true,
      action: 'connection.dismiss',
      edge: mapEdge(updated as EdgeRow),
    }
  }

  // Explicit restore reopens the original relation, including a contradiction.
  // Clear only its live marker; retain the session-resolution audit.
  const { data: updated, error: updateError } = await supabase
    .from('knowledge_graph_edges')
    .update({
      feedback: null,
      feedback_given_at: null,
      archived_at: null,
      resolution_id: null,
      user_archived: false,
      dismiss_reason: null,
    })
    .eq('id', edgeId)
    .select(EDGE_SELECT)
    .single()

  if (updateError || !updated) {
    console.error('[connection-agency] restore update:', updateError)
    return { ok: false, status: 500, error: 'Internal server error' }
  }

  await updateConnectionPriors(supabase, userId, (priors) =>
    withoutDismissedPair(priors, row.source_idea_id, row.target_idea_id)
  )

  await emitAgencyEvent(supabase, {
    userId,
    edgeId,
    sourceIdeaId: row.source_idea_id,
    targetIdeaId: row.target_idea_id,
    action: 'connection.restore',
    themes,
  })

  return {
    ok: true,
    action: 'connection.restore',
    edge: mapEdge(updated as EdgeRow),
  }
}

export async function editConnectionInsight(
  supabase: SupabaseClient,
  userId: string,
  edgeId: string,
  insight: string
): Promise<ConnectionAgencyResult> {
  const trimmed = insight.trim()
  if (!trimmed || trimmed.length > 600) {
    return { ok: false, status: 400, error: 'Insight must be 1–600 characters' }
  }

  const { data: edge, error: edgeError } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('id', edgeId)
    .single()

  if (edgeError || !edge || edge.user_id !== userId) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  const row = edge as EdgeRow
  if (isFamilyRelationship(row.relationship_type)) {
    return { ok: false, status: 400, error: 'Structural insights cannot be edited' }
  }

  const { data: updated, error: updateError } = await supabase
    .from('knowledge_graph_edges')
    .update({
      insight: trimmed,
      insight_locked: true,
    })
    .eq('id', edgeId)
    .select(EDGE_SELECT)
    .single()

  if (updateError || !updated) {
    console.error('[connection-agency] insight edit:', updateError)
    return { ok: false, status: 500, error: 'Internal server error' }
  }

  const themes = await loadIdeaThemes(supabase, [
    row.source_idea_id,
    row.target_idea_id,
  ])

  await emitAgencyEvent(supabase, {
    userId,
    edgeId,
    sourceIdeaId: row.source_idea_id,
    targetIdeaId: row.target_idea_id,
    action: 'connection.insight_edit',
    themes,
    meta: { previous_insight: row.insight },
  })

  return {
    ok: true,
    action: 'connection.insight_edit',
    edge: mapEdge(updated as EdgeRow),
  }
}

export async function setEdgeExcludedFromAgents(
  supabase: SupabaseClient,
  userId: string,
  edgeId: string,
  excluded: boolean
): Promise<ConnectionAgencyResult> {
  const { data: edge, error: edgeError } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('id', edgeId)
    .single()

  if (edgeError || !edge || edge.user_id !== userId) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  const row = edge as EdgeRow
  if (isFamilyRelationship(row.relationship_type)) {
    return {
      ok: false,
      status: 400,
      error: 'Structural connections cannot be excluded this way',
    }
  }

  const { data: updated, error: updateError } = await supabase
    .from('knowledge_graph_edges')
    .update({ exclude_from_agents: excluded })
    .eq('id', edgeId)
    .select(EDGE_SELECT)
    .single()

  if (updateError || !updated) {
    console.error('[connection-agency] exclude update:', updateError)
    return { ok: false, status: 500, error: 'Internal server error' }
  }

  const themes = await loadIdeaThemes(supabase, [
    row.source_idea_id,
    row.target_idea_id,
  ])

  await emitAgencyEvent(supabase, {
    userId,
    edgeId,
    sourceIdeaId: row.source_idea_id,
    targetIdeaId: row.target_idea_id,
    action: excluded ? 'connection.exclude' : 'connection.include',
    themes,
  })

  return {
    ok: true,
    action: excluded ? 'connection.exclude' : 'connection.include',
    edge: mapEdge(updated as EdgeRow),
  }
}

export async function formConnection(
  supabase: SupabaseClient,
  userId: string,
  sourceIdeaId: string,
  targetIdeaId: string
): Promise<ConnectionAgencyResult> {
  if (sourceIdeaId === targetIdeaId) {
    return { ok: false, status: 400, error: 'Cannot connect an idea to itself' }
  }

  const { data: ideas, error: ideasError } = await supabase
    .from('ideas')
    .select('id, user_id, status, deletion_scheduled_at')
    .eq('user_id', userId)
    .in('id', [sourceIdeaId, targetIdeaId])

  if (ideasError || !ideas || ideas.length !== 2) {
    return { ok: false, status: 404, error: 'Ideas not found' }
  }

  for (const idea of ideas) {
    if (idea.deletion_scheduled_at) {
      return { ok: false, status: 400, error: 'Cannot link a deleted idea' }
    }
  }

  const { data: existingForward } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('user_id', userId)
    .eq('source_idea_id', sourceIdeaId)
    .eq('target_idea_id', targetIdeaId)
    .maybeSingle()

  const { data: existingReverse } = existingForward
    ? { data: null }
    : await supabase
        .from('knowledge_graph_edges')
        .select(EDGE_SELECT)
        .eq('user_id', userId)
        .eq('source_idea_id', targetIdeaId)
        .eq('target_idea_id', sourceIdeaId)
        .maybeSingle()

  const existing = (existingForward ?? existingReverse) as EdgeRow | null

  if (existing && !existing.archived_at && !existing.user_archived) {
    return { ok: false, status: 409, error: 'Connection already exists' }
  }

  const themes = await loadIdeaThemes(supabase, [sourceIdeaId, targetIdeaId])

  // Revive a previously dismissed/archived edge as a user-formed link
  if (existing) {
    const { data: updated, error: updateError } = await supabase
      .from('knowledge_graph_edges')
      .update({
        origin: 'user',
        user_pinned: true,
        user_archived: false,
        archived_at: null,
        resolution_id: null,
        feedback: 'helpful',
        feedback_given_at: new Date().toISOString(),
        relationship_type: isFamilyRelationship(existing.relationship_type)
          ? existing.relationship_type
          : 'similar',
        strength_score: Math.max(existing.strength_score ?? 0.6, 0.6),
      })
      .eq('id', existing.id)
      .select(EDGE_SELECT)
      .single()

    if (updateError || !updated) {
      console.error('[connection-agency] form revive:', updateError)
      return { ok: false, status: 500, error: 'Internal server error' }
    }

    await updateConnectionPriors(supabase, userId, (priors) =>
      withBoostedPair(
        withoutDismissedPair(priors, sourceIdeaId, targetIdeaId),
        sourceIdeaId,
        targetIdeaId,
        2,
        themes
      )
    )

    await emitAgencyEvent(supabase, {
      userId,
      edgeId: updated.id,
      sourceIdeaId,
      targetIdeaId,
      action: 'connection.form',
      themes,
      meta: { revived: true },
    })

    return {
      ok: true,
      action: 'connection.form',
      edge: mapEdge(updated as EdgeRow),
    }
  }

  const { data: inserted, error: insertError } = await supabase
    .from('knowledge_graph_edges')
    .insert({
      source_idea_id: sourceIdeaId,
      target_idea_id: targetIdeaId,
      user_id: userId,
      relationship_type: 'similar',
      strength_score: 0.65,
      origin: 'user',
      user_pinned: true,
      user_archived: false,
      archived_at: null,
      feedback: 'helpful',
      feedback_given_at: new Date().toISOString(),
    })
    .select(EDGE_SELECT)
    .single()

  if (insertError || !inserted) {
    console.error('[connection-agency] form insert:', insertError)
    return { ok: false, status: 500, error: 'Internal server error' }
  }

  await updateConnectionPriors(supabase, userId, (priors) =>
    withBoostedPair(priors, sourceIdeaId, targetIdeaId, 2, themes)
  )

  await emitAgencyEvent(supabase, {
    userId,
    edgeId: inserted.id,
    sourceIdeaId,
    targetIdeaId,
    action: 'connection.form',
    themes,
  })

  return {
    ok: true,
    action: 'connection.form',
    edge: mapEdge(inserted as EdgeRow),
  }
}

export async function setEdgePinned(
  supabase: SupabaseClient,
  userId: string,
  edgeId: string,
  pinned: boolean
): Promise<ConnectionAgencyResult> {
  const { data: edge, error: edgeError } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('id', edgeId)
    .single()

  if (edgeError || !edge || edge.user_id !== userId) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  const row = edge as EdgeRow
  if (isFamilyRelationship(row.relationship_type)) {
    return {
      ok: false,
      status: 400,
      error: 'Structural connections cannot be pinned',
    }
  }

  const themes = await loadIdeaThemes(supabase, [
    row.source_idea_id,
    row.target_idea_id,
  ])

  const { data: updated, error: updateError } = await supabase
    .from('knowledge_graph_edges')
    .update({
      user_pinned: pinned,
      // Pinning an archived edge restores it to the active graph
      ...(pinned
        ? { archived_at: null, user_archived: false, resolution_id: null }
        : {}),
    })
    .eq('id', edgeId)
    .select(EDGE_SELECT)
    .single()

  if (updateError || !updated) {
    console.error('[connection-agency] pin update:', updateError)
    return { ok: false, status: 500, error: 'Internal server error' }
  }

  const action: ConnectionAgencyAction = pinned
    ? 'connection.pin'
    : 'connection.unpin'

  if (pinned) {
    await updateConnectionPriors(supabase, userId, (priors) =>
      withBoostedPair(
        withoutDismissedPair(priors, row.source_idea_id, row.target_idea_id),
        row.source_idea_id,
        row.target_idea_id,
        1.5,
        themes
      )
    )
  }

  await emitAgencyEvent(supabase, {
    userId,
    edgeId,
    sourceIdeaId: row.source_idea_id,
    targetIdeaId: row.target_idea_id,
    action,
    themes,
  })

  return {
    ok: true,
    action,
    edge: mapEdge(updated as EdgeRow),
  }
}

async function findActiveSemanticEdge(
  supabase: SupabaseClient,
  userId: string,
  a: string,
  b: string
): Promise<EdgeRow | null> {
  const { data: forward } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('user_id', userId)
    .eq('source_idea_id', a)
    .eq('target_idea_id', b)
    .is('archived_at', null)
    .maybeSingle()
  if (forward && !forward.user_archived) return forward as EdgeRow

  const { data: reverse } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('user_id', userId)
    .eq('source_idea_id', b)
    .eq('target_idea_id', a)
    .is('archived_at', null)
    .maybeSingle()
  if (reverse && !reverse.user_archived) return reverse as EdgeRow
  return null
}

/** Rewire one endpoint of a semantic edge onto another idea. */
export async function rewireEdge(
  supabase: SupabaseClient,
  userId: string,
  edgeId: string,
  endpoint: 'source' | 'target',
  newIdeaId: string
): Promise<ConnectionAgencyResult> {
  const { data: edge, error: edgeError } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('id', edgeId)
    .single()

  if (edgeError || !edge || edge.user_id !== userId) {
    return { ok: false, status: 403, error: 'Forbidden' }
  }

  const row = edge as EdgeRow
  if (isFamilyRelationship(row.relationship_type)) {
    return {
      ok: false,
      status: 400,
      error: 'Use reparent for structural family connections',
    }
  }

  const otherId =
    endpoint === 'source' ? row.target_idea_id : row.source_idea_id
  if (newIdeaId === otherId) {
    return { ok: false, status: 400, error: 'Cannot connect an idea to itself' }
  }
  if (
    (endpoint === 'source' && newIdeaId === row.source_idea_id) ||
    (endpoint === 'target' && newIdeaId === row.target_idea_id)
  ) {
    return { ok: true, action: 'connection.rewire', edge: mapEdge(row) }
  }

  const { data: idea, error: ideaError } = await supabase
    .from('ideas')
    .select('id, user_id, deletion_scheduled_at')
    .eq('id', newIdeaId)
    .eq('user_id', userId)
    .maybeSingle()

  if (ideaError || !idea || idea.deletion_scheduled_at) {
    return { ok: false, status: 404, error: 'Target idea not found' }
  }

  const duplicate = await findActiveSemanticEdge(supabase, userId, otherId, newIdeaId)
  if (duplicate && duplicate.id !== edgeId) {
    return { ok: false, status: 409, error: 'Connection already exists' }
  }

  const nextSource = endpoint === 'source' ? newIdeaId : row.source_idea_id
  const nextTarget = endpoint === 'target' ? newIdeaId : row.target_idea_id
  const themes = await loadIdeaThemes(supabase, [nextSource, nextTarget])

  const { data: updated, error: updateError } = await supabase
    .from('knowledge_graph_edges')
    .update({
      source_idea_id: nextSource,
      target_idea_id: nextTarget,
      user_archived: false,
      archived_at: null,
      resolution_id: null,
      origin: row.origin === 'user' ? 'user' : 'user',
      user_pinned: true,
    })
    .eq('id', edgeId)
    .select(EDGE_SELECT)
    .single()

  if (updateError || !updated) {
    console.error('[connection-agency] rewire update:', updateError)
    return { ok: false, status: 500, error: 'Internal server error' }
  }

  await updateConnectionPriors(supabase, userId, (priors) =>
    withBoostedPair(
      withoutDismissedPair(
        withoutDismissedPair(priors, row.source_idea_id, row.target_idea_id),
        nextSource,
        nextTarget
      ),
      nextSource,
      nextTarget,
      1.5,
      themes
    )
  )

  await emitAgencyEvent(supabase, {
    userId,
    edgeId,
    sourceIdeaId: nextSource,
    targetIdeaId: nextTarget,
    action: 'connection.rewire',
    themes,
    meta: {
      endpoint,
      previous_source: row.source_idea_id,
      previous_target: row.target_idea_id,
    },
  })

  return {
    ok: true,
    action: 'connection.rewire',
    edge: mapEdge(updated as EdgeRow),
  }
}

/**
 * Attach childIdeaId under parentIdeaId (structural hierarchy).
 * Updates idea flags + parent-child / child-parent edges; removes prior parent family edges.
 */
export async function reparentChild(
  supabase: SupabaseClient,
  userId: string,
  childIdeaId: string,
  parentIdeaId: string
): Promise<ConnectionAgencyResult> {
  if (childIdeaId === parentIdeaId) {
    return { ok: false, status: 400, error: 'Cannot parent an idea to itself' }
  }

  const { data: ideas, error: ideasError } = await supabase
    .from('ideas')
    .select('id, user_id, is_parent, is_child, parent_idea_id, deletion_scheduled_at')
    .eq('user_id', userId)
    .in('id', [childIdeaId, parentIdeaId])

  if (ideasError || !ideas || ideas.length !== 2) {
    return { ok: false, status: 404, error: 'Ideas not found' }
  }

  const child = ideas.find((i) => i.id === childIdeaId)
  const parent = ideas.find((i) => i.id === parentIdeaId)
  if (!child || !parent || child.deletion_scheduled_at || parent.deletion_scheduled_at) {
    return { ok: false, status: 400, error: 'Invalid parent or child' }
  }

  if (child.parent_idea_id === parentIdeaId) {
    const existing = await supabase
      .from('knowledge_graph_edges')
      .select(EDGE_SELECT)
      .eq('user_id', userId)
      .eq('source_idea_id', parentIdeaId)
      .eq('target_idea_id', childIdeaId)
      .eq('relationship_type', 'parent-child')
      .maybeSingle()
    if (existing.data) {
      return {
        ok: true,
        action: 'connection.reparent',
        edge: mapEdge(existing.data as EdgeRow),
      }
    }
  }

  // Prevent cycles: parent cannot already be a descendant of child
  if (parent.parent_idea_id === childIdeaId) {
    return {
      ok: false,
      status: 400,
      error: 'Cannot create a parent/child cycle',
    }
  }

  const previousParentId =
    typeof child.parent_idea_id === 'string' ? child.parent_idea_id : null

  // Soft-archive old structural edges involving the child and previous parent
  if (previousParentId) {
    await supabase
      .from('knowledge_graph_edges')
      .update({
        archived_at: new Date().toISOString(),
        user_archived: true,
      })
      .eq('user_id', userId)
      .in('relationship_type', ['parent-child', 'child-parent'])
      .or(
        `and(source_idea_id.eq.${previousParentId},target_idea_id.eq.${childIdeaId}),and(source_idea_id.eq.${childIdeaId},target_idea_id.eq.${previousParentId})`
      )
  }

  await supabase
    .from('ideas')
    .update({ is_parent: true })
    .eq('id', parentIdeaId)
    .eq('user_id', userId)

  await supabase
    .from('ideas')
    .update({
      is_child: true,
      parent_idea_id: parentIdeaId,
      is_parent: false,
    })
    .eq('id', childIdeaId)
    .eq('user_id', userId)

  const familyPayload = [
    {
      source_idea_id: parentIdeaId,
      target_idea_id: childIdeaId,
      user_id: userId,
      relationship_type: 'parent-child',
      strength_score: 1,
      origin: 'family',
      archived_at: null,
      user_archived: false,
      user_pinned: false,
    },
    {
      source_idea_id: childIdeaId,
      target_idea_id: parentIdeaId,
      user_id: userId,
      relationship_type: 'child-parent',
      strength_score: 1,
      origin: 'family',
      archived_at: null,
      user_archived: false,
      user_pinned: false,
    },
  ]

  // Upsert family edges (revive if previously archived)
  for (const payload of familyPayload) {
    const { data: existingFamily } = await supabase
      .from('knowledge_graph_edges')
      .select('id')
      .eq('user_id', userId)
      .eq('source_idea_id', payload.source_idea_id)
      .eq('target_idea_id', payload.target_idea_id)
      .maybeSingle()

    if (existingFamily?.id) {
      await supabase
        .from('knowledge_graph_edges')
        .update({
          relationship_type: payload.relationship_type,
          strength_score: 1,
          origin: 'family',
          archived_at: null,
          resolution_id: null,
          user_archived: false,
        })
        .eq('id', existingFamily.id)
    } else {
      await supabase.from('knowledge_graph_edges').insert(payload)
    }
  }

  const { data: parentChildEdge } = await supabase
    .from('knowledge_graph_edges')
    .select(EDGE_SELECT)
    .eq('user_id', userId)
    .eq('source_idea_id', parentIdeaId)
    .eq('target_idea_id', childIdeaId)
    .eq('relationship_type', 'parent-child')
    .maybeSingle()

  const themes = await loadIdeaThemes(supabase, [childIdeaId, parentIdeaId])

  await emitAgencyEvent(supabase, {
    userId,
    edgeId: parentChildEdge?.id ?? null,
    sourceIdeaId: parentIdeaId,
    targetIdeaId: childIdeaId,
    action: 'connection.reparent',
    themes,
    meta: { previous_parent_id: previousParentId },
  })

  if (!parentChildEdge) {
    return { ok: false, status: 500, error: 'Failed to create family edge' }
  }

  return {
    ok: true,
    action: 'connection.reparent',
    edge: mapEdge(parentChildEdge as EdgeRow),
  }
}
