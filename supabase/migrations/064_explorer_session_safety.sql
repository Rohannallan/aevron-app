-- Safer Explorer session persistence: previews + message stream status + update policy

ALTER TABLE public.exploration_sessions
  ADD COLUMN IF NOT EXISTS last_message_preview text;

ALTER TABLE public.session_messages
  ADD COLUMN IF NOT EXISTS stream_status text NOT NULL DEFAULT 'complete';

ALTER TABLE public.session_messages
  DROP CONSTRAINT IF EXISTS session_messages_stream_status_check;

ALTER TABLE public.session_messages
  ADD CONSTRAINT session_messages_stream_status_check
  CHECK (stream_status IN ('streaming', 'partial', 'complete'));

DO $$ BEGIN
  CREATE POLICY "Users can update their own session messages"
    ON public.session_messages FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;
