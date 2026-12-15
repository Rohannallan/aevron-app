-- Realtime for dashboard updates when ideas finish processing or developments land.
ALTER TABLE public.ideas REPLICA IDENTITY FULL;
ALTER TABLE public.developments REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ideas'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ideas;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'developments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.developments;
  END IF;
END $$;
