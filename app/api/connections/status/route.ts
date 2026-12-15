import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  connectionFeedbackPhase,
  type ConnectionFeedbackPhase,
} from '@/lib/connections/agency'
import { loadConnectionPriors } from '@/lib/connections/priors'

/**
 * Connection learning status for UI (phase mirrors development feedback_phase).
 * GET /api/connections/status
 */
export async function GET() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const priors = await loadConnectionPriors(supabase, user.id)
    const phase: ConnectionFeedbackPhase = connectionFeedbackPhase(priors)

    return NextResponse.json({
      phase,
      aggressiveness: priors.aggressiveness,
      recalibrating_until: priors.recalibrating_until ?? null,
      dismissed_active: priors.dismissed_pairs.length,
      boosted_active: priors.boosted_pairs.length,
    })
  } catch (error) {
    console.error('[api/connections/status] GET failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
