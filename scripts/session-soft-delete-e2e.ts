/**
 * Explorer session soft-delete verification.
 * Requires migration 085 (deleted_at) applied.
 *
 *   PHASE5_E2E_BASE_URL=http://127.0.0.1:3015 npx tsx scripts/session-soft-delete-e2e.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'

config({ path: '.env.local' })

const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://127.0.0.1:3015'
const USER_ID = (process.env.E2E_USER_ID ?? '')

type Cookie = { name: string; value: string; options?: Record<string, unknown> }

async function authCookieHeader(): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: userData, error: userErr } = await service.auth.admin.getUserById(USER_ID)
  if (userErr || !userData.user?.email) throw new Error(`getUserById: ${userErr?.message}`)
  const { data: linkData, error: linkErr } = await service.auth.admin.generateLink({
    type: 'magiclink',
    email: userData.user.email,
  })
  if (linkErr || !linkData.properties?.hashed_token) {
    throw new Error(`generateLink: ${linkErr?.message}`)
  }
  const jar: Cookie[] = []
  const ssr = createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => jar.map(({ name, value }) => ({ name, value })),
      setAll: (cookiesToSet) => {
        for (const c of cookiesToSet) {
          const i = jar.findIndex((x) => x.name === c.name)
          if (!c.value) {
            if (i >= 0) jar.splice(i, 1)
          } else if (i >= 0) {
            jar[i] = { name: c.name, value: c.value, options: c.options }
          } else {
            jar.push({ name: c.name, value: c.value, options: c.options })
          }
        }
      },
    },
  })
  const { error: otpErr } = await ssr.auth.verifyOtp({
    token_hash: linkData.properties.hashed_token,
    type: 'email',
  })
  if (otpErr) throw new Error(`verifyOtp: ${otpErr.message}`)
  return jar.map((c) => `${c.name}=${c.value}`).join('; ')
}

function service() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
}

async function main() {
  const sb = service()
  const probe = await sb.from('exploration_sessions').select('id, deleted_at').limit(1)
  if (probe.error) {
    console.error('BLOCKED: deleted_at missing. Apply supabase/migrations/085_exploration_sessions_deleted_at.sql')
    console.error(probe.error.message)
    process.exit(2)
  }

  const cookie = await authCookieHeader()

  // Prefer a session that already created explorer memberships (silence accept).
  const { data: explorerMemberships } = await sb
    .from('thread_memberships')
    .select('id, thread_id, idea_id, assignment_source, created_at')
    .eq('user_id', USER_ID)
    .eq('assignment_source', 'explorer')
    .order('created_at', { ascending: false })
    .limit(5)

  console.log('explorer_memberships_sample', explorerMemberships?.length ?? 0)

  // Create 3 free sessions for batch delete
  const createdIds: string[] = []
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`${BASE_URL}/api/exploration/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        entry_type: 'free',
        entry_angle: `soft-delete-batch ${Date.now()}-${i}`,
      }),
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`create ${res.status}: ${text.slice(0, 300)}`)
    const json = JSON.parse(text) as { session_id?: string; session?: { id: string }; id?: string }
    const id = json.session_id ?? json.session?.id ?? json.id
    if (!id) throw new Error(`no id: ${text.slice(0, 200)}`)
    createdIds.push(id)
  }
  console.log('created', createdIds)

  // Before batch
  const before = await sb
    .from('exploration_sessions')
    .select('id, deleted_at')
    .in('id', createdIds)
  console.log('before', before.data)

  const membershipBefore = explorerMemberships ?? []

  const del = await fetch(`${BASE_URL}/api/exploration/sessions/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ session_ids: createdIds }),
  })
  const delJson = await del.json()
  console.log('delete', del.status, delJson)

  const after = await sb
    .from('exploration_sessions')
    .select('id, deleted_at')
    .in('id', createdIds)
  console.log('after_delete', after.data)

  const { count: msgCount } = await sb
    .from('session_messages')
    .select('id', { count: 'exact', head: true })
    .in('session_id', createdIds)
  console.log('messages_still_present_count', msgCount)

  if (membershipBefore.length) {
    const ids = membershipBefore.map((m) => m.id)
    const { data: membershipAfter } = await sb
      .from('thread_memberships')
      .select('id, thread_id, idea_id, assignment_source, created_at')
      .in('id', ids)
    console.log(
      'memberships_unchanged',
      JSON.stringify(membershipBefore) === JSON.stringify(membershipAfter)
    )
    console.log('memberships_after', membershipAfter)
  }

  // Restore one
  const restoreId = createdIds[0]
  const rest = await fetch(`${BASE_URL}/api/exploration/sessions/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ session_ids: [restoreId] }),
  })
  console.log('restore', rest.status, await rest.json())
  const restored = await sb
    .from('exploration_sessions')
    .select('id, deleted_at')
    .eq('id', restoreId)
    .maybeSingle()
  console.log('restored_row', restored.data)

  console.log('DONE')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
