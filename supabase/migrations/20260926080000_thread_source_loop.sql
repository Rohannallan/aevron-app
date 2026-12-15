-- Source loop on a thread: screening, stance toward the question, and clipped passages.

ALTER TABLE public.thread_memberships
  ADD COLUMN IF NOT EXISTS evidence_status text NOT NULL DEFAULT 'in',
  ADD COLUMN IF NOT EXISTS evidence_reason text,
  ADD COLUMN IF NOT EXISTS question_stance text,
  ADD COLUMN IF NOT EXISTS quote text,
  ADD COLUMN IF NOT EXISTS source_idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL;

ALTER TABLE public.thread_memberships
  DROP CONSTRAINT IF EXISTS thread_memberships_evidence_status_check;
ALTER TABLE public.thread_memberships
  ADD CONSTRAINT thread_memberships_evidence_status_check
  CHECK (evidence_status IN ('candidate', 'in', 'out'));

ALTER TABLE public.thread_memberships
  DROP CONSTRAINT IF EXISTS thread_memberships_question_stance_check;
ALTER TABLE public.thread_memberships
  ADD CONSTRAINT thread_memberships_question_stance_check
  CHECK (
    question_stance IS NULL OR question_stance IN (
      'supports', 'tests', 'contradicts', 'mentions'
    )
  );
