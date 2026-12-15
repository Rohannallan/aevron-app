-- Ensure capture pipeline (service role) and authenticated clients can match centroids.
GRANT EXECUTE ON FUNCTION public.match_thread_centroids(vector, uuid, int, float)
  TO authenticated, service_role;
