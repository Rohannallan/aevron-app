import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ExtractionOutput } from '@/app/agents/explorer-types'
import { runExtraction, prepareExtractionSummary } from '@/app/agents/explorer-extraction'
import { runSessionTagger } from '@/app/agents/session-tagger'
import { extractArtifactsFromSession } from '@/lib/exploration/universal-context/artifacts'
import { finalizeProjectOnSessionEnd } from '@/lib/exploration/project-maintenance'
import { maybeWriteExplorerLiveFromSessionEnd } from '@/lib/exploration/explorer-live-development'
import { createServiceClient } from '@/lib/supabase/service'

import { processExtractionJob, type ExtractionJob, type ExtractionJobProcessor } from './extraction-job-processor'

async function completionExtras(supabase: SupabaseClient, job: ExtractionJob): Promise<void> {
  const { data: session, error } = await supabase.from('exploration_sessions')
    .select('idea_id,project_id,extraction_output').eq('id', job.session_id)
    .eq('user_id', job.user_id).eq('status', 'completed').is('deleted_at', null).maybeSingle()
  if (error || !session?.extraction_output) return
  const extraction = session.extraction_output as ExtractionOutput
  // These enrichments do not determine whether the conversation was saved.
  // Await them within the runtime; they cannot strand or repeat the core commit.
  await Promise.allSettled([
    ...(session.idea_id ? [maybeWriteExplorerLiveFromSessionEnd({ supabase,
      ideaId: session.idea_id, sessionId: job.session_id, extraction })] : []),
    extractArtifactsFromSession(supabase, job.session_id, job.user_id, session.idea_id),
    finalizeProjectOnSessionEnd(supabase, job.user_id, job.session_id, session.project_id, extraction.session_thesis),
    runSessionTagger(job.session_id, job.user_id, supabase),
  ])
}

export async function runExplorerExtractionJobs(
  options: { sessionId?: string; limit?: number } = {}
): Promise<{ claimed: number; completed: number; failed: number; superseded: number }> {
  const supabase = createServiceClient()
  const { data, error } = await supabase.rpc('claim_explorer_extraction_jobs', {
    p_limit: options.limit ?? 3, p_session_id: options.sessionId ?? null,
  })
  if (error) throw new Error('Unable to claim session completion jobs')
  const jobs = (data ?? []) as ExtractionJob[]
  const processor: ExtractionJobProcessor = {
    extract: (job) => runExtraction(job.session_id, job.user_id, supabase),
    summarize: (job, output) => prepareExtractionSummary(job.session_id, output, supabase),
    checkpoint: async (job, output, summary) => {
      const result = await supabase.rpc('checkpoint_explorer_extraction', {
        p_session_id: job.session_id, p_lease_token: job.lease_token,
        p_extraction: output, p_session_summary: summary,
      })
      if (result.error) throw new Error('Unable to checkpoint session completion')
      return result.data === true
    },
    complete: async (job) => {
      const result = await supabase.rpc('complete_explorer_extraction', {
        p_session_id: job.session_id, p_lease_token: job.lease_token,
      })
      if (result.error) throw new Error('Unable to commit session completion')
      return result.data === true
    },
    fail: async (job) => {
      const result = await supabase.rpc('fail_explorer_extraction', {
        p_session_id: job.session_id, p_lease_token: job.lease_token,
      })
      if (result.error) throw new Error('Unable to defer session completion')
    },
  }
  const outcomes = await Promise.all(jobs.map(async (job) => {
    const outcome = await processExtractionJob(job, processor)
    if (outcome === 'completed') {
      try { await completionExtras(supabase, job) } catch { /* optional enrichment */ }
    }
    return outcome
  }))
  return { claimed: jobs.length, completed: outcomes.filter((v) => v === 'completed').length,
    failed: outcomes.filter((v) => v === 'failed').length,
    superseded: outcomes.filter((v) => v === 'superseded').length }
}
