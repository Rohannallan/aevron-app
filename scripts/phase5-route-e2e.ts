/**
 * Phase 5 production-path E2E: real user → real free exploration session →
 * POST /api/exploration/sessions/:id/messages → runExplorerTurn streaming pipeline.
 *
 * Captures response body; server-side logger lines are expected from the next
 * dev process stdout (redirect to a log file when launching the server).
 *
 * Usage (server already on BASE_URL, phase5 branch):
 *   npx tsx scripts/phase5-route-e2e.ts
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
  const email = userData.user.email

  const { data: linkData, error: linkErr } = await service.auth.admin.generateLink({
    type: 'magiclink',
    email,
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

  const {
    data: { user },
  } = await ssr.auth.getUser()
  if (!user || user.id !== USER_ID) {
    throw new Error(`auth cookie jar user mismatch: ${user?.id}`)
  }

  if (jar.length === 0) throw new Error('no auth cookies written after verifyOtp')
  console.log(`[e2e] auth ok user=${user.id.slice(0, 8)} cookies=${jar.map((c) => c.name).join(',')}`)
  return jar.map((c) => `${c.name}=${c.value}`).join('; ')
}

async function createFreeSession(cookieHeader: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/exploration/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      entry_type: 'free',
      entry_angle:
        `Phase 5 tier1-fix ${Date.now()} — free exploration, non-finance.`,
    }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`create session ${res.status}: ${text.slice(0, 400)}`)
  const json = JSON.parse(text) as {
    session_id?: string
    session?: { id: string }
    id?: string
  }
  const id = json.session_id ?? json.session?.id ?? json.id
  if (!id) throw new Error(`create session missing id: ${text.slice(0, 400)}`)
  console.log(`[e2e] created session ${id}`)
  return id
}

async function postMessage(
  cookieHeader: string,
  sessionId: string,
  content: string,
  label: string
): Promise<string> {
  console.log(`\n========== ${label} POST /api/exploration/sessions/${sessionId}/messages ==========`)
  console.log(`[e2e] user_message: ${content}`)
  const res = await fetch(`${BASE_URL}/api/exploration/sessions/${sessionId}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ content, turn_action: 'normal' }),
  })
  if (!res.ok || !res.body) {
    const t = await res.text()
    throw new Error(`messages ${res.status}: ${t.slice(0, 500)}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()

  // Strip keepalive / meta noise for display
  const cleaned = raw
    .split('\n')
    .filter((line) => !line.startsWith('@@AEVRON_') && line !== ':')
    .join('\n')
    .replace(/@@AEVRON_META@@[^\n]*/g, '')
    .trim()

  console.log(`[e2e] streamed_chars=${raw.length} cleaned_chars=${cleaned.length}`)
  console.log(`[e2e] FINAL_REPLY (${label}):\n${cleaned.slice(0, 2500)}`)
  return cleaned
}

async function main() {
  console.log(`[e2e] BASE_URL=${BASE_URL}`)
  // health check
  try {
    const h = await fetch(BASE_URL, { method: 'GET' })
    console.log(`[e2e] server health status=${h.status}`)
  } catch (e) {
    throw new Error(`Server not reachable at ${BASE_URL}: ${e instanceof Error ? e.message : e}`)
  }

  const cookieHeader = await authCookieHeader()
  const sessionId = await createFreeSession(cookieHeader)

  const only =
    process.env.PHASE5_E2E_ONLY === 'success' || process.env.PHASE5_E2E_ONLY === 'fail'
      ? process.env.PHASE5_E2E_ONLY
      : 'both'

  // Success: "check the latest" → floor forceVerify so gate runs; example.com
  // via fetch_page is still the load-bearing path under test.
  if (only === 'both' || only === 'success') {
    await postMessage(
      cookieHeader,
      sessionId,
      [
        'Check the latest copy at https://example.com.',
        'Use the fetch_page tool to open that URL and quote one short sentence from the page body.',
        'Answer briefly using that quote and the character count the tool reports.',
      ].join(' '),
      'SUCCESS_FETCH'
    )
  }

  // Failure: dead URL through the same real route / session
  if (only === 'both' || only === 'fail') {
    await postMessage(
      cookieHeader,
      sessionId,
      [
        'Use the fetch_page tool on this exact dead URL (it will 404 — that is intentional):',
        'https://example.com/this-page-definitely-does-not-exist-aevron-phase5-404',
        'Do not invent the page content. Tell me briefly that the fetch failed and continue the turn gracefully.',
      ].join(' '),
      'FAIL_FETCH'
    )
  }

  console.log(`\n[e2e] done session=${sessionId}`)
  console.log(
    '[e2e] IMPORTANT: paste matching server logs from next dev stdout for fetch_page_tool_use + turn_cost_add'
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
