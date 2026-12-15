import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { runDeveloper } from '@/app/agents/developer'

type Feedback = 'positive' | 'negative'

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
    const developmentId = body?.development_id as string | undefined
    const feedback = body?.feedback as Feedback | undefined
    const reason =
      typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : undefined

    if (!developmentId || (feedback !== 'positive' && feedback !== 'negative')) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const { data: development, error: devError } = await supabase
      .from('developments')
      .select('id, idea_id, feedback, user_id')
      .eq('id', developmentId)
      .single()

    if (devError || !development || development.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { data: profile, error: profileError } = await supabase
      .from('user_profiles')
      .select(
        'feedback_active, feedback_phase, development_feedback_yes_count'
      )
      .eq('user_id', user.id)
      .maybeSingle()

    if (profileError) {
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }

    const feedbackActive = profile?.feedback_active ?? true
    const feedbackPhase = profile?.feedback_phase ?? 'learning'
    let yesCount = profile?.development_feedback_yes_count ?? 0

    if (!feedbackActive) {
      return NextResponse.json({
        status: 'feedback_paused',
        feedback_active: false,
        feedback_phase: feedbackPhase,
      })
    }

    const now = new Date().toISOString()

    const { error: updateDevError } = await supabase
      .from('developments')
      .update({
        feedback,
        feedback_reason: feedback === 'negative' ? reason ?? null : null,
        feedback_given_at: now,
      })
      .eq('id', developmentId)

    if (updateDevError) {
      console.error('[api/developments/feedback] update development:', updateDevError)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }

    let nextPhase = feedbackPhase
    let nextActive = true
    let phaseUpdatedAt: string | null = null

    if (feedback === 'positive') {
      yesCount += 1
      const reachedConfident = yesCount >= 15

      const { error: profileUpdateError } = await supabase
        .from('user_profiles')
        .update({
          development_feedback_yes_count: yesCount,
          ...(reachedConfident
            ? {
                feedback_active: false,
                feedback_phase: 'confident',
                feedback_phase_updated_at: now,
              }
            : {}),
        })
        .eq('user_id', user.id)

      if (profileUpdateError) {
        console.error('[api/developments/feedback] update profile (positive):', profileUpdateError)
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
      }

      if (reachedConfident) {
        nextPhase = 'confident'
        nextActive = false
        phaseUpdatedAt = now
      }
    } else {
      const { data: priorFeedbackRows } = await supabase
        .from('developments')
        .select('id, feedback, feedback_given_at')
        .eq('user_id', user.id)
        .not('feedback', 'is', null)
        .neq('id', developmentId)
        .order('feedback_given_at', { ascending: false })
        .limit(1)

      const prior = priorFeedbackRows?.[0]
      let triggerRecalibrating = false

      if (prior?.feedback === 'negative' && prior.feedback_given_at) {
        const gapMs = Date.now() - new Date(prior.feedback_given_at).getTime()
        const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000
        if (gapMs >= fourteenDaysMs) {
          triggerRecalibrating = true
        }
      }

      if (triggerRecalibrating) {
        const { error: recalError } = await supabase
          .from('user_profiles')
          .update({
            feedback_phase: 'recalibrating',
            feedback_phase_updated_at: now,
            development_feedback_yes_count: 0,
            feedback_active: true,
          })
          .eq('user_id', user.id)

        if (recalError) {
          console.error('[api/developments/feedback] recalibrating:', recalError)
          return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
        }

        nextPhase = 'recalibrating'
        nextActive = true
        phaseUpdatedAt = now
        yesCount = 0
      }

      void runDeveloper(user.id, development.idea_id, reason).catch((err) => {
        console.error('[api/developments/feedback] runDeveloper:', err)
      })
    }

    return NextResponse.json({
      status: 'ok',
      feedback_active: nextActive,
      feedback_phase: nextPhase,
      development_feedback_yes_count: yesCount,
      feedback_phase_updated_at: phaseUpdatedAt,
    })
  } catch (error) {
    console.error('[api/developments/feedback] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
