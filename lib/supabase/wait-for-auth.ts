import type { SupabaseClient, User } from '@supabase/supabase-js'

/** Wait until the browser client has a session (avoids RLS-empty bootstrap on first paint). */
export async function waitForAuthenticatedUser(
  supabase: SupabaseClient,
  expectedUserId?: string,
  timeoutMs = 10_000
): Promise<User | null> {
  const matches = (user: User | null | undefined) =>
    !!user && (!expectedUserId || user.id === expectedUserId)

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (matches(user)) return user!

  return new Promise(resolve => {
    const timer = setTimeout(() => {
      sub.unsubscribe()
      void supabase.auth.getUser().then(({ data: { user: lateUser } }) => {
        resolve(matches(lateUser) ? lateUser! : null)
      })
    }, timeoutMs)

    const {
      data: { subscription: sub },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const sessionUser = session?.user
      if (!matches(sessionUser)) return
      clearTimeout(timer)
      sub.unsubscribe()
      resolve(sessionUser!)
    })
  })
}
