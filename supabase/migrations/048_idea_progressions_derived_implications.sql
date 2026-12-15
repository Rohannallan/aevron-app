-- Implication Engine: store derived logical implications on idea_progressions

ALTER TABLE public.idea_progressions
  ADD COLUMN IF NOT EXISTS derived_implications jsonb;

CREATE INDEX IF NOT EXISTS idea_progressions_implication_lookup_idx
  ON public.idea_progressions (idea_id, agent_type)
  WHERE agent_type = 'implication';
