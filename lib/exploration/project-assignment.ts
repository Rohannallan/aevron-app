import type { SupabaseClient } from '@supabase/supabase-js'
import {
  deriveProjectTitle,
  projectTextSimilarity,
  type ExplorationProject,
} from '@/lib/exploration/projects'

const MATCH_THRESHOLD = 0.22
const PROJECT_LOOKUP_LIMIT = 25

type AssignParams = {
  supabase: SupabaseClient
  userId: string
  sessionId: string
  entryAngle: string
  ideaId: string | null
  explicitProjectId?: string | null
}

function scoreProject(
  project: ExplorationProject,
  entryAngle: string,
  ideaId: string | null,
  projectIdeaIds: Set<string>
): number {
  let score = 0

  if (ideaId && projectIdeaIds.has(ideaId)) {
    score = Math.max(score, 0.85)
  }

  const againstThesis = project.thesis
    ? projectTextSimilarity(entryAngle, project.thesis)
    : 0
  const againstTitle = projectTextSimilarity(entryAngle, project.title)
  score = Math.max(score, againstThesis, againstTitle)

  if (project.summary?.trim()) {
    score = Math.max(score, projectTextSimilarity(entryAngle, project.summary) * 0.85)
  }

  return score
}

async function fetchProjectIdeaIds(
  supabase: SupabaseClient,
  userId: string,
  projectIds: string[]
): Promise<Map<string, Set<string>>> {
  if (!projectIds.length) return new Map()

  const { data } = await supabase
    .from('exploration_sessions')
    .select('project_id, idea_id')
    .eq('user_id', userId)
    .in('project_id', projectIds)
    .not('idea_id', 'is', null)

  const map = new Map<string, Set<string>>()
  for (const row of data ?? []) {
    const projectId = row.project_id as string
    const id = row.idea_id as string
    if (!map.has(projectId)) map.set(projectId, new Set())
    map.get(projectId)!.add(id)
  }
  return map
}

async function linkSessionToProject(
  supabase: SupabaseClient,
  sessionId: string,
  projectId: string
): Promise<void> {
  await supabase
    .from('exploration_sessions')
    .update({ project_id: projectId })
    .eq('id', sessionId)
}

async function createProjectForSession(
  supabase: SupabaseClient,
  userId: string,
  entryAngle: string
): Promise<string> {
  const title = deriveProjectTitle(entryAngle)
  const thesis = entryAngle.trim().slice(0, 500) || title

  const { data, error } = await supabase
    .from('exploration_projects')
    .insert({
      user_id: userId,
      title,
      thesis,
      summary: null,
      open_questions: [],
      status: 'active',
      last_activity_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (error || !data) {
    throw error ?? new Error('Failed to create exploration project')
  }

  return data.id as string
}

/** Assign a new session to an existing project or create one. */
export async function assignSessionToProject(params: AssignParams): Promise<string | null> {
  const { supabase, userId, sessionId, entryAngle, ideaId, explicitProjectId } = params

  try {
    if (explicitProjectId) {
      const { data: project } = await supabase
        .from('exploration_projects')
        .select('id')
        .eq('id', explicitProjectId)
        .eq('user_id', userId)
        .maybeSingle()

      if (!project) return null

      await linkSessionToProject(supabase, sessionId, explicitProjectId)
      await supabase
        .from('exploration_projects')
        .update({
          last_activity_at: new Date().toISOString(),
          status: 'active',
        })
        .eq('id', explicitProjectId)

      return explicitProjectId
    }

    const { data: projects } = await supabase
      .from('exploration_projects')
      .select('*')
      .eq('user_id', userId)
      .in('status', ['active', 'dormant'])
      .order('last_activity_at', { ascending: false })
      .limit(PROJECT_LOOKUP_LIMIT)

    const candidates = (projects ?? []) as ExplorationProject[]
    if (!candidates.length) {
      const projectId = await createProjectForSession(supabase, userId, entryAngle)
      await linkSessionToProject(supabase, sessionId, projectId)
      return projectId
    }

    const ideaIdsByProject = await fetchProjectIdeaIds(
      supabase,
      userId,
      candidates.map((p) => p.id)
    )

    let best: { id: string; score: number } | null = null
    for (const project of candidates) {
      const score = scoreProject(
        project,
        entryAngle,
        ideaId,
        ideaIdsByProject.get(project.id) ?? new Set()
      )
      if (!best || score > best.score) {
        best = { id: project.id, score }
      }
    }

    const projectId =
      best && best.score >= MATCH_THRESHOLD
        ? best.id
        : await createProjectForSession(supabase, userId, entryAngle)

    await linkSessionToProject(supabase, sessionId, projectId)
    await supabase
      .from('exploration_projects')
      .update({
        last_activity_at: new Date().toISOString(),
        status: 'active',
      })
      .eq('id', projectId)

    return projectId
  } catch (error) {
    console.error('[project-assignment] assignSessionToProject failed:', error)
    return null
  }
}

/** Backfill project assignment for sessions created before projects shipped. */
export async function ensureSessionHasProject(
  supabase: SupabaseClient,
  userId: string,
  sessionId: string,
  entryAngle: string,
  ideaId: string | null,
  currentProjectId: string | null | undefined
): Promise<string | null> {
  if (currentProjectId) return currentProjectId

  return assignSessionToProject({
    supabase,
    userId,
    sessionId,
    entryAngle,
    ideaId,
  })
}

export async function fetchProjectById(
  supabase: SupabaseClient,
  userId: string,
  projectId: string
): Promise<ExplorationProject | null> {
  const { data } = await supabase
    .from('exploration_projects')
    .select('*')
    .eq('id', projectId)
    .eq('user_id', userId)
    .maybeSingle()

  return (data as ExplorationProject | null) ?? null
}
