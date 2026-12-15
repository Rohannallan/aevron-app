import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { runDriftDetector } from '@/app/agents/drift-detector'
import { authorizeCronRequest, getCronSecret, secretsMatch } from '@/lib/agents/cron-auth'

type SynthesiseRequestBody = {
  user_id?: string
}

type SynthesiseResult = {
  ok?: boolean
  user_id?: string
  results?: Array<{ ok: boolean; user_id: string }>
}

/** Accepts a bearer token as well as the x-cron-secret header checked by authorizeCronRequest. */
function authorizeThinkerModelCron(request: Request): NextResponse | null {
  const secret = getCronSecret()
  const authHeader = request.headers.get('authorization')?.trim() ?? ''
  const bearer =
    authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : ''

  if (secret && secretsMatch(bearer, secret)) return null
  return authorizeCronRequest(request)
}

export async function POST(request: Request) {
  const denied = authorizeThinkerModelCron(request)
  if (denied) return denied

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  const cronSecret = getCronSecret()

  if (!supabaseUrl || !anonKey || !cronSecret) {
    return NextResponse.json(
      { error: 'Server missing SUPABASE_URL, ANON_KEY, or CRON_SECRET' },
      { status: 500 }
    )
  }

  let body: SynthesiseRequestBody = {}
  try {
    const text = await request.text()
    if (text.trim()) {
      body = JSON.parse(text) as SynthesiseRequestBody
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (body.user_id !== undefined && typeof body.user_id !== 'string') {
    return NextResponse.json({ error: 'user_id must be a string when provided' }, { status: 400 })
  }

  const payload = body.user_id ? { user_id: body.user_id } : {}

  const t0 = performance.now()

  try {
    const edgeRes = await fetch(
      `${supabaseUrl}/functions/v1/thinker-model-synthesiser`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${anonKey}`,
          'x-cron-secret': cronSecret,
        },
        body: JSON.stringify(payload),
      }
    )

    let data: unknown
    try {
      data = await edgeRes.json()
    } catch {
      data = { parse_error: true, status: edgeRes.status }
    }

    const duration_ms = Math.round(performance.now() - t0)

    if (!edgeRes.ok) {
      return NextResponse.json(
        {
          error: 'thinker-model-synthesiser failed',
          status: edgeRes.status,
          duration_ms,
          ...(typeof data === 'object' && data
            ? (data as Record<string, unknown>)
            : { detail: data }),
        },
        { status: edgeRes.status >= 400 && edgeRes.status < 600 ? edgeRes.status : 502 }
      )
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )

    const resultData =
      typeof data === 'object' && data !== null ? (data as SynthesiseResult) : null

    if (body.user_id) {
      void runDriftDetector(body.user_id, supabase).catch(() => {})
    } else if (resultData?.results) {
      for (const result of resultData.results) {
        if (result.ok && result.user_id) {
          void runDriftDetector(result.user_id, supabase).catch(() => {})
        }
      }
    }

    return NextResponse.json(
      typeof data === 'object' && data !== null
        ? { ...(data as Record<string, unknown>), duration_ms }
        : { result: data, duration_ms }
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[thinker-model/synthesise] invoke failed:', message)
    return NextResponse.json(
      { error: message, duration_ms: Math.round(performance.now() - t0) },
      { status: 500 }
    )
  }
}
