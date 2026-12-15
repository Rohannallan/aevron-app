import type { SupabaseClient } from '@supabase/supabase-js'
import type { CaptureSemanticState } from '@/lib/capture/capture-semantic-classifier'

export type OutputAgentGateStatus = CaptureSemanticState

/** Legacy tap-era statuses — read-only compatibility for in-flight rows. */
const LEGACY_GATE_STATUSES = new Set(['hold', 'release', 'session', 'released'])

export type OutputAgentGate = {
  status: OutputAgentGateStatus | string
}

const GATE_STATUSES = new Set<string>(['EXPLORER', 'AUTO_OUTPUT', 'SILENT'])

export function parseOutputAgentGate(raw: unknown): OutputAgentGate | null {
  if (!raw || typeof raw !== 'object') return null
  const status = (raw as { status?: unknown }).status
  if (typeof status !== 'string') return null
  if (!GATE_STATUSES.has(status) && !LEGACY_GATE_STATUSES.has(status)) {
    return null
  }
  return { status }
}

export async function loadOutputAgentGate(
  supabase: SupabaseClient,
  ideaId: string
): Promise<OutputAgentGate | null> {
  const { data, error } = await supabase
    .from('ideas')
    .select('output_agent_gate')
    .eq('id', ideaId)
    .maybeSingle()
  if (error) throw error
  return parseOutputAgentGate(data?.output_agent_gate)
}

export async function writeOutputAgentGate(
  supabase: SupabaseClient,
  ideaId: string,
  gate: OutputAgentGate
): Promise<void> {
  const { error } = await supabase
    .from('ideas')
    .update({ output_agent_gate: gate })
    .eq('id', ideaId)
  if (error) throw error
}

function normalizedGateStatus(gate: OutputAgentGate | null): string | null {
  if (!gate?.status) return null
  return gate.status
}

/** Skip Tier-2 capture orchestrate — EXPLORER and SILENT mints, or missing gate. */
export function shouldSkipCaptureOrchestrate(gate: OutputAgentGate | null): boolean {
  const status = normalizedGateStatus(gate)
  if (!status) return true
  if (status === 'EXPLORER' || status === 'SILENT') return true
  // Legacy tap / session paths
  if (status === 'hold' || status === 'session' || status === 'released') return true
  return false
}

/** Schedule Tier-2 orchestrate — AUTO_OUTPUT mints (and legacy release). Null gate no longer schedules. */
export function shouldScheduleCaptureOrchestrate(gate: OutputAgentGate | null): boolean {
  const status = normalizedGateStatus(gate)
  if (!status) return false
  if (status === 'AUTO_OUTPUT' || status === 'release') return true
  return false
}
