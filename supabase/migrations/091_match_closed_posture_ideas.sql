-- Partial HNSW over closed-posture idea embeddings for Explorer prep
-- cross-thread contradiction pre-check (Phase 3b-ii).
-- Mirrors threads_centroid_hnsw_idx (069) + match_thread_centroids shape.

CREATE INDEX IF NOT EXISTS ideas_closed_posture_embedding_hnsw_idx
  ON public.ideas USING hnsw (embedding vector_cosine_ops)
  WHERE posture = 'closed'
    AND embedding IS NOT NULL
    AND deletion_scheduled_at IS NULL;

CREATE OR REPLACE FUNCTION public.match_closed_posture_ideas(
  query_embedding vector(1536),
  match_user_id uuid,
  match_count int DEFAULT 3,
  min_similarity float DEFAULT 0.78,
  exclude_idea_ids uuid[] DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  raw_content text,
  similarity float,
  posture text,
  themes text[]
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    i.id,
    i.raw_content,
    1 - (i.embedding <=> query_embedding) AS similarity,
    i.posture,
    i.themes
  FROM public.ideas i
  WHERE
    i.user_id = match_user_id
    AND i.posture = 'closed'
    AND i.embedding IS NOT NULL
    AND i.deletion_scheduled_at IS NULL
    AND (
      exclude_idea_ids IS NULL
      OR cardinality(exclude_idea_ids) = 0
      OR NOT (i.id = ANY (exclude_idea_ids))
    )
    AND 1 - (i.embedding <=> query_embedding) > min_similarity
  ORDER BY i.embedding <=> query_embedding
  LIMIT match_count;
$$;

GRANT EXECUTE ON FUNCTION public.match_closed_posture_ideas(vector, uuid, int, float, uuid[])
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
