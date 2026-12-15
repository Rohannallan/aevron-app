-- Phase 1 PM layer on continuity threads (individual account scope).
-- Applied via Supabase SQL editor / execute_sql — not `supabase db push`.
--
-- Status decision: threads.status ALREADY EXISTS with
--   CHECK (status IN ('active', 'quiet', 'archived'))
-- Do NOT add a second status column. ALTER the existing constraint to add
-- 'delivered'. Keep 'quiet' — it is operational (activity brief / spine),
-- distinct from delivery.

ALTER TABLE public.threads DROP CONSTRAINT IF EXISTS threads_status_check;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_status_check
  CHECK (status IN ('active', 'quiet', 'archived', 'delivered'));

ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal';

ALTER TABLE public.threads DROP CONSTRAINT IF EXISTS threads_priority_check;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_priority_check
  CHECK (priority IN ('high', 'normal', 'low'));

ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS target_date date;

-- Stage 4 opt-in declaration. Action items + target_date gated on this.
-- Priority and risk remain available pre-declaration.
ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS declared boolean NOT NULL DEFAULT false;

ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS declared_at timestamptz;

ALTER TABLE public.threads DROP CONSTRAINT IF EXISTS threads_target_date_requires_declared;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_target_date_requires_declared
  CHECK (target_date IS NULL OR declared = true);

CREATE TABLE IF NOT EXISTS public.thread_action_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL,
  is_done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT thread_action_items_content_length CHECK (
    char_length(content) >= 1 AND char_length(content) <= 500
  )
);

CREATE INDEX IF NOT EXISTS thread_action_items_thread_created_idx
  ON public.thread_action_items(thread_id, created_at ASC);

ALTER TABLE public.thread_action_items ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users manage own action items"
    ON public.thread_action_items
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

NOTIFY pgrst, 'reload schema';
