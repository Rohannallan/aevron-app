-- Realtime for automatic dashboard/graph updates when edges are inserted or rescored.
ALTER TABLE public.knowledge_graph_edges REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'knowledge_graph_edges'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.knowledge_graph_edges;
  END IF;
END $$;
