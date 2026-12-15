import { redirect } from 'next/navigation'
import { getUser } from '@/lib/auth/get-user'
import { getUserShell } from '@/lib/data/cached-user-shell'
import type { SessionState } from '@/app/agents/explorer-types'
import type { ExtractionOutput } from '@/app/agents/explorer-types'
import { buildExplorerWelcome } from '@/lib/exploration/explorer-welcome'
import RouteWalkthroughBoundary from '@/components/RouteWalkthroughBoundary'
import {
  pickWelcomeSession,
  resolveWelcomeMemoryDetail,
  type WelcomeSessionSource,
} from '@/lib/exploration/explorer-welcome-memory'
import { fetchExplorationHomeLists } from '@/lib/data/fetch-exploration-work-items'
import { fetchExplorationProjects } from '@/lib/data/fetch-exploration-projects'
import { resolveAmbientDigest } from '@/lib/exploration/ambient-intelligence'
import { createClient } from '@/lib/supabase/server'
import { isUsableDisplayName } from '@/lib/user/display-name'
import ExplorerHome from './_components/ExplorerHome'

function toWelcomeSession(
  row: Record<string, unknown>
): WelcomeSessionSource {
  return {
    id: row.id as string,
    entry_angle: row.entry_angle as string,
    entry_type: row.entry_type as string,
    started_at: row.started_at as string,
    ended_at: (row.ended_at as string | null) ?? null,
    turn_count: (row.turn_count as number) ?? 0,
    status: row.status as string | undefined,
    session_summary: (row.session_summary as string | null) ?? null,
    state: (row.state as SessionState | null) ?? null,
    extraction_output: (row.extraction_output as ExtractionOutput | null) ?? null,
  }
}

export default async function ExplorationHomePage() {
  const user = await getUser()
  if (!user) redirect('/login')

  const supabase = await createClient()

  const [
    { data: allSessions },
    { data: topIdeas },
    { data: pendingNotification },
    { data: userSession },
    shell,
  ] = await Promise.all([
    supabase
      .from('exploration_sessions')
      .select(
        'id, entry_angle, entry_type, turn_count, started_at, updated_at, ended_at, status, idea_id, session_summary, state, extraction_output'
      )
      .eq('user_id', user.id)
      .in('status', ['active', 'ending', 'completed', 'abandoned'])
      .is('deleted_at', null)
      .order('updated_at', { ascending: false })
      .limit(100),
    supabase
      .from('ideas')
      .select('id, raw_content, themes, status')
      .eq('user_id', user.id)
      .eq('status', 'connected')
      .order('created_at', { ascending: false })
      .limit(3),
    supabase
      .from('explorer_notifications')
      .select('id, trigger_type, trigger_context, message')
      .eq('user_id', user.id)
      .eq('dismissed', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('user_sessions')
      .select('last_visited_at')
      .eq('user_id', user.id)
      .maybeSingle(),
    getUserShell(user.id),
  ])

  const profile = shell.walkthroughFlags
  const displayName = shell.displayName

  const sessions = (allSessions ?? []).map((row) => toWelcomeSession(row))
  const welcomeSession = pickWelcomeSession(sessions)

  const sinceIso =
    welcomeSession?.ended_at ??
    welcomeSession?.started_at ??
    userSession?.last_visited_at ??
    null

  const [{ workSections, allSessions: recentSessions }, projects, ambientDigest, connectionCountRes, memoryDetail] =
    await Promise.all([
      fetchExplorationHomeLists(supabase, user.id, { preloadedSessionRows: allSessions ?? [] }),
      fetchExplorationProjects(supabase, user.id),
      resolveAmbientDigest(supabase, user.id),
      sinceIso
        ? supabase
            .from('ideas')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('status', 'connected')
            .gt('created_at', sinceIso)
        : Promise.resolve({ count: 0 }),
      welcomeSession
        ? resolveWelcomeMemoryDetail(supabase, welcomeSession)
        : Promise.resolve(null),
    ])

  const newConnectionCount = sinceIso ? (connectionCountRes.count ?? 0) : 0

  const welcome = buildExplorerWelcome({
    displayName: isUsableDisplayName(displayName) ? displayName : null,
    memoryDetail,
    newConnectionCount,
    notification: pendingNotification,
    sessions,
    welcomeSession,
  })

  return (
    <RouteWalkthroughBoundary
      routeId="exploration"
      profileRowId={profile?.profileRowId ?? null}
      shouldShow={
        profile?.onboardingCompleted === true &&
        profile?.hasSeenExplorationWalkthrough !== true
      }
    >
      <ExplorerHome
        userId={user.id}
        displayName={isUsableDisplayName(displayName) ? displayName : null}
        projects={projects}
        workSections={workSections}
        allSessions={recentSessions}
        topIdeas={topIdeas ?? []}
        pendingNotification={pendingNotification ?? null}
        welcome={welcome}
        ambientDigestSummary={ambientDigest.summary}
      />
    </RouteWalkthroughBoundary>
  )
}
