import { createClient } from '@/lib/supabase/server'

/**
 * Private session evaluations. A report is the owner's own quality assessment
 * of a session and may quote the transcript, so it is never logged, never
 * summarised into an error message, and never readable across accounts.
 */
export const dynamic = 'force-dynamic'

const MAX_REPORT_BYTES = 256_000

function sanitizeEvaluatorVersion(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim().replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 64)
  return normalized || null
}

async function resolveOwnedSession(id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, user: null, session: null }
  const { data: session } = await supabase.from('exploration_sessions').select('id')
    .eq('id', id).eq('user_id', user.id).is('deleted_at', null).maybeSingle()
  return { supabase, user, session }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase, user, session } = await resolveOwnedSession(id)
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  if (!session) return Response.json({ error: 'Session not found' }, { status: 404 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid request body' }, { status: 400 })
  }
  const payload = body as { evaluator_version?: unknown; report?: unknown } | null
  const evaluatorVersion = sanitizeEvaluatorVersion(payload?.evaluator_version)
  if (!evaluatorVersion) return Response.json({ error: 'Invalid evaluator version' }, { status: 400 })
  const report = payload?.report
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return Response.json({ error: 'Invalid report' }, { status: 400 })
  }
  if (JSON.stringify(report).length > MAX_REPORT_BYTES) {
    return Response.json({ error: 'Report too large' }, { status: 413 })
  }

  const { data, error } = await supabase.from('explorer_private_evaluations')
    .insert({ user_id: user.id, source_session_id: id, evaluator_version: evaluatorVersion, report })
    .select('id, evaluator_version, created_at').maybeSingle()
  if (error || !data) {
    // Deliberately no report or database detail in the log line.
    console.error('[exploration/evaluations] insert failed for session', id)
    return Response.json({ error: 'Could not save evaluation' }, { status: 503 })
  }
  return Response.json({ evaluation: data }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { supabase, user, session } = await resolveOwnedSession(id)
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  if (!session) return Response.json({ error: 'Session not found' }, { status: 404 })

  const { data, error } = await supabase.from('explorer_private_evaluations')
    .select('id, evaluator_version, report, created_at')
    .eq('source_session_id', id).eq('user_id', user.id)
    .order('created_at', { ascending: false }).limit(50)
  if (error) {
    console.error('[exploration/evaluations] load failed for session', id)
    return Response.json({ error: 'Evaluations unavailable' }, { status: 503 })
  }
  return Response.json({ evaluations: data }, { headers: { 'Cache-Control': 'private, no-store' } })
}
