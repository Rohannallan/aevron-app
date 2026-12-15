import { NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import {
  FIRST_SESSION_NUDGE_FROM,
  FIRST_SESSION_NUDGE_REPLY_TO,
  buildFirstSessionNudgeEmail,
  classifyFirstSessionNudge,
  hasNonEmptyThoughts,
  isInNudgeWindow,
  parseMaybeDate,
  type FirstSessionNudgeKind,
} from '@/lib/onboarding/first-session-nudge'
import { getResend } from '@/lib/resend/client'
import { appUrl } from '@/lib/seo/app-url'
import { createServiceClient } from '@/lib/supabase/service'

export const maxDuration = 300

const LIST_PAGE_SIZE = 1000
const LIST_PAGE_CAP = 50

type ProfileRow = {
  user_id: string
  display_name: string | null
  first_session_nudge_sent_at: string | null
}

type SessionRow = { user_id: string; last_visited_at: string | null }
type PendingRow = { user_id: string; thoughts: unknown }
type IdeaRow = { user_id: string; created_at: string }

async function listUsersInNudgeWindow(
  supabase: ReturnType<typeof createServiceClient>,
  now: Date
): Promise<User[]> {
  const matched: User[] = []

  for (let page = 1; page <= LIST_PAGE_CAP; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: LIST_PAGE_SIZE,
    })
    if (error) throw error

    const users = data?.users ?? []
    for (const user of users) {
      const createdAt = parseMaybeDate(user.created_at)
      if (createdAt && isInNudgeWindow(createdAt, now)) matched.push(user)
    }

    if (users.length < LIST_PAGE_SIZE) break
  }

  return matched
}

async function claimNudgeSend(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  sentAtIso: string
): Promise<boolean> {
  const { data: existing, error: readError } = await supabase
    .from('user_profiles')
    .select('user_id, first_session_nudge_sent_at')
    .eq('user_id', userId)
    .maybeSingle()

  if (readError) throw readError
  if (existing?.first_session_nudge_sent_at) return false

  if (!existing) {
    const { error: insertError } = await supabase.from('user_profiles').insert({
      user_id: userId,
      first_session_nudge_sent_at: sentAtIso,
    })
    if (!insertError) return true
  }

  const { data: updated, error: updateError } = await supabase
    .from('user_profiles')
    .update({ first_session_nudge_sent_at: sentAtIso })
    .eq('user_id', userId)
    .is('first_session_nudge_sent_at', null)
    .select('user_id')

  if (updateError) throw updateError
  return Boolean(updated?.length)
}

async function releaseNudgeSend(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  sentAtIso: string
): Promise<void> {
  const { error } = await supabase
    .from('user_profiles')
    .update({ first_session_nudge_sent_at: null })
    .eq('user_id', userId)
    .eq('first_session_nudge_sent_at', sentAtIso)

  if (error) {
    console.error(`[first-session-nudge] failed to release stamp for ${userId}:`, error)
  }
}

export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied

  const dry = new URL(request.url).searchParams.get('dry') === '1'
  const now = new Date()
  const supabase = createServiceClient()
  const dashboardUrl = appUrl('/dashboard')

  let windowUsers: User[]
  try {
    windowUsers = await listUsersInNudgeWindow(supabase, now)
  } catch (err) {
    console.error('[first-session-nudge] listUsers failed:', err)
    return NextResponse.json({ error: 'Failed to list users' }, { status: 500 })
  }

  if (windowUsers.length === 0) {
    return NextResponse.json({ scanned: 0, eligible: 0, sent: 0, dry })
  }

  const userIds = windowUsers.map(u => u.id)

  const [profilesRes, sessionsRes, pendingRes, ideasRes] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('user_id, display_name, first_session_nudge_sent_at')
      .in('user_id', userIds),
    supabase.from('user_sessions').select('user_id, last_visited_at').in('user_id', userIds),
    supabase.from('pending_onboarding_thoughts').select('user_id, thoughts').in('user_id', userIds),
    excludePendingDeleteIdeas(
      supabase.from('ideas').select('user_id, created_at').in('user_id', userIds)
    ),
  ])

  if (profilesRes.error || sessionsRes.error || pendingRes.error || ideasRes.error) {
    console.error('[first-session-nudge] lookup failed', {
      profiles: profilesRes.error,
      sessions: sessionsRes.error,
      pending: pendingRes.error,
      ideas: ideasRes.error,
    })
    return NextResponse.json({ error: 'Failed to load nudge state' }, { status: 500 })
  }

  const profiles = new Map(
    ((profilesRes.data ?? []) as ProfileRow[]).map(row => [row.user_id, row])
  )
  const sessions = new Map(
    ((sessionsRes.data ?? []) as SessionRow[]).map(row => [row.user_id, row])
  )
  const pending = new Map(
    ((pendingRes.data ?? []) as PendingRow[]).map(row => [row.user_id, row])
  )
  const ideasByUser = new Map<string, Date[]>()
  for (const row of (ideasRes.data ?? []) as IdeaRow[]) {
    const created = parseMaybeDate(row.created_at)
    if (!created) continue
    const list = ideasByUser.get(row.user_id) ?? []
    list.push(created)
    ideasByUser.set(row.user_id, list)
  }

  const eligible: { user: User; kind: FirstSessionNudgeKind; displayName: string | null }[] = []

  for (const user of windowUsers) {
    const createdAt = parseMaybeDate(user.created_at)
    if (!createdAt) continue

    const profile = profiles.get(user.id)
    const kind = classifyFirstSessionNudge({
      createdAt,
      now,
      emailConfirmedAt: parseMaybeDate(user.email_confirmed_at),
      nudgeSentAt: parseMaybeDate(profile?.first_session_nudge_sent_at),
      hasPendingThoughts: hasNonEmptyThoughts(pending.get(user.id)?.thoughts),
      lastVisitedAt: parseMaybeDate(sessions.get(user.id)?.last_visited_at),
      liveIdeaCreatedAts: ideasByUser.get(user.id) ?? [],
    })
    if (!kind) continue
    eligible.push({
      user,
      kind,
      displayName: profile?.display_name ?? null,
    })
  }

  if (dry) {
    return NextResponse.json({
      scanned: windowUsers.length,
      eligible: eligible.length,
      sent: 0,
      dry: true,
      kinds: eligible.map(row => row.kind),
    })
  }

  const resend = getResend()
  let sent = 0

  for (const row of eligible) {
    const email = row.user.email
    if (!email) continue

    const sentAtIso = new Date().toISOString()
    let claimed = false
    try {
      claimed = await claimNudgeSend(supabase, row.user.id, sentAtIso)
    } catch (err) {
      console.error(`[first-session-nudge] claim failed for ${row.user.id}:`, err)
      continue
    }
    if (!claimed) continue

    const { subject, text } = buildFirstSessionNudgeEmail({
      kind: row.kind,
      displayName: row.displayName,
      dashboardUrl,
    })

    try {
      const { error } = await resend.emails.send({
        from: FIRST_SESSION_NUDGE_FROM,
        to: email,
        replyTo: FIRST_SESSION_NUDGE_REPLY_TO,
        subject,
        text,
      })
      if (error) throw error
      sent++
      console.log(`[first-session-nudge] sent ${row.kind} to ${row.user.id}`)
    } catch (err) {
      console.error(`[first-session-nudge] send failed for ${row.user.id}:`, err)
      await releaseNudgeSend(supabase, row.user.id, sentAtIso)
    }
  }

  return NextResponse.json({
    scanned: windowUsers.length,
    eligible: eligible.length,
    sent,
    dry: false,
  })
}
