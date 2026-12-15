import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { transcribeAudio } from '@/lib/speech/transcribe'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const formData = await request.formData()
  const audio = formData.get('audio') as File | null
  if (!audio) return NextResponse.json({ error: 'No audio file' }, { status: 400 })

  try {
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('preferred_language')
      .eq('user_id', user.id)
      .maybeSingle()

    // Live mic stays pinned to the thinker's preferred language.
    const result = await transcribeAudio({
      file: audio,
      languageMode: 'profile',
      preferredLanguage: profile?.preferred_language,
    })

    if (!result.ok) {
      const status = result.code === 'provider_error' ? 500 : 400
      return NextResponse.json({ error: result.error }, { status })
    }

    return NextResponse.json({ text: result.text })
  } catch (e) {
    console.error('[voice] transcription error:', e)
    return NextResponse.json({ error: 'Transcription failed' }, { status: 500 })
  }
}
