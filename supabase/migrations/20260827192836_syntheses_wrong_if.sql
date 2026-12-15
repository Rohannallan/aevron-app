-- Kill condition for a synthesis thesis (C). Null on historical rows.
ALTER TABLE public.syntheses
  ADD COLUMN IF NOT EXISTS wrong_if text;

COMMENT ON COLUMN public.syntheses.wrong_if IS
  'Concrete falsifier for hidden_thesis. Null if the model could not name one or language-reject dropped it.';
