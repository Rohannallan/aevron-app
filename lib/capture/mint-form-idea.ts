import { after } from 'next/server'
import { waitUntil } from '@vercel/functions'
import type { SupabaseClient } from '@supabase/supabase-js'
import { runFormCapturePipeline } from '@/lib/agents/capture-pipeline'
import { createServiceClient } from '@/lib/supabase/service'
import { invalidateUserAppCache } from '@/lib/data/invalidate-user-cache'
import { resolveOrCreateEntity } from '@/lib/entities'
import {
  extractAtMentionNames,
  stripAtMarkersFromContent,
} from '@/lib/entities/mention-text'
import type { ResolvedEntityMention } from '@/lib/entities/types'
import type { ThreadAssignmentSource } from '@/lib/threads/types'

export type MintFormIdeaInput = {
  supabase: SupabaseClient
  userId: string
  rawContent: string
  isMarkedAsProject?: boolean
  projectName?: string | null
  entityMentions?: ResolvedEntityMention[]
  source?: string
  importSessionId?: string
  preassignedThread?: {
    threadId: string
    assignmentSource: ThreadAssignmentSource
  }
  /** How to run the capture pipeline. Default `after` (server actions). */
  schedulePipeline?: 'after' | 'waitUntil' | 'await' | 'none'
  /** Semantic gate set at mint — EXPLORER | AUTO_OUTPUT | SILENT. */
  outputAgentGate?: 'EXPLORER' | 'AUTO_OUTPUT' | 'SILENT'
}

export type MintFormIdeaResult =
  | { ok: true; ideaId: string; rawContent: string; entityMentions: ResolvedEntityMention[] }
  | { ok: false; error: string }

export async function resolveCaptureEntityMentions(
  supabase: SupabaseClient,
  userId: string,
  rawFromForm: string,
  entityMentions: ResolvedEntityMention[] = []
): Promise<{ rawContent: string; entityMentions: ResolvedEntityMention[] } | { error: string }> {
  let mentions = [...entityMentions]
  const atNames = extractAtMentionNames(rawFromForm)
  for (const name of atNames) {
    if (mentions.some((m) => m.name.toLowerCase() === name.toLowerCase())) continue
    const entity = await resolveOrCreateEntity(supabase, userId, name, 'person')
    if (entity) {
      mentions = [
        ...mentions,
        {
          id: entity.id,
          name: entity.name,
          entity_type: entity.entity_type,
        },
      ]
    }
  }

  const rawContent = stripAtMarkersFromContent(rawFromForm).trim()
  if (!rawContent) return { error: 'Capture something first.' }
  return { rawContent, entityMentions: mentions }
}

export async function mintFormIdea(input: MintFormIdeaInput): Promise<MintFormIdeaResult> {
  const {
    supabase,
    userId,
    rawContent,
    isMarkedAsProject = false,
    projectName,
    entityMentions = [],
    source,
    importSessionId,
    preassignedThread,
    schedulePipeline = 'after',
    outputAgentGate,
  } = input

  const trimmed = rawContent.trim()
  if (!trimmed) return { ok: false, error: 'Capture something first.' }

  const insertRow: Record<string, unknown> = {
    user_id: userId,
    raw_content: trimmed,
    status: 'raw',
    persist_decision: 'mint',
  }
  if (outputAgentGate) {
    insertRow.output_agent_gate = { status: outputAgentGate }
  }
  if (source) insertRow.source = source
  if (importSessionId) insertRow.import_session_id = importSessionId
  if (isMarkedAsProject) {
    insertRow.is_parent = true
    insertRow.project_name = projectName?.trim() || trimmed.slice(0, 80)
  }

  const { data, error: insertError } = await supabase
    .from('ideas')
    .insert(insertRow)
    .select('id')
    .single()

  if (insertError || !data) {
    return { ok: false, error: insertError?.message ?? 'Failed to save idea' }
  }

  try {
    invalidateUserAppCache(userId)
  } catch (err) {
    console.error('[mint-form-idea] cache invalidate failed:', err)
  }

  const runPipeline = async () => {
    await runFormCapturePipeline({
      ideaId: data.id,
      userId,
      rawContent: trimmed,
      isMarkedAsProject,
      projectName: projectName?.trim() || undefined,
      serviceClient: createServiceClient(),
      entityMentions,
      preassignedThread,
    })
  }

  if (schedulePipeline === 'after') {
    after(async () => {
      await runPipeline()
    })
  } else if (schedulePipeline === 'waitUntil') {
    waitUntil(runPipeline())
  } else if (schedulePipeline === 'await') {
    await runPipeline()
  }

  return {
    ok: true,
    ideaId: data.id as string,
    rawContent: trimmed,
    entityMentions,
  }
}
