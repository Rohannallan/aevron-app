-- Versioned thread synthesis history (P3). Latest also mirrored on threads.*.

CREATE TABLE IF NOT EXISTS public.thread_syntheses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resolved_fronts text[] NOT NULL DEFAULT '{}',
  open_tensions text[] NOT NULL DEFAULT '{}',
  live_question text NOT NULL,
  trigger_idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  capture_count int NOT NULL DEFAULT 0,
  is_latest boolean NOT NULL DEFAULT true,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT thread_syntheses_live_question_length CHECK (char_length(live_question) >= 1 AND char_length(live_question) <= 500)
);

CREATE INDEX IF NOT EXISTS thread_syntheses_thread_latest_idx
  ON public.thread_syntheses(thread_id, is_latest, created_at DESC);

CREATE INDEX IF NOT EXISTS thread_syntheses_user_id_idx
  ON public.thread_syntheses(user_id);

ALTER TABLE public.thread_syntheses ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users can view their own thread syntheses"
    ON public.thread_syntheses FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own thread syntheses"
    ON public.thread_syntheses FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

NOTIFY pgrst, 'reload schema';
