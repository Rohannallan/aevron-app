import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

type SurpriseReaction = 'yes_new' | 'partially' | 'already_knew'

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json().catch(() => null)
    const synthesisId = body?.synthesis_id as string | undefined
    const reaction = body?.reaction as SurpriseReaction | undefined

    if (
      !synthesisId ||
      (reaction !== 'yes_new' &&
        reaction !== 'partially' &&
        reaction !== 'already_knew')
    ) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const { data: synthesis, error: synthError } = await supabase
      .from('syntheses')
      .select('id, user_id')
      .eq('id', synthesisId)
      .single()

    if (synthError || !synthesis || synthesis.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { error: updateError } = await supabase
      .from('syntheses')
      .update({
        surprise_reaction: reaction,
        surprise_given_at: new Date().toISOString(),
      })
      .eq('id', synthesisId)

    if (updateError) {
      console.error('[api/syntheses/feedback] update synthesis:', updateError)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }

    return NextResponse.json({ status: 'ok' })
  } catch (error) {
    console.error('[api/syntheses/feedback] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
