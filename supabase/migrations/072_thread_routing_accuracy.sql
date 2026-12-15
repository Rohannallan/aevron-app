-- P4: routing outcome logging for default-accept accuracy gate

ALTER TABLE public.thread_routing_proposals
  ADD COLUMN IF NOT EXISTS outcome text
    CHECK (outcome IS NULL OR outcome IN (
      'accept', 'override', 'new_thread', 'dismiss', 'timeout_accept', 'expired'
    )),
  ADD COLUMN IF NOT EXISTS first_attempt_correct boolean,
  ADD COLUMN IF NOT EXISTS classifier_proposed_thread_id uuid
    REFERENCES public.threads(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.thread_routing_proposals.first_attempt_correct IS
  'True when thinker ratified the classifier first proposal (accept or timeout_accept of same thread/new_thread). False on override / redirected new_thread. Null when dismissed or expired without accept.';

NOTIFY pgrst, 'reload schema';
