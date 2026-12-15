import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { fetchDisplayName } from '@/lib/user/display-name'

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { ideaContent, ideaId, trigger } = body as {
    ideaContent: string
    ideaId: string
    trigger: 'unresolved_idea' | 'exploration_ended'
  }

  const firstName = await fetchDisplayName(supabase, user.id)

  const subjects: Record<string, string> = {
    unresolved_idea: `${firstName}, you left something unfinished`,
    exploration_ended: `${firstName}, your thinking is waiting`,
  }

  const bodies: Record<string, string> = {
    unresolved_idea: `${firstName},\n\nYou captured an idea that Aevron has been working on:\n\n"${ideaContent.slice(0, 100)}..."\n\nThere's something worth seeing. Come back and take a look.\n\naevron.co`,
    exploration_ended: `${firstName},\n\nYour last Explorer session left something unresolved. The thinking is still there — it doesn't expire.\n\nWhen you're ready to continue:\n\naevron.co`,
  }

  const { Resend } = await import('resend')
  const resend = new Resend(process.env.RESEND_API_KEY)

  await resend.emails.send({
    from: 'Aevron <noreply@aevron.co>',
    to: user.email!,
    subject: subjects[trigger],
    text: bodies[trigger],
  })

  return NextResponse.json({ sent: true })
}
