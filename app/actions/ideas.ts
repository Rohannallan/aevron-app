'use server'

import { createClient } from '@/lib/supabase/server'
import { mintFormIdea, resolveCaptureEntityMentions } from '@/lib/capture/mint-form-idea'
import { resolveGateForRouteIntent } from '@/lib/capture/resolve-confirm-gate'
import type { ResolvedEntityMention } from '@/lib/entities/types'

function parseEntityMentions(formData: FormData): ResolvedEntityMention[] {
  const raw = formData.get('entity_mentions')
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (m): m is ResolvedEntityMention =>
          !!m &&
          typeof m === 'object' &&
          typeof (m as ResolvedEntityMention).id === 'string' &&
          typeof (m as ResolvedEntityMention).name === 'string'
      )
      .map((m) => ({
        id: m.id,
        name: m.name,
        entity_type: m.entity_type,
      }))
  } catch {
    return []
  }
}

/** Form / onboarding mint — same capture-flow gate as typed CaptureBar. */
export async function captureIdea(_: unknown, formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return { error: 'Session expired, please refresh' }

  const rawFromForm = (formData.get('raw_content') as string)?.trim()
  const isMarkedAsProject = formData.get('is_marked_as_project') === 'true'
  const projectName = (formData.get('project_name') as string | null)?.trim() || null
  if (!rawFromForm) return { error: 'Capture something first.' }

  const resolved = await resolveCaptureEntityMentions(
    supabase,
    user.id,
    rawFromForm,
    parseEntityMentions(formData)
  )
  if ('error' in resolved) return { error: resolved.error }

  const gate = await resolveGateForRouteIntent({
    text: resolved.rawContent,
    routeIntent: 'capture',
  })

  const minted = await mintFormIdea({
    supabase,
    userId: user.id,
    rawContent: resolved.rawContent,
    isMarkedAsProject,
    projectName,
    entityMentions: resolved.entityMentions,
    schedulePipeline: 'after',
    outputAgentGate: gate,
  })

  if (!minted.ok) return { error: minted.error }
  return { success: true, ideaId: minted.ideaId }
}
