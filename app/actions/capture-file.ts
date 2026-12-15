'use server'

import { waitUntil } from '@vercel/functions'
import { revalidatePath } from 'next/cache'
import { invalidateUserAppCache } from '@/lib/data/invalidate-user-cache'
import {
  analyzeCaptureStructure,
  type DecomposerPreviewResult,
  type PotentialBucket,
} from '@/app/agents/decomposer'
import { runImmediateCapturePipeline } from '@/lib/agents/capture-pipeline'
import { trackFireAndForget } from '@/lib/agents/track-fire-and-forget'
import type {
  FileCaptureConfirmInput,
  FileCaptureConfirmItem,
} from '@/lib/capture/file-capture-types'
import {
  CHUNKING_MAX_WORDS,
  CHUNKING_THRESHOLD_WORDS,
  extractIdeasFromChunk,
  splitIntoChunks,
} from '@/lib/capture/chunker'
import {
  captureEvidenceRefs,
  labelledCaptureSource,
} from '@/lib/capture/transcript-provenance'
import { assembleCognitiveContext } from '@/lib/cognitive-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { maybeHandoffAccompanyingMessage, handoffCaptureToExplorer } from '@/lib/capture/explorer-handoff'
import { resolveGateForRouteIntent } from '@/lib/capture/resolve-confirm-gate'
import type { CaptureSemanticState } from '@/lib/capture/capture-semantic-classifier'

export async function analyzeFileCapture(
  rawContent: string,
  isMarkedAsProject = false,
  instruction?: string
): Promise<DecomposerPreviewResult> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    let cognitiveContext: string | undefined
    if (user) {
      const assembled = await assembleCognitiveContext(user.id, supabase)
      cognitiveContext = assembled ?? undefined
    }

    const wordCount = rawContent.trim().split(/\s+/).filter(Boolean).length

    if (wordCount <= CHUNKING_THRESHOLD_WORDS) {
      return analyzeCaptureStructure({
        rawContent,
        isMarkedAsProject,
        instruction,
        cognitiveContext,
      })
    }

    const words = rawContent.trim().split(/\s+/)
    const truncated = words.slice(0, CHUNKING_MAX_WORDS).join(' ')
    const wasTruncated = words.length > CHUNKING_MAX_WORDS

    const chunks = splitIntoChunks(truncated)

    const chunkResults = await Promise.all(
      chunks.map((chunk) => extractIdeasFromChunk(chunk, instruction, cognitiveContext))
    )

    const allIdeas = chunkResults.flat()

    if (allIdeas.length === 0) {
      return analyzeCaptureStructure({
        rawContent: truncated,
        isMarkedAsProject,
        instruction,
        cognitiveContext,
      })
    }

    const capped = allIdeas.slice(0, 50)
    const mergedContent = capped.join('\n\n')

    const result = await analyzeCaptureStructure({
      rawContent: mergedContent,
      isMarkedAsProject,
      instruction,
      cognitiveContext,
    })

    if (result.ok && wasTruncated) {
      return {
        ...result,
        truncationNote:
          'Aevron analysed the first 7,500 words of this document. The remainder was not processed.',
      }
    }

    return result
  } catch (err) {
    console.error('[analyzeFileCapture] error:', err)
    return { ok: false as const, error: 'Failed to analyse file. Please try again.' }
  }
}

async function insertCoCaptureEdges(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  ideaIds: string[]
): Promise<void> {
  if (ideaIds.length < 2) return

  const edges: Array<{
    source_idea_id: string
    target_idea_id: string
    user_id: string
    relationship_type: string
    strength_score: number
    archived_at: null
  }> = []

  for (let i = 0; i < ideaIds.length; i++) {
    for (let j = 0; j < ideaIds.length; j++) {
      if (i === j) continue
      edges.push({
        source_idea_id: ideaIds[i],
        target_idea_id: ideaIds[j],
        user_id: userId,
        relationship_type: 'co-capture',
        strength_score: 1.0,
        archived_at: null,
      })
    }
  }

  const { error } = await supabase.from('knowledge_graph_edges').insert(edges)
  if (error) {
    console.error('[capture-file] co-capture edge insert failed:', error.message)
  }
}

async function insertFamilyEdges(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  parentId: string,
  childIds: string[]
): Promise<void> {
  const edges: Array<{
    source_idea_id: string
    target_idea_id: string
    user_id: string
    relationship_type: string
    strength_score: number
    archived_at: null
  }> = []

  for (const childId of childIds) {
    edges.push({
      source_idea_id: parentId,
      target_idea_id: childId,
      user_id: userId,
      relationship_type: 'parent-child',
      strength_score: 1.0,
      archived_at: null,
    })
    edges.push({
      source_idea_id: childId,
      target_idea_id: parentId,
      user_id: userId,
      relationship_type: 'child-parent',
      strength_score: 1.0,
      archived_at: null,
    })
  }

  for (let i = 0; i < childIds.length; i++) {
    for (let j = 0; j < childIds.length; j++) {
      if (i === j) continue
      edges.push({
        source_idea_id: childIds[i],
        target_idea_id: childIds[j],
        user_id: userId,
        relationship_type: 'sibling',
        strength_score: 1.0,
        archived_at: null,
      })
    }
  }

  const { error } = await supabase.from('knowledge_graph_edges').insert(edges)
  if (error) {
    console.error('[capture-file] family edge insert failed:', error.message)
  }
}

/**
 * Record who each minted idea came from when the source named its speakers.
 * Unlabelled documents write nothing — see `labelledCaptureSource`. Provenance
 * is advisory: a failed write must not lose the thinker's capture.
 */
async function recordUploadProvenance(
  userId: string,
  sourceText: string,
  minted: Array<{ ideaId: string; content: string }>
): Promise<void> {
  try {
    const source = labelledCaptureSource(sourceText)
    if (!source) return

    const rows = minted
      .map(({ ideaId, content }) => ({
        user_id: userId,
        idea_id: ideaId,
        // One idea, one row — the uniqueness key that dedupes session and
        // import approvals has nothing to dedupe here, the idea already exists.
        approval_source_key: `file:${ideaId}`,
        evidence_refs: captureEvidenceRefs(source, content),
      }))
      .filter((row) => row.evidence_refs.length > 0)

    if (rows.length === 0) return

    const { error } = await createServiceClient().from('idea_provenance').insert(rows)
    if (error) {
      console.error('[capture-file] provenance insert failed:', error.message)
    }
  } catch (err) {
    console.error('[capture-file] provenance write error:', err)
  }
}

function sortItems(items: FileCaptureConfirmItem[]): FileCaptureConfirmItem[] {
  return [...items].sort((a, b) => a.decomposition_order - b.decomposition_order)
}

async function queuePipelineForHighItems(
  userId: string,
  captures: Array<{
    ideaId: string
    rawContent: string
    potential_bucket: PotentialBucket
    childCaptures?: Array<{ ideaId: string; rawContent: string }>
  }>
): Promise<void> {
  const serviceClient = createServiceClient()

  for (const capture of captures) {
    if (capture.potential_bucket !== 'high') continue

    waitUntil(
      trackFireAndForget(
        'capture-immediate-pipeline',
        { userId, ideaId: capture.ideaId },
        () =>
          runImmediateCapturePipeline({
            ideaId: capture.ideaId,
            userId,
            rawContent: capture.rawContent,
            serviceClient,
            childCaptures: capture.childCaptures,
          })
      )
    )
  }
}

export async function confirmFileCapture(
  input: FileCaptureConfirmInput
): Promise<{ success: true; ideaIds: string[]; sessionId?: string } | { error: string }> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) return { error: 'Session expired, please refresh' }

    const items = sortItems(input.items).filter((item) => item.content.trim())
    if (items.length === 0) return { error: 'No ideas to capture' }
    // Matches the decomposer's 12-idea cap — bounds the O(n²) edge inserts below
    if (items.length > 12) return { error: 'Too many ideas in one capture (max 12).' }

    const ideaIds: string[] = []
    const pipelineCaptures: Array<{
      ideaId: string
      rawContent: string
      potential_bucket: PotentialBucket
      childCaptures?: Array<{ ideaId: string; rawContent: string }>
    }> = []
    /** Mode A: open session for the first EXPLORER-gated idea only. */
    const explorerHandoffs: Array<{ ideaId: string; content: string }> = []
    /** Minted ideas paired with their text, for speaker attribution below. */
    const minted: Array<{ ideaId: string; content: string }> = []

    const stampExplore = (ideaId: string, content: string, gate: CaptureSemanticState) => {
      if (gate === 'EXPLORER') explorerHandoffs.push({ ideaId, content })
    }

    if (input.caseType === 'single') {
      const item = items[0]
      const gate = await resolveGateForRouteIntent({
        text: item.content.trim(),
        routeIntent: item.routeIntent,
      })
      const { data, error } = await supabase
        .from('ideas')
        .insert({
          user_id: user.id,
          raw_content: item.content.trim(),
          status: 'raw',
          idea_domain: input.idea_domain,
          domain_field: input.domain_field,
          source: 'file',
          persist_decision: 'mint',
          output_agent_gate: { status: gate },
        })
        .select('id')
        .single()

      if (error || !data) return { error: error?.message ?? 'Failed to save idea' }

      ideaIds.push(data.id)
      stampExplore(data.id, item.content.trim(), gate)
      minted.push({ ideaId: data.id, content: item.content.trim() })
      pipelineCaptures.push({
        ideaId: data.id,
        rawContent: item.content.trim(),
        potential_bucket: item.potential_bucket,
      })
    } else if (input.caseType === 'parent-child') {
      const parentSummary = (input.parentSummary ?? '').trim()
      if (!parentSummary) return { error: 'Parent summary is required' }
      if (items.length < 1) return { error: 'At least one child idea is required' }

      const parentGate = await resolveGateForRouteIntent({
        text: parentSummary,
        routeIntent: input.parentRouteIntent ?? 'capture',
      })

      const parentRow: Record<string, unknown> = {
        user_id: user.id,
        raw_content: parentSummary,
        source_text: input.sourceText.trim(),
        status: 'raw',
        is_parent: true,
        idea_domain: input.idea_domain,
        domain_field: input.domain_field,
        source: 'file',
        persist_decision: 'mint',
        output_agent_gate: { status: parentGate },
      }
      parentRow.project_name = input.projectName?.trim() || parentSummary.slice(0, 80)

      const { data: parent, error: parentError } = await supabase
        .from('ideas')
        .insert(parentRow)
        .select('id')
        .single()

      if (parentError || !parent) {
        return { error: parentError?.message ?? 'Failed to save parent idea' }
      }

      const childRows = items.map((child) => ({
        user_id: user.id,
        raw_content: child.content.trim(),
        parent_idea_id: parent.id,
        is_child: true,
        decomposition_order: child.decomposition_order,
        dimension_label: child.dimension_label?.trim() || null,
        idea_domain: input.idea_domain,
        domain_field: input.domain_field,
        status: 'raw' as const,
        source: 'file',
        output_agent_gate: { status: 'SILENT' },
      }))

      const { data: children, error: childError } = await supabase
        .from('ideas')
        .insert(childRows)
        .select('id')

      if (childError || !children?.length) {
        return { error: childError?.message ?? 'Failed to save child ideas' }
      }

      const childIds = children.map((c) => c.id)
      await insertFamilyEdges(supabase, user.id, parent.id, childIds)

      ideaIds.push(parent.id, ...childIds)
      stampExplore(parent.id, parentSummary, parentGate)
      minted.push({ ideaId: parent.id, content: parentSummary })
      childIds.forEach((childId, index) =>
        minted.push({ ideaId: childId, content: items[index].content.trim() })
      )
      const hasHighPotentialChild = items.some((item) => item.potential_bucket === 'high')
      if (hasHighPotentialChild) {
        pipelineCaptures.push({
          ideaId: parent.id,
          rawContent: parentSummary,
          potential_bucket: 'high',
          childCaptures: childIds.map((childId, i) => ({
            ideaId: childId,
            rawContent: items[i].content.trim(),
          })),
        })
      }
    } else {
      for (const item of items) {
        const gate = await resolveGateForRouteIntent({
          text: item.content.trim(),
          routeIntent: item.routeIntent,
        })
        const { data, error } = await supabase
          .from('ideas')
          .insert({
            user_id: user.id,
            raw_content: item.content.trim(),
            status: 'raw',
            idea_domain: input.idea_domain,
            domain_field: input.domain_field,
            source: 'file',
            persist_decision: 'mint',
            output_agent_gate: { status: gate },
          })
          .select('id')
          .single()

        if (error || !data) {
          return { error: error?.message ?? 'Failed to save ideas' }
        }

        ideaIds.push(data.id)
        stampExplore(data.id, item.content.trim(), gate)
        minted.push({ ideaId: data.id, content: item.content.trim() })
        pipelineCaptures.push({
          ideaId: data.id,
          rawContent: item.content.trim(),
          potential_bucket: item.potential_bucket,
        })
      }

      await insertCoCaptureEdges(supabase, user.id, ideaIds)
    }

    await recordUploadProvenance(user.id, input.sourceText, minted)
    await queuePipelineForHighItems(user.id, pipelineCaptures)

    revalidatePath('/dashboard')
    revalidatePath('/graph')
    invalidateUserAppCache(user.id)

    let sessionId: string | undefined
    if (explorerHandoffs.length > 0) {
      const first = explorerHandoffs[0]
      const handoff = await handoffCaptureToExplorer({
        supabase,
        userId: user.id,
        content: first.content,
        ideaId: first.ideaId,
        persistDecision: 'reply_only',
        scheduleTurn: 'after',
      })
      if (handoff.ok) sessionId = handoff.sessionId
    }

    if (!sessionId) {
      sessionId = await maybeHandoffAccompanyingMessage({
        supabase,
        userId: user.id,
        ideaId: ideaIds[0],
        accompanyingMessage: input.accompanyingMessage,
        scheduleTurn: 'after',
      })
    }

    return { success: true, ideaIds, sessionId }
  } catch (err) {
    console.error('[confirmFileCapture] error:', err)
    return { error: 'Failed to save your thought. Please try again.' }
  }
}

export async function captureFileAsSingle(
  rawContent: string,
  accompanyingMessage?: string
): Promise<{ success: true; ideaId: string; sessionId?: string } | { error: string }> {
  try {
    const trimmed = rawContent.trim()
    if (!trimmed) return { error: 'No content to capture' }

    const result = await confirmFileCapture({
      sourceText: trimmed,
      caseType: 'single',
      idea_domain: 'professional',
      domain_field: 'general',
      accompanyingMessage,
      items: [
        {
          content: trimmed,
          decomposition_order: 1,
          potential_bucket: 'high',
        },
      ],
    })

    if ('error' in result) return { error: result.error }
    return { success: true, ideaId: result.ideaIds[0], sessionId: result.sessionId }
  } catch (err) {
    console.error('[captureFileAsSingle] error:', err)
    return { error: 'Failed to save your thought. Please try again.' }
  }
}
