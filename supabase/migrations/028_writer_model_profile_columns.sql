-- Writer Model Agent: cognitive profile storage on user_profiles

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS cognitive_map jsonb DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS thought_evolution jsonb DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cognitive_map_updated_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS linguistic_profile jsonb DEFAULT NULL;

COMMENT ON COLUMN public.user_profiles.cognitive_map IS
  'Writer cognitive profile synthesised by writer-model-synthesiser (Pass 1).';

COMMENT ON COLUMN public.user_profiles.thought_evolution IS
  'Temporal thought-shift history from writer-model-synthesiser (Pass 2). Collection only — not injected into agents yet.';

COMMENT ON COLUMN public.user_profiles.cognitive_map_updated_at IS
  'When cognitive_map was last successfully updated. Used for freshness gating.';

COMMENT ON COLUMN public.user_profiles.linguistic_profile IS
  'Weekly linguistic extraction output from linguistic-extractor. Kept separate from cognitive_map.';
