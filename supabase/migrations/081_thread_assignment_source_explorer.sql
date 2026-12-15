-- Phase 7: Explorer-originated thread contributions (silence synthesis)
ALTER TABLE thread_memberships
  DROP CONSTRAINT IF EXISTS thread_memberships_assignment_source_check;

ALTER TABLE thread_memberships
  ADD CONSTRAINT thread_memberships_assignment_source_check
  CHECK (assignment_source IN (
    'classifier',
    'override',
    'new_thread',
    'batch',
    'inherited',
    'explorer'
  ));
