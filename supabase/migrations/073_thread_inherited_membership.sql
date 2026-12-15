-- Parent→child thread inheritance: children join the parent's thread by default.
ALTER TABLE public.thread_memberships
  DROP CONSTRAINT IF EXISTS thread_memberships_assignment_source_check;

ALTER TABLE public.thread_memberships
  ADD CONSTRAINT thread_memberships_assignment_source_check
  CHECK (assignment_source IN ('classifier', 'override', 'new_thread', 'batch', 'inherited'));
