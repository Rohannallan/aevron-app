import type { ExtractionOutput } from '@/app/agents/explorer-types'

export interface ExtractionJob {
  session_id: string
  user_id: string
  lease_token: string
  extraction: ExtractionOutput | null
  session_summary: string | null
}

/** The injectable boundary also lets failure tests exercise the real worker. */
export interface ExtractionJobProcessor {
  extract: (job: ExtractionJob) => Promise<ExtractionOutput>
  summarize: (job: ExtractionJob, output: ExtractionOutput) => Promise<string>
  checkpoint: (job: ExtractionJob, output: ExtractionOutput, summary: string) => Promise<boolean>
  complete: (job: ExtractionJob) => Promise<boolean>
  fail: (job: ExtractionJob) => Promise<void>
}

export async function processExtractionJob(
  job: ExtractionJob,
  processor: ExtractionJobProcessor
): Promise<'completed' | 'failed' | 'superseded'> {
  try {
    if (job.extraction === null || job.session_summary === null) {
      const output = await processor.extract(job)
      const summary = await processor.summarize(job, output)
      if (!await processor.checkpoint(job, output, summary)) return 'superseded'
    }
    return await processor.complete(job) ? 'completed' : 'superseded'
  } catch {
    // Do not persist/log provider responses or private transcript fragments.
    // If this write also fails, lease expiration is the recovery mechanism.
    try { await processor.fail(job) } catch { /* scheduler reclaims expired leases */ }
    return 'failed'
  }
}
