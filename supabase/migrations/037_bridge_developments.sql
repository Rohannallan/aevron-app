-- Meridian (Agent 3B): bridge developments for held reflective ideas

CREATE TABLE IF NOT EXISTS public.bridge_developments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id             uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  user_id             uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  posture             text NOT NULL CHECK (posture IN ('closed', 'seeking')),
  path                text CHECK (path IN ('develop', 'explore')),
  generic_development text,
  rational_thread     text,
  whats_underneath    text,
  explorer_bridge     jsonb,
  graph_refs          uuid[],
  triggered_by        text CHECK (triggered_by IN ('user_develop', 'user_explore')),
  generated_at        timestamptz NOT NULL DEFAULT now(),
  version_number      integer NOT NULL DEFAULT 1,
  is_latest           boolean NOT NULL DEFAULT true
);

ALTER TABLE public.bridge_developments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users see own bridge developments" ON public.bridge_developments;
CREATE POLICY "Users see own bridge developments"
  ON public.bridge_developments FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "System can insert bridge developments" ON public.bridge_developments;
CREATE POLICY "System can insert bridge developments"
  ON public.bridge_developments FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "System can update bridge developments" ON public.bridge_developments;
CREATE POLICY "System can update bridge developments"
  ON public.bridge_developments FOR UPDATE
  USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_bridge_developments_latest
  ON public.bridge_developments (idea_id, is_latest)
  WHERE is_latest = true;

CREATE INDEX IF NOT EXISTS idx_bridge_developments_user
  ON public.bridge_developments (user_id);
