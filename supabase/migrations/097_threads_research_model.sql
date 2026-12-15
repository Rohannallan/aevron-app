-- Threads research model (Option C) — schema foundation.
-- working_question, entailed claims, conjectures, subproblems, capture roles.
-- Additive only. live_question retained for legacy / transition.

ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS working_question text,
  ADD COLUMN IF NOT EXISTS working_question_source_idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS working_question_edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS pinned_conjecture_id uuid;

ALTER TABLE public.threads
  DROP CONSTRAINT IF EXISTS threads_working_question_length;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_working_question_length CHECK (
    working_question IS NULL OR char_length(working_question) <= 500
  );

CREATE TABLE IF NOT EXISTS public.thread_entailed_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  claim_text text NOT NULL,
  premise_idea_ids uuid[] NOT NULL DEFAULT '{}',
  falsifier text,
  reasoning text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'kept', 'killed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CONSTRAINT thread_entailed_claims_text_length CHECK (char_length(claim_text) <= 280)
);

CREATE INDEX IF NOT EXISTS thread_entailed_claims_thread_status_idx
  ON public.thread_entailed_claims(thread_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.thread_working_conjectures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entailed_claim_id uuid REFERENCES public.thread_entailed_claims(id) ON DELETE SET NULL,
  claim_text text NOT NULL,
  premise_idea_ids uuid[] NOT NULL DEFAULT '{}',
  falsifier text,
  pinned boolean NOT NULL DEFAULT false,
  kept_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT thread_working_conjectures_text_length CHECK (char_length(claim_text) <= 280)
);

CREATE INDEX IF NOT EXISTS thread_working_conjectures_thread_idx
  ON public.thread_working_conjectures(thread_id, kept_at DESC);

ALTER TABLE public.threads
  DROP CONSTRAINT IF EXISTS threads_pinned_conjecture_fk;
ALTER TABLE public.threads
  ADD CONSTRAINT threads_pinned_conjecture_fk
  FOREIGN KEY (pinned_conjecture_id)
  REFERENCES public.thread_working_conjectures(id)
  ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.thread_subproblems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  text text NOT NULL,
  capture_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by_capture_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  CONSTRAINT thread_subproblems_text_length CHECK (char_length(text) <= 280)
);

CREATE INDEX IF NOT EXISTS thread_subproblems_thread_open_idx
  ON public.thread_subproblems(thread_id, closed_at);

CREATE TABLE IF NOT EXISTS public.thread_closed_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  text text NOT NULL,
  closed_by_capture_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  closed_by_claim_id uuid REFERENCES public.thread_entailed_claims(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT thread_closed_items_text_length CHECK (char_length(text) <= 280)
);

ALTER TABLE public.thread_memberships
  ADD COLUMN IF NOT EXISTS capture_role text,
  ADD COLUMN IF NOT EXISTS literature_source text;

ALTER TABLE public.thread_memberships
  DROP CONSTRAINT IF EXISTS thread_memberships_capture_role_check;
ALTER TABLE public.thread_memberships
  ADD CONSTRAINT thread_memberships_capture_role_check
  CHECK (
    capture_role IS NULL OR capture_role IN (
      'support', 'test', 'literature', 'fragment', 'restates'
    )
  );

ALTER TABLE public.thread_entailed_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thread_working_conjectures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thread_subproblems ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thread_closed_items ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users manage own thread entailed claims"
    ON public.thread_entailed_claims
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users manage own thread working conjectures"
    ON public.thread_working_conjectures
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users manage own thread subproblems"
    ON public.thread_subproblems
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users manage own thread closed items"
    ON public.thread_closed_items
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

NOTIFY pgrst, 'reload schema';
