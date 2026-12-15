import { extractIdeasFromChunk } from '@/lib/capture/chunker'
import { extractExpressionSampleText } from '@/lib/extract-expression-sample'
import { createServiceClient } from '@/lib/supabase/service'

const TEMP_BUCKET = 'temp-uploads'
const WORDS_PER_CHUNK = 1500
const MAX_CHUNKS_PER_JOB = 200
const MAX_CANDIDATES_PER_JOB = 200
const DEFAULT_BATCH_SIZE = 3
const MAX_CHUNK_ATTEMPTS = 3

type DocumentJobRow = {
  id: string
  user_id: string
  file_name: string
  storage_path: string
  instruction: string | null
}

type DocumentChunkRow = {
  id: string
  chunk_index: number
  content: string
  attempt_count: number
}

type JobStatus =
  | 'queued'
  | 'extracting_text'
  | 'chunking'
  | 'extracting_ideas'
  | 'ready_for_review'
  | 'failed'

export type DocumentBatchResult = {
  processed: number
  complete: boolean
  chunksCompleted: number
  totalChunks: number
  candidatesCount: number
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

function splitIntoWordChunks(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const chunks: string[] = []

  for (let i = 0; i < words.length; i += WORDS_PER_CHUNK) {
    chunks.push(words.slice(i, i + WORDS_PER_CHUNK).join(' '))
  }

  return chunks
}

async function updateJob(
  jobId: string,
  status: JobStatus,
  extra?: Record<string, unknown>
): Promise<void> {
  const supabase = createServiceClient()
  await supabase
    .from('document_jobs')
    .update({ status, updated_at: new Date().toISOString(), ...extra })
    .eq('id', jobId)
}

async function loadJob(jobId: string): Promise<DocumentJobRow | null> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('document_jobs')
    .select('id, user_id, file_name, storage_path, instruction')
    .eq('id', jobId)
    .maybeSingle()

  if (error) {
    console.error('[document-jobs] load job failed:', error.message)
    return null
  }

  return (data as DocumentJobRow | null) ?? null
}

async function downloadJobFile(job: DocumentJobRow): Promise<Buffer> {
  const supabase = createServiceClient()
  const { data, error } = await supabase.storage.from(TEMP_BUCKET).download(job.storage_path)

  if (error || !data) {
    throw new Error(error?.message ?? 'Could not retrieve uploaded file')
  }

  return Buffer.from(await data.arrayBuffer())
}

async function countChunks(jobId: string): Promise<{
  total: number
  completed: number
  retryable: number
  exhausted: number
}> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('document_job_chunks')
    .select('status, attempt_count')
    .eq('job_id', jobId)

  if (error) {
    console.error('[document-jobs] count chunks failed:', error.message)
    return { total: 0, completed: 0, retryable: 0, exhausted: 0 }
  }

  let completed = 0
  let retryable = 0
  let exhausted = 0

  for (const chunk of data ?? []) {
    if (chunk.status === 'complete') {
      completed += 1
    } else if (chunk.status === 'failed' && chunk.attempt_count >= MAX_CHUNK_ATTEMPTS) {
      exhausted += 1
    } else {
      retryable += 1
    }
  }

  return { total: data?.length ?? 0, completed, retryable, exhausted }
}

async function countCandidates(jobId: string): Promise<number> {
  const supabase = createServiceClient()
  const { count, error } = await supabase
    .from('document_job_candidates')
    .select('id', { count: 'exact', head: true })
    .eq('job_id', jobId)

  if (error) {
    console.error('[document-jobs] count candidates failed:', error.message)
    return 0
  }

  return count ?? 0
}

async function existingCandidateKeys(jobId: string): Promise<Set<string>> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('document_job_candidates')
    .select('raw_content')
    .eq('job_id', jobId)

  if (error) {
    console.error('[document-jobs] load candidates failed:', error.message)
    return new Set()
  }

  return new Set(
    (data ?? []).map((candidate) =>
      String(candidate.raw_content).toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 180)
    )
  )
}

function dedupeNewCandidates(
  ideas: Array<{ chunkIndex: number; content: string }>,
  seen: Set<string>
): Array<{ chunkIndex: number; content: string }> {
  const result: Array<{ chunkIndex: number; content: string }> = []

  for (const idea of ideas) {
    const key = idea.content.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 180)
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(idea)
  }

  return result
}

export async function prepareDocumentJob(jobId: string): Promise<void> {
  const supabase = createServiceClient()
  const job = await loadJob(jobId)

  if (!job) {
    await updateJob(jobId, 'failed', { error_message: 'Document job not found' })
    return
  }

  try {
    const { total } = await countChunks(job.id)
    if (total > 0) {
      await updateJob(job.id, 'extracting_ideas')
      return
    }

    await updateJob(job.id, 'extracting_text')

    const buffer = await downloadJobFile(job)
    const bytes = new Uint8Array(buffer.byteLength)
    bytes.set(buffer)
    const extracted = await extractExpressionSampleText(job.file_name, bytes.buffer)

    if (!extracted.ok) {
      throw new Error(extracted.error)
    }

    const text = extracted.text.trim()
    const wordCount = countWords(text)
    const allChunks = splitIntoWordChunks(text)
    const chunks = allChunks.slice(0, MAX_CHUNKS_PER_JOB)
    const processingNote =
      allChunks.length > MAX_CHUNKS_PER_JOB
        ? `Processed the first ${MAX_CHUNKS_PER_JOB} chunks out of ${allChunks.length}.`
        : null

    await updateJob(job.id, 'chunking', {
      char_count: text.length,
      word_count: wordCount,
      total_chunks: chunks.length,
      processing_note: processingNote,
    })

    if (chunks.length === 0) {
      throw new Error('Could not extract readable text from this file')
    }

    await supabase.from('document_job_chunks').insert(
      chunks.map((chunk, index) => ({
        job_id: job.id,
        user_id: job.user_id,
        chunk_index: index,
        content: chunk,
        word_count: countWords(chunk),
        status: 'queued',
      }))
    )

    await updateJob(job.id, 'extracting_ideas')
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Document preparation failed'
    console.error('[document-jobs] preparation failed:', message)
    await updateJob(job.id, 'failed', { error_message: message })
  }
}

async function loadNextChunks(jobId: string, batchSize: number): Promise<DocumentChunkRow[]> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('document_job_chunks')
    .select('id, chunk_index, content, attempt_count')
    .eq('job_id', jobId)
    .in('status', ['queued', 'failed'])
    .lt('attempt_count', MAX_CHUNK_ATTEMPTS)
    .order('chunk_index', { ascending: true })
    .limit(batchSize)

  if (error) {
    console.error('[document-jobs] load next chunks failed:', error.message)
    return []
  }

  return (data as DocumentChunkRow[] | null) ?? []
}

export async function processDocumentJobBatch(
  jobId: string,
  batchSize = DEFAULT_BATCH_SIZE
): Promise<DocumentBatchResult> {
  const supabase = createServiceClient()
  const job = await loadJob(jobId)

  if (!job) {
    await updateJob(jobId, 'failed', { error_message: 'Document job not found' })
    return { processed: 0, complete: true, chunksCompleted: 0, totalChunks: 0, candidatesCount: 0 }
  }

  await updateJob(job.id, 'extracting_ideas')

  const before = await countChunks(job.id)
  if (before.total === 0) {
    await prepareDocumentJob(job.id)
    const prepared = await countChunks(job.id)
    if (prepared.total === 0) {
      const candidatesCount = await countCandidates(job.id)
      return {
        processed: 0,
        complete: true,
        chunksCompleted: 0,
        totalChunks: 0,
        candidatesCount,
      }
    }
  }

  const chunks = await loadNextChunks(job.id, batchSize)
  const seen = await existingCandidateKeys(job.id)
  let processed = 0

  for (const chunk of chunks) {
    const attemptCount = chunk.attempt_count + 1
    await supabase
      .from('document_job_chunks')
      .update({
        status: 'processing',
        attempt_count: attemptCount,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', chunk.id)

    try {
      const ideas = await extractIdeasFromChunk(chunk.content, job.instruction ?? undefined)
      const newCandidates = dedupeNewCandidates(
        ideas.map((content) => ({ chunkIndex: chunk.chunk_index, content })),
        seen
      )
      const existingCount = await countCandidates(job.id)
      const remainingCapacity = Math.max(0, MAX_CANDIDATES_PER_JOB - existingCount)
      const cappedCandidates = newCandidates.slice(0, remainingCapacity)

      if (cappedCandidates.length > 0) {
        await supabase.from('document_job_candidates').insert(
          cappedCandidates.map((candidate) => ({
            job_id: job.id,
            user_id: job.user_id,
            chunk_index: candidate.chunkIndex,
            raw_content: candidate.content,
            dimension_label: `Section ${candidate.chunkIndex + 1}`,
            potential_bucket: 'high',
            scoring_rationale: 'Extracted from full-document processing.',
          }))
        )
      }

      await supabase
        .from('document_job_chunks')
        .update({
          status: 'complete',
          ideas_extracted: cappedCandidates.length,
          updated_at: new Date().toISOString(),
        })
        .eq('id', chunk.id)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Chunk processing failed'
      await supabase
        .from('document_job_chunks')
        .update({
          status: 'failed',
          error_message: message,
          updated_at: new Date().toISOString(),
        })
        .eq('id', chunk.id)
    }

    processed += 1
  }

  const after = await countChunks(job.id)
  const chunksCompleted = after.completed + after.exhausted
  const candidatesCount = await countCandidates(job.id)
  const complete = after.total > 0 && after.retryable === 0
  const failedNote =
    after.exhausted > 0
      ? `${after.exhausted} chunk${after.exhausted === 1 ? '' : 's'} failed after retries.`
      : undefined

  await supabase
    .from('document_jobs')
    .update({
      status: complete ? 'ready_for_review' : 'extracting_ideas',
      chunks_completed: chunksCompleted,
      candidates_count: candidatesCount,
      processing_note: failedNote,
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id)

  return {
    processed,
    complete,
    chunksCompleted,
    totalChunks: after.total,
    candidatesCount,
  }
}
