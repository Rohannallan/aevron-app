-- Extend connection agency event actions for drag-to-connect (rewire / reparent).

ALTER TABLE public.connection_agency_events
  DROP CONSTRAINT IF EXISTS connection_agency_events_action_check;

ALTER TABLE public.connection_agency_events
  ADD CONSTRAINT connection_agency_events_action_check
  CHECK (action IN (
    'connection.helpful',
    'connection.dismiss',
    'connection.restore',
    'connection.form',
    'connection.pin',
    'connection.unpin',
    'connection.rewire',
    'connection.reparent'
  ));
