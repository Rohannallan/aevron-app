-- First-class entities (@mentions) and idea↔membership links.
-- Enables deterministic "everything about X" without relying on cosine similarity.

CREATE TABLE IF NOT EXISTS public.entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  normalized_name text NOT NULL,
  entity_type text NOT NULL DEFAULT 'person'
    CHECK (entity_type IN ('person', 'org', 'source', 'theme', 'other')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, normalized_name, entity_type)
);

CREATE TABLE IF NOT EXISTS public.idea_entity_links (
  idea_id uuid NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (idea_id, entity_id)
);

CREATE INDEX IF NOT EXISTS entities_user_normalized_idx
  ON public.entities (user_id, normalized_name);

CREATE INDEX IF NOT EXISTS entities_user_name_prefix_idx
  ON public.entities (user_id, normalized_name text_pattern_ops);

CREATE INDEX IF NOT EXISTS idea_entity_links_entity_id_idx
  ON public.idea_entity_links (entity_id);

CREATE INDEX IF NOT EXISTS idea_entity_links_user_id_idx
  ON public.idea_entity_links (user_id);

CREATE INDEX IF NOT EXISTS idea_entity_links_idea_id_idx
  ON public.idea_entity_links (idea_id);

ALTER TABLE public.entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idea_entity_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users see own entities"
  ON public.entities FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own entities"
  ON public.entities FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own entities"
  ON public.entities FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users delete own entities"
  ON public.entities FOR DELETE
  USING (auth.uid() = user_id);

CREATE POLICY "Users see own idea entity links"
  ON public.idea_entity_links FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own idea entity links"
  ON public.idea_entity_links FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own idea entity links"
  ON public.idea_entity_links FOR DELETE
  USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
