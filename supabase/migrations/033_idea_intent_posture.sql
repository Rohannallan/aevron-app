-- Orchestrator pipeline: intent and posture on ideas

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS idea_intent text
    CHECK (idea_intent IN ('generative', 'reflective', 'observational')),
  ADD COLUMN IF NOT EXISTS posture text
    CHECK (posture IN ('open', 'closed', 'seeking'));
