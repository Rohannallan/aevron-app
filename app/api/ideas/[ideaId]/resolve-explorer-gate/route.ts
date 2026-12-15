import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { resolveExplorerGateForIdea } from '@/lib/capture/resolve-explorer-gate'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ ideaId: string }> }
) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { ideaId } = await params

  try {
    const serviceClient = createServiceClient()
    const result = await resolveExplorerGateForIdea({
      supabase: serviceClient,
      userId: user.id,
      ideaId,
      applyDowngrade: true,
    })

    return NextResponse.json(result)
  } catch (error) {
    console.error('[api/ideas/resolve-explorer-gate] failed:', ideaId, error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
