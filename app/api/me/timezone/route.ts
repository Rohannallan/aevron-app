import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import {
  resolveTimeZone,
  TIMEZONE_COOKIE,
} from '@/lib/world-clock'

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const requested =
    typeof body === 'object' && body != null && 'timezone' in body
      ? (body as { timezone: unknown }).timezone
      : null
  const timezone = resolveTimeZone(requested)
  if (typeof requested === 'string' && timezone === 'UTC' && requested.trim() !== 'UTC') {
    return NextResponse.json({ error: 'Invalid timezone' }, { status: 400 })
  }

  const { error } = await supabase.from('user_profiles').upsert(
    {
      user_id: user.id,
      timezone,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  )

  if (error) {
    console.error('[api/me/timezone]', error.message)
    return NextResponse.json({ error: 'Could not save timezone' }, { status: 500 })
  }

  const cookieStore = await cookies()
  cookieStore.set(TIMEZONE_COOKIE, timezone, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })

  return NextResponse.json({ timezone })
}
