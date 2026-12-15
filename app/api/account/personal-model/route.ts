import { personalModelFilename, parsePersonalModelScopes } from '@/lib/privacy/personal-model'
import { exportPersonalModel } from '@/lib/privacy/personal-model-store'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return Response.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const url = new URL(request.url)
  const scopes = parsePersonalModelScopes(
    url.searchParams.get('scopes')?.split(',').map((scope) => scope.trim()).filter(Boolean)
  )
  if (!scopes) {
    return Response.json({ error: 'Choose what to export.' }, { status: 400 })
  }

  const result = await exportPersonalModel(supabase, user.id, scopes)
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 500 })
  }

  const filename = result.data.filename || personalModelFilename()
  return new Response(JSON.stringify(result.data.document, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
