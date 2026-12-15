import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

/** Deduped per RSC request — safe to call from root layout and page components. */
export const getUser = cache(async () => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user
})
