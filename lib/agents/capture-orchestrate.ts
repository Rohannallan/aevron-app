import type { SupabaseClient } from '@supabase/supabase-js'
import { orchestrate } from '@/app/agents/orchestrator'
import { runDeveloper } from '@/app/agents/developer'
import type { ConnectorCaptureMeta } from '@/lib/agents/contracts'
import { getCronSecret } from '@/lib/agents/cron-auth'
import { appUrl } from '@/lib/seo/app-url'

export type CaptureOrchestrateBody = {
  ideaId: string
  userId: string
  ideaContent: string
  captureMeta: ConnectorCaptureMeta
  /** Full Explorer transcript when Tier-2 follows a session. */
  sessionContext?: string
  sessionId?: string
}

/**
 * Analyst/executor Tier-3 search alone can take ~90s. Running it in the same
 * serverless invocation as decomposer+connector burns the 300s budget and
 * Vercel kills the task — edges land, agents look "not run".
 *
 * POST to /api/capture/orchestrate (fresh maxDuration). The route accepts quickly
 * and continues via waitUntil. Fall back to inline when secret/url missing.
 */
export async function scheduleCaptureOrchestrate(
  args: CaptureOrchestrateBody
): Promise<void> {
  const secret = getCronSecret()
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    appUrl()

  if (!secret || !base) {
    console.warn(
      `[capture-orchestrate] missing secret/url — inline idea=${args.ideaId}`
    )
    try {
      await runCaptureOrchestratePhase({
        ...args,
        serviceClient: null,
      })
    } catch (err) {
      console.error('[capture-orchestrate] inline failed:', args.ideaId, err)
    }
    return
  }

  const url = `${base}/api/capture/orchestrate`
  console.log(`[capture-orchestrate] schedule idea=${args.ideaId} url=${url}`)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-cron-secret': secret,
      },
      body: JSON.stringify({
        ideaId: args.ideaId,
        userId: args.userId,
        ideaContent: args.ideaContent,
        captureMeta: args.captureMeta,
        sessionContext: args.sessionContext,
        sessionId: args.sessionId,
      }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      console.error(
        `[capture-orchestrate] schedule HTTP ${res.status} idea=${args.ideaId}: ${text.slice(0, 200)}`
      )
    }
  } catch (err) {
    console.error('[capture-orchestrate] schedule fetch failed:', args.ideaId, err)
  }
}

export async function runCaptureOrchestratePhase(args: {
  ideaId: string
  userId: string
  ideaContent: string
  captureMeta: ConnectorCaptureMeta
  sessionContext?: string
  sessionId?: string
  serviceClient: SupabaseClient | null
}): Promise<void> {
  const { ideaId, userId, ideaContent, captureMeta, sessionContext, sessionId } = args
  const { createServiceClient } = await import('@/lib/supabase/service')
  const serviceClient = args.serviceClient ?? createServiceClient()

  const { loadOutputAgentGate, shouldScheduleCaptureOrchestrate, shouldSkipCaptureOrchestrate } =
    await import('@/lib/capture/output-agent-gate')
  const gate = await loadOutputAgentGate(serviceClient, ideaId)
  if (shouldSkipCaptureOrchestrate(gate) || !shouldScheduleCaptureOrchestrate(gate)) {
    console.log(
      `[capture-orchestrate] aborted — gate=${gate?.status ?? 'none'} idea=${ideaId}`
    )
    return
  }

  // Short window for intent override chip before routing
  await new Promise((resolve) => setTimeout(resolve, 2000))

  const { data: ideaWithIntent } = await serviceClient
    .from('ideas')
    .select('intent_override')
    .eq('id', ideaId)
    .single()

  const intentOverride = ideaWithIntent?.intent_override ?? null

  console.log(
    `[capture-orchestrate] start idea=${ideaId} user=${userId} analysis=${captureMeta.requiresAnalysis} session=${sessionId ?? 'none'} session_ctx=${sessionContext ? 'yes' : 'no'}`
  )

  await orchestrate({
    ideaId,
    userId,
    ideaIntent: captureMeta.ideaIntent,
    posture: captureMeta.posture,
    ideaCount: captureMeta.ideaCount,
    strengthScore: captureMeta.strengthScore,
    activeEdgeCount: captureMeta.activeEdgeCount,
    themes: captureMeta.themes,
    contradictionFlag: captureMeta.contradictionFlag,
    ideaContent,
    captureType: captureMeta.captureType,
    requiresExternal: captureMeta.requiresExternal,
    requiresValidation: captureMeta.requiresValidation,
    requiresExecution: captureMeta.requiresExecution,
    requiresRecommendation: captureMeta.requiresRecommendation,
    requiresAnalysis: captureMeta.requiresAnalysis,
    requiresExplanation: captureMeta.requiresExplanation,
    isSignal: captureMeta.isSignal,
    intentOverride,
    activePersona: captureMeta.activePersona,
    sessionContext,
    sessionId,
  })

  await ensureDeveloperAfterOrchestrate(
    userId,
    ideaId,
    serviceClient,
    captureMeta,
    sessionContext
  )

  console.log(`[capture-orchestrate] done idea=${ideaId}`)
}

/** Specialized capture agents — if one already completed, Developer backfill is wasted cost. */
const SPECIALIZED_AGENT_STATUS_COLUMNS = [
  'executor_status',
  'validator_status',
  'advisor_status',
  'analyst_status',
  'explainer_status',
  'signal_status',
] as const

async function ensureDeveloperAfterOrchestrate(
  userId: string,
  ideaId: string,
  serviceClient: SupabaseClient,
  captureMeta: ConnectorCaptureMeta,
  sessionContext?: string
): Promise<void> {
  const { data: existingDev } = await serviceClient
    .from('developments')
    .select('id')
    .eq('idea_id', ideaId)
    .eq('is_latest', true)
    .maybeSingle()

  if (existingDev) return

  const { data: ideaRow } = await serviceClient
    .from('ideas')
    .select(
      'status, executor_status, validator_status, advisor_status, analyst_status, explainer_status, signal_status'
    )
    .eq('id', ideaId)
    .maybeSingle()

  if (ideaRow?.status !== 'connected' && ideaRow?.status !== 'developed') return

  const completedSpecialized = SPECIALIZED_AGENT_STATUS_COLUMNS.find(
    (col) => ideaRow[col] === 'completed'
  )
  if (completedSpecialized) {
    console.log(
      `[capture-orchestrate] skip developer ensure idea=%s — ${completedSpecialized}=completed`,
      ideaId
    )
    return
  }

  try {
    const { developed } = await runDeveloper(
      userId,
      ideaId,
      undefined,
      captureMeta.ideaCount,
      captureMeta.activePersona,
      undefined,
      sessionContext?.trim() ? { extraContext: sessionContext.trim() } : undefined
    )
    if (developed === 0) {
      console.warn(
        '[capture-orchestrate] developer produced no output for idea=%s',
        ideaId
      )
    }
  } catch (err) {
    console.error('[capture-orchestrate] ensure developer failed:', ideaId, err)
  }
}
