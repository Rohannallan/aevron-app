-- Track retries for interactive document chunk processing.

ALTER TABLE public.document_job_chunks
  ADD COLUMN IF NOT EXISTS attempt_count int NOT NULL DEFAULT 0;

NOTIFY pgrst, 'reload schema';
