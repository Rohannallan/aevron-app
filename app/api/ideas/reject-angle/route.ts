import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { replaceRejectedAngle } from '@/app/agents/developer'

export const maxDuration = 60

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { development_id, idea_id, angle_index, angle_text, rejection_reason } = await req.json()

  await supabase.from('angle_rejections').insert({
    user_id: user.id,
    development_id,
    idea_id,
    angle_index,
    angle_text,
    rejection_reason: rejection_reason ?? null,
  })

  try {
    const result = await replaceRejectedAngle(user.id, {
      developmentId: development_id,
      ideaId: idea_id,
      angleIndex: angle_index,
      rejectedAngleText: angle_text,
      rejectionReason: rejection_reason ?? null,
    })

    if (!result) {
      return NextResponse.json({ error: 'Failed to replace angle' }, { status: 500 })
    }

    return NextResponse.json({
      ok: true,
      development_id: result.developmentId,
      version_number: result.versionNumber,
    })
  } catch (e) {
    console.error('[reject-angle] replace failed:', e)
    return NextResponse.json({ error: 'Failed to replace angle' }, { status: 500 })
  }
}
