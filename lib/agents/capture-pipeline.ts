import type { SupabaseClient } from '@supabase/supabase-js'
import { runDecomposer } from '@/app/agents/decomposer'
import { runConnectorForCapturedIdeas } from '@/lib/agents/run-capture-connector'
import { scheduleCaptureOrchestrate } from '@/lib/agents/capture-orchestrate'
import { createIdeaEmbedding, tagIdea } from '@/app/agents/tagger'
import {
  linkEntitiesToIdeas,
  validateEntityMentions,
} from '@/lib/entities'
import type { ResolvedEntityMention } from '@/lib/entities/types'
import { proposeAndAwaitThreadRouting } from '@/lib/threads/proposals'
import { confirmThreadAssignment } from '@/lib/threads/classify'
import { parseEmbedding } from '@/lib/threads/math'
import { inheritChildrenOntoThread } from '@/lib/threads/inherit'
import { scheduleThreadPostConfirmForIdea } from '@/lib/threads/research-update'
import type { ThreadAssignmentSource } from '@/lib/threads/types'
import type { ConnectorCaptureMeta } from '@/lib/agents/contracts'
import {
  loadOutputAgentGate,
  shouldSkipCaptureOrchestrate,
  shouldScheduleCaptureOrchestrate,
} from '@/lib/capture/output-agent-gate'

async function scheduleOrDeferCaptureOrchestrate(args: {
  serviceClient: SupabaseClient
  ideaId: string
  userId: string
  ideaContent: string
  captureMeta: ConnectorCaptureMeta
}): Promise<void> {
  const { serviceClient, ideaId, userId, ideaContent, captureMeta } = args
  const gate = await loadOutputAgentGate(serviceClient, ideaId)

  if (shouldSkipCaptureOrchestrate(gate)) {
    console.log(
      `[capture-pipeline] orchestrate skipped — gate=${gate?.status ?? 'none'} idea=${ideaId}`
    )
    return
  }

  if (!shouldScheduleCaptureOrchestrate(gate)) {
    console.log(
      `[capture-pipeline] orchestrate skipped — gate=${gate?.status ?? 'none'} idea=${ideaId}`
    )
    return
  }

  console.log(
    `[capture-pipeline] scheduling orchestrate idea=${ideaId} capture_type=${captureMeta.captureType} gate=${gate?.status ?? 'none'}`
  )
  await scheduleCaptureOrchestrate({
    ideaId,
    userId,
    ideaContent,
    captureMeta,
  })
}

async function attachEntitiesToCaptureIdeas(args: {
  serviceClient: SupabaseClient
  userId: string
  ideaIds: string[]
  rawContent: string
  entityMentions?: ResolvedEntityMention[]
}): Promise<void> {
  const mentions = args.entityMentions ?? []
  if (!mentions.length || !args.ideaIds.length) return

  try {
    const validated = await validateEntityMentions(
      args.serviceClient,
      args.userId,
      mentions,
      args.rawContent
    )
    if (!validated.length) return

    await linkEntitiesToIdeas(
      args.serviceClient,
      args.userId,
      args.ideaIds,
      validated.map((m) => m.id)
    )
  } catch (err) {
    console.error('[capture-pipeline] entity link failed:', err)
  }
}

type SimilarTarget = { id: string }

/** Project capture (API): combined content, optional decomposer children. */
export async function runProjectCapturePipeline(args: {
  ideaId: string
  userId: string
  combinedContent: string
  supabase: SupabaseClient
  serviceClient: SupabaseClient
}): Promise<void> {
  const { ideaId, userId, combinedContent, supabase, serviceClient } = args

  try {
    const similarByIdeaId = new Map<string, SimilarTarget[]>()
    const embedding = await createIdeaEmbedding(combinedContent, ideaId)
    if (embedding) {
      await supabase
        .from('ideas')
        .update({ embedding: embedding as unknown as string })
        .eq('id', ideaId)

      const similar = await tagIdea(ideaId, embedding, userId, serviceClient)
      similarByIdeaId.set(
        ideaId,
        similar.map((s) => ({ id: s.id }))
      )
    }

    const decomposerResult = await runDecomposer({
      rawContent: combinedContent,
      userId,
      ideaId,
      isMarkedAsProject: true,
      wordCount: combinedContent.split(' ').length,
      projectName: combinedContent.slice(0, 80),
    })

    const taggingIds =
      decomposerResult.caseType === 'parent-child'
        ? [ideaId, ...decomposerResult.ideaIds]
        : decomposerResult.ideaIds

    await Promise.all(
      taggingIds.map(async (childId) => {
        if (childId === ideaId) return
        try {
          const { data: childIdea } = await serviceClient
            .from('ideas')
            .select('raw_content')
            .eq('id', childId)
            .single()
          if (!childIdea?.raw_content) return
          const childEmbedding = await createIdeaEmbedding(childIdea.raw_content, childId)
          if (!childEmbedding) return
          await serviceClient
            .from('ideas')
            .update({ embedding: childEmbedding as unknown as string })
            .eq('id', childId)
          const childSimilar = await tagIdea(
            childId,
            childEmbedding,
            userId,
            serviceClient,
            taggingIds.filter((id) => id !== childId)
          )
          similarByIdeaId.set(
            childId,
            childSimilar.map((s) => ({ id: s.id }))
          )
        } catch (e) {
          console.error('[capture-pipeline] child tag failed:', childId, e)
        }
      })
    )

    const connectorIdeaIds =
      decomposerResult.caseType === 'parent-child'
        ? [ideaId, ...decomposerResult.ideaIds]
        : decomposerResult.ideaIds
    // Route Tier-2 on primary only — parent-child and typed-independent extras are SILENT.
    const orchestrateIdeaIds = [ideaId]
    let connectorResults = new Map<
      string,
      Awaited<ReturnType<typeof import('@/app/agents/connector').runConnector>>
    >()
    try {
      connectorResults = await runConnectorForCapturedIdeas(
        userId,
        connectorIdeaIds,
        similarByIdeaId
      )
    } catch (e) {
      console.error('[capture-pipeline] connector failed:', e)
    }

    for (const connectId of orchestrateIdeaIds) {
      const { captureMeta } = connectorResults.get(connectId) ?? {}
      if (!captureMeta) continue
      try {
        const content =
          connectId === ideaId
            ? combinedContent
            : ((
                await serviceClient
                  .from('ideas')
                  .select('raw_content')
                  .eq('id', connectId)
                  .single()
              ).data?.raw_content ?? combinedContent)
        await scheduleOrDeferCaptureOrchestrate({
          serviceClient,
          ideaId: connectId,
          userId,
          ideaContent: content,
          captureMeta,
        })
      } catch (e) {
        console.error('[capture-pipeline] orchestrate schedule failed:', connectId, e)
      }
    }

    await supabase.rpc('set_sweep_flag', { uid: userId })
  } catch (e) {
    console.error('[capture-pipeline] project pipeline failed:', e)
  }
}

/** Batch of separate ideas (API): embed, tag, connector, orchestrate per idea. */
export async function runBatchCapturePipeline(args: {
  captures: Array<{ ideaId: string; rawContent: string }>
  userId: string
  supabase: SupabaseClient
  serviceClient: SupabaseClient
}): Promise<void> {
  const { captures, userId, supabase, serviceClient } = args
  if (captures.length === 0) return

  const similarByIdeaId = new Map<string, SimilarTarget[]>()
  const ideaIds = captures.map((c) => c.ideaId)
  const contentById = new Map(captures.map((c) => [c.ideaId, c.rawContent]))

  try {
    await Promise.all(
      captures.map(async ({ ideaId, rawContent }) => {
        try {
          const embedding = await createIdeaEmbedding(rawContent, ideaId)
          if (!embedding) return

          await supabase
            .from('ideas')
            .update({ embedding: embedding as unknown as string })
            .eq('id', ideaId)

          const similar = await tagIdea(ideaId, embedding, userId, serviceClient)
          similarByIdeaId.set(
            ideaId,
            similar.map((s) => ({ id: s.id }))
          )

          await supabase.from('ideas').update({ status: 'connecting' }).eq('id', ideaId)
        } catch (e) {
          console.error('[capture-pipeline] embedding/tagging failed:', ideaId, e)
        }
      })
    )

    let connectorResults = new Map<
      string,
      Awaited<ReturnType<typeof import('@/app/agents/connector').runConnector>>
    >()
    try {
      connectorResults = await runConnectorForCapturedIdeas(userId, ideaIds, similarByIdeaId)
    } catch (e) {
      console.error('[capture-pipeline] connector batch failed:', e)
    }

    for (const id of ideaIds) {
      try {
        const { captureMeta } = connectorResults.get(id) ?? {}
        if (captureMeta) {
          await scheduleOrDeferCaptureOrchestrate({
            serviceClient,
            ideaId: id,
            userId,
            ideaContent: contentById.get(id) ?? '',
            captureMeta,
          })
        }
      } catch (e) {
        console.error('[capture-pipeline] orchestrate schedule failed:', id, e)
      }
    }

    await supabase.rpc('set_sweep_flag', { uid: userId })
  } catch (e) {
    console.error('[capture-pipeline] batch pipeline failed:', e)
  }
}

type CaptureEmbedTarget = { ideaId: string; rawContent: string }

async function embedAndTagCaptureTargets(
  targets: CaptureEmbedTarget[],
  userId: string,
  serviceClient: SupabaseClient
): Promise<Map<string, SimilarTarget[]>> {
  const similarByIdeaId = new Map<string, SimilarTarget[]>()

  await Promise.all(
    targets.map(async ({ ideaId, rawContent }) => {
      try {
        const siblingIds = targets.map((t) => t.ideaId).filter((id) => id !== ideaId)

        const embedding = await createIdeaEmbedding(rawContent, ideaId)
        if (!embedding) return

        await serviceClient
          .from('ideas')
          .update({ embedding: embedding as unknown as string })
          .eq('id', ideaId)

        const similar = await tagIdea(
          ideaId,
          embedding,
          userId,
          serviceClient,
          siblingIds
        )
        similarByIdeaId.set(
          ideaId,
          similar.map((s) => ({ id: s.id }))
        )
      } catch (e) {
        console.error('[capture-pipeline] embedding/tagging failed:', ideaId, e)
      }
    })
  )

  return similarByIdeaId
}

/** Embed, tag, connector, orchestrate — skips decomposer (pre-structured captures). */
export async function runImmediateCapturePipeline(args: {
  ideaId: string
  userId: string
  rawContent: string
  serviceClient: SupabaseClient
  /** Parent-child file captures: graph-build children, orchestrate parent only. */
  childCaptures?: CaptureEmbedTarget[]
}): Promise<void> {
  const { ideaId, userId, rawContent, serviceClient, childCaptures = [] } = args

  try {
    const graphTargets = [{ ideaId, rawContent }, ...childCaptures]
    const similarByIdeaId = await embedAndTagCaptureTargets(
      graphTargets,
      userId,
      serviceClient
    )

    const { data: primaryIdea } = await serviceClient
      .from('ideas')
      .select('embedding')
      .eq('id', ideaId)
      .maybeSingle()
    await proposeAndAwaitThreadRouting({
      supabase: serviceClient,
      userId,
      ideaId,
      captureText: rawContent,
      captureEmbedding: parseEmbedding(primaryIdea?.embedding),
    })

    await Promise.all(
      graphTargets.map(({ ideaId: id }) =>
        serviceClient.from('ideas').update({ status: 'connecting' }).eq('id', id)
      )
    )

    const connectorIdeaIds = graphTargets.map((target) => target.ideaId)
    const connectorResults = await runConnectorForCapturedIdeas(
      userId,
      connectorIdeaIds,
      similarByIdeaId
    )
    const { captureMeta } = connectorResults.get(ideaId) ?? {}

    if (captureMeta) {
      try {
        await scheduleOrDeferCaptureOrchestrate({
          serviceClient,
          ideaId,
          userId,
          ideaContent: rawContent,
          captureMeta,
        })
      } catch (err) {
        console.error('[capture-pipeline] immediate orchestrate schedule failed:', err)
      }
    }

    await serviceClient.rpc('set_sweep_flag', { uid: userId })

    await scheduleThreadPostConfirmForIdea(serviceClient, userId, ideaId)
  } catch (e) {
    console.error('[capture-pipeline] immediate pipeline failed:', e)
  }
}

/** Form capture (server action): decomposer, tag children, connector, orchestrate. */
export async function runFormCapturePipeline(args: {
  ideaId: string
  userId: string
  rawContent: string
  isMarkedAsProject: boolean
  projectName?: string
  serviceClient: SupabaseClient
  entityMentions?: ResolvedEntityMention[]
  /**
   * Silence synthesis / Explorer accept: skip the capture-side confirm panel
   * and confirm directly onto this thread (assignmentSource typically 'explorer').
   * Does NOT engage timeout auto-accept — thinker already accepted in Explorer.
   */
  preassignedThread?: {
    threadId: string
    assignmentSource: ThreadAssignmentSource
  }
}): Promise<void> {
  const {
    ideaId,
    userId,
    rawContent,
    isMarkedAsProject,
    projectName,
    serviceClient,
    entityMentions,
    preassignedThread,
  } = args

  try {
    // Decomposer is parallel & thread-agnostic — do not block thread classify on it.
    const decomposerPromise = runDecomposer({
      rawContent,
      userId,
      ideaId,
      isMarkedAsProject,
      wordCount: rawContent.split(' ').length,
      projectName: projectName ?? undefined,
    })

    // Embed parent first so the thread chip can appear immediately after submit.
    let primaryEmbedding: number[] | null = null
    try {
      primaryEmbedding = await createIdeaEmbedding(rawContent, ideaId)
      if (primaryEmbedding) {
        await serviceClient
          .from('ideas')
          .update({ embedding: primaryEmbedding as unknown as string })
          .eq('id', ideaId)
      }
    } catch (e) {
      console.error('[capture-pipeline] primary embed failed:', ideaId, e)
    }

    const threadPromise = preassignedThread
      ? (async () => {
          if (!primaryEmbedding?.length) {
            console.error(
              '[capture-pipeline] preassigned thread skipped — missing embedding',
              ideaId
            )
            return
          }
          const result = await confirmThreadAssignment({
            supabase: serviceClient,
            userId,
            ideaId,
            captureText: rawContent,
            captureEmbedding: primaryEmbedding,
            threadId: preassignedThread.threadId,
            assignmentSource: preassignedThread.assignmentSource,
            confirmedBy: 'explicit',
          })
          if (!result.ok) {
            console.error(
              '[capture-pipeline] preassigned thread confirm failed:',
              result.error
            )
          }
        })()
      : proposeAndAwaitThreadRouting({
          supabase: serviceClient,
          userId,
          ideaId,
          captureText: rawContent,
          captureEmbedding: primaryEmbedding,
        })

    const decomposerResult = await decomposerPromise
    const decomposedIdeaIds = decomposerResult.ideaIds

    const taggingIds =
      decomposerResult.caseType === 'parent-child'
        ? [ideaId, ...decomposedIdeaIds]
        : decomposerResult.ideaIds

    await attachEntitiesToCaptureIdeas({
      serviceClient,
      userId,
      ideaIds: taggingIds,
      rawContent,
      entityMentions,
    })

    const similarByIdeaId = new Map<string, SimilarTarget[]>()

    // Embed/tag while thinker may still be confirming the thread proposal
    await Promise.all(
      taggingIds.map(async (tagId) => {
        try {
          let embedInput = rawContent
          let embedding: number[] | null = null

          if (tagId === ideaId && primaryEmbedding) {
            embedding = primaryEmbedding
          } else {
            if (tagId !== ideaId) {
              const { data: ideaRow } = await serviceClient
                .from('ideas')
                .select('raw_content')
                .eq('id', tagId)
                .single()
              if (ideaRow?.raw_content) {
                embedInput = ideaRow.raw_content
              } else {
                console.error(
                  `Decomposer child fetch failed for ${tagId}, falling back to parent content`
                )
              }
            }
            embedding = await createIdeaEmbedding(embedInput, tagId)
            if (!embedding) return
            await serviceClient
              .from('ideas')
              .update({ embedding: embedding as unknown as string })
              .eq('id', tagId)
          }

          if (!embedding) return

          const similar = await tagIdea(
            tagId,
            embedding,
            userId,
            serviceClient,
            taggingIds.filter((id) => id !== tagId)
          )
          similarByIdeaId.set(
            tagId,
            similar.map((s) => ({ id: s.id }))
          )
        } catch (e) {
          console.error('[capture-pipeline] embedding/tagging failed:', tagId, e)
        }
      })
    )

    const connectorIdeaIds =
      decomposerResult.caseType === 'parent-child'
        ? [ideaId, ...decomposedIdeaIds]
        : decomposedIdeaIds
    // Route Tier-2 on primary only — parent-child and typed-independent extras are SILENT.
    const orchestrateIdeaIds = [ideaId]

    // Connector needs Tagger similar edges, not the thread-confirm hold.
    // Start classification + orchestrate in parallel with remaining hold —
    // same overlap Tagger already has with threadPromise.
    const graphAgentsPromise = (async () => {
      try {
        for (const tagId of taggingIds) {
          await serviceClient.from('ideas').update({ status: 'connecting' }).eq('id', tagId)
        }

        const connectorResults = await runConnectorForCapturedIdeas(
          userId,
          connectorIdeaIds,
          similarByIdeaId
        )

        for (const connectId of orchestrateIdeaIds) {
          const { captureMeta } = connectorResults.get(connectId) ?? {}
          if (!captureMeta) {
            console.warn(
              `[capture-pipeline] orchestrate skipped — missing captureMeta idea=${connectId}`
            )
            continue
          }
          try {
            let content = rawContent
            if (connectId !== ideaId) {
              const { data: ideaRow } = await serviceClient
                .from('ideas')
                .select('raw_content')
                .eq('id', connectId)
                .single()
              if (ideaRow?.raw_content) content = ideaRow.raw_content
            }
            console.log(
              `[capture-pipeline] scheduling orchestrate after captureMeta idea=${connectId} capture_type=${captureMeta.captureType}`
            )
            await scheduleOrDeferCaptureOrchestrate({
              serviceClient,
              ideaId: connectId,
              userId,
              ideaContent: content,
              captureMeta,
            })
          } catch (err) {
            console.error('[capture-pipeline] orchestrate schedule failed:', connectId, err)
          }
        }

        await serviceClient.rpc('set_sweep_flag', { uid: userId })
      } catch (e) {
        console.error('[capture-pipeline] connector/orchestrate failed:', e)
      }
    })()

    await threadPromise

    // Children may have been created after parent confirm — inherit now
    const { data: membership } = await serviceClient
      .from('thread_memberships')
      .select('thread_id')
      .eq('idea_id', ideaId)
      .eq('user_id', userId)
      .maybeSingle()
    if (membership?.thread_id) {
      await inheritChildrenOntoThread({
        supabase: serviceClient,
        userId,
        parentIdeaId: ideaId,
        threadId: membership.thread_id as string,
        confirmedBy: 'explicit',
      })
    }

    await graphAgentsPromise

    await scheduleThreadPostConfirmForIdea(serviceClient, userId, ideaId)
  } catch (e) {
    console.error('[capture-pipeline] form pipeline failed:', e)
  }
}
