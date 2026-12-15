import type { SupabaseClient } from '@supabase/supabase-js'
import {
  countProjectSessions,
  type ExplorationProject,
} from '@/lib/exploration/project-maintenance'
import type { ExplorationProjectCard } from '@/lib/exploration/projects'

export async function fetchExplorationProjects(
  supabase: SupabaseClient,
  userId: string,
  limit = 12
): Promise<ExplorationProjectCard[]> {
  const { data: rows } = await supabase
    .from('exploration_projects')
    .select('*')
    .eq('user_id', userId)
    .in('status', ['active', 'dormant'])
    .order('last_activity_at', { ascending: false })
    .limit(limit)

  const projects = (rows ?? []) as ExplorationProject[]
  if (!projects.length) return []

  const counts = await countProjectSessions(
    supabase,
    userId,
    projects.map((p) => p.id)
  )

  return projects.map((project) => {
    const meta = counts.get(project.id) ?? { count: 0, activeSessionId: null }
    return {
      ...project,
      sessionCount: meta.count,
      activeSessionId: meta.activeSessionId,
    }
  })
}
