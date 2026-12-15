import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const VALID_INTENTS = new Set(['develop', 'validate', 'execute', 'advise', 'analyse', 'explain'])

export async function POST(
  request: Request,
  { params }: { params: Promise<{ ideaId: string }> }
) {
  const { ideaId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { intent } = await request.json()
  if (!intent || !VALID_INTENTS.has(intent)) {
    return NextResponse.json({ error: 'Invalid intent' }, { status: 400 })
  }

  const { error } = await supabase
    .from('ideas')
    .update({ intent_override: intent })
    .eq('id', ideaId)
    .eq('user_id', user.id)

  if (error) {
    console.error('[intent] update failed:', error)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }

  console.log('[intent] set idea=%s intent=%s', ideaId, intent)
  return NextResponse.json({ ok: true })
}
