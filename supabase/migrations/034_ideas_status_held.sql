-- Orchestrator pipeline: held status for reflective closed/seeking ideas

ALTER TABLE public.ideas
  DROP CONSTRAINT IF EXISTS ideas_status_check;

ALTER TABLE public.ideas
  ADD CONSTRAINT ideas_status_check
    CHECK (status IN (
      'raw', 'tagging', 'tagged',
      'connecting', 'connected',
      'developing', 'developed',
      'dormant',
      'held'
    ));
