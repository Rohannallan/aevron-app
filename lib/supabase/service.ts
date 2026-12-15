import { createClient } from '@supabase/supabase-js'

/** Service-role client for capture/agent pipelines (bypasses RLS). */
export function createServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}
