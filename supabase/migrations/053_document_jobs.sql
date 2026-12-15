-- Durable document attachment processing jobs.
-- Large attachments are uploaded to storage first, then processed by job ID.

CREATE TABLE IF NOT EXISTS public.document_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  storage_path text NOT NULL,
  mime_type text,
  file_size_bytes bigint,
  instruction text,
  status text NOT NULL DEFAULT 'queued'
    CHECK (
      status IN (
        'queued',
        'extracting_text',
        'chunking',
        'extracting_ideas',
        'ready_for_review',
        'failed'
      )
    ),
  char_count int NOT NULL DEFAULT 0,
  word_count int NOT NULL DEFAULT 0,
  total_chunks int NOT NULL DEFAULT 0,
  chunks_completed int NOT NULL DEFAULT 0,
  candidates_count int NOT NULL DEFAULT 0,
  processing_note text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.document_job_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.document_jobs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chunk_index int NOT NULL,
  content text NOT NULL,
  word_count int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'complete', 'failed')),
  ideas_extracted int NOT NULL DEFAULT 0,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS public.document_job_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.document_jobs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chunk_index int NOT NULL,
  raw_content text NOT NULL,
  dimension_label text,
  potential_bucket text NOT NULL DEFAULT 'high'
    CHECK (potential_bucket IN ('high', 'worth_developing', 'low')),
  scoring_rationale text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'captured', 'skipped')),
  idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_jobs_user_id_created_at_idx
  ON public.document_jobs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS document_job_chunks_job_id_idx
  ON public.document_job_chunks (job_id, chunk_index);

CREATE INDEX IF NOT EXISTS document_job_candidates_job_id_idx
  ON public.document_job_candidates (job_id, created_at);

ALTER TABLE public.document_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_job_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_job_candidates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users see own document jobs"
  ON public.document_jobs FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own document jobs"
  ON public.document_jobs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own document jobs"
  ON public.document_jobs FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users see own document chunks"
  ON public.document_job_chunks FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own document chunks"
  ON public.document_job_chunks FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own document chunks"
  ON public.document_job_chunks FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users see own document candidates"
  ON public.document_job_candidates FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own document candidates"
  ON public.document_job_candidates FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own document candidates"
  ON public.document_job_candidates FOR UPDATE
  USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
