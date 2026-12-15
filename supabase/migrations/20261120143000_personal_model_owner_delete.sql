-- Let a signed-in person delete the private model Aevron built about them.
-- SELECT/INSERT policies stay. These DELETE policies are owner-only.
-- Captures, threads, and the corpus map are not covered here.

DROP POLICY IF EXISTS "Users delete own cognitive map history" ON public.cognitive_map_history;
CREATE POLICY "Users delete own cognitive map history"
  ON public.cognitive_map_history
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own behavioral events" ON public.behavioral_events;
CREATE POLICY "Users delete own behavioral events"
  ON public.behavioral_events
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own connection agency events" ON public.connection_agency_events;
CREATE POLICY "Users delete own connection agency events"
  ON public.connection_agency_events
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own agent output feedback" ON public.agent_output_feedback;
CREATE POLICY "Users delete own agent output feedback"
  ON public.agent_output_feedback
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own capture corrections" ON public.capture_orchestrator_corrections;
CREATE POLICY "Users delete own capture corrections"
  ON public.capture_orchestrator_corrections
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own notifications" ON public.notifications;
CREATE POLICY "Users delete own notifications"
  ON public.notifications
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT DELETE ON public.cognitive_map_history TO authenticated;
GRANT DELETE ON public.behavioral_events TO authenticated;
GRANT DELETE ON public.connection_agency_events TO authenticated;
GRANT DELETE ON public.agent_output_feedback TO authenticated;
GRANT DELETE ON public.capture_orchestrator_corrections TO authenticated;
GRANT DELETE ON public.notifications TO authenticated;
