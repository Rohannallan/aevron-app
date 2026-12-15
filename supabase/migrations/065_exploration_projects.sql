-- Exploration projects: persistent containers for multi-session work threads

CREATE TABLE IF NOT EXISTS public.exploration_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  thesis text,
  summary text,
  open_questions text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'dormant', 'resolved')),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exploration_projects_title_length CHECK (char_length(title) <= 200),
  CONSTRAINT exploration_projects_thesis_length CHECK (thesis IS NULL OR char_length(thesis) <= 500),
  CONSTRAINT exploration_projects_summary_length CHECK (summary IS NULL OR char_length(summary) <= 2000)
);

ALTER TABLE public.exploration_sessions
  ADD COLUMN IF NOT EXISTS project_id uuid
    REFERENCES public.exploration_projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS exploration_projects_user_id_idx
  ON public.exploration_projects(user_id);

CREATE INDEX IF NOT EXISTS exploration_projects_user_status_idx
  ON public.exploration_projects(user_id, status, last_activity_at DESC);

CREATE INDEX IF NOT EXISTS exploration_sessions_project_id_idx
  ON public.exploration_sessions(project_id)
  WHERE project_id IS NOT NULL;

ALTER TABLE public.exploration_projects ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Users can view their own exploration projects"
    ON public.exploration_projects FOR SELECT
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can insert their own exploration projects"
    ON public.exploration_projects FOR INSERT
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can update their own exploration projects"
    ON public.exploration_projects FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE POLICY "Users can delete their own exploration projects"
    ON public.exploration_projects FOR DELETE
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE OR REPLACE FUNCTION public.update_exploration_projects_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_exploration_projects_updated_at ON public.exploration_projects;
CREATE TRIGGER set_exploration_projects_updated_at
  BEFORE UPDATE ON public.exploration_projects
  FOR EACH ROW EXECUTE FUNCTION public.update_exploration_projects_updated_at();
