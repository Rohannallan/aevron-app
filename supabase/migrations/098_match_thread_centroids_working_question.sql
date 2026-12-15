-- Extend thread centroid match RPC with working_question (research model).
-- Postgres cannot change RETURNS TABLE shape via CREATE OR REPLACE alone.
DROP FUNCTION IF EXISTS public.match_thread_centroids(vector, uuid, integer, double precision);

CREATE FUNCTION public.match_thread_centroids(
  query_embedding vector(1536),
  match_user_id uuid,
  match_count int DEFAULT 5,
  min_similarity float DEFAULT 0.1
)
RETURNS TABLE (
  id uuid,
  title text,
  similarity float,
  domain_terms text[],
  live_question text,
  working_question text,
  open_tensions text[],
  capture_count int,
  status text,
  last_activity_at timestamptz
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    t.id,
    t.title,
    1 - (t.centroid <=> query_embedding) AS similarity,
    t.domain_terms,
    t.live_question,
    t.working_question,
    t.open_tensions,
    t.capture_count,
    t.status,
    t.last_activity_at
  FROM public.threads t
  WHERE t.user_id = match_user_id
    AND t.centroid IS NOT NULL
    AND t.status IN ('active', 'quiet')
    AND 1 - (t.centroid <=> query_embedding) > min_similarity
  ORDER BY t.centroid <=> query_embedding
  LIMIT match_count;
$$;

GRANT EXECUTE ON FUNCTION public.match_thread_centroids(vector, uuid, int, double precision)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
