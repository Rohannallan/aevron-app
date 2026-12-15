import { redirect } from 'next/navigation'
import MainAppHydrator from '@/components/MainAppHydrator'
import { getUser } from '@/lib/auth/get-user'
import { getBootstrapShellForLayout } from '@/lib/data/cached-bootstrap-shell'
import { shellToAppBootstrap } from '@/lib/data/bootstrap-shell'
import { coreSnapshotHash } from '@/lib/data/core-snapshot-hash'
import { createClient } from '@/lib/supabase/server'

// Server Actions inherit route segment config. Form/file capture after()/waitUntil
// needs this — cannot export maxDuration from "use server" action files.
export const maxDuration = 300

export default async function MainAppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser()
  if (!user) redirect('/login')

  const supabase = process.env.SUPABASE_SERVICE_ROLE_KEY ? null : await createClient()
  const shell = await getBootstrapShellForLayout(user.id, supabase ?? undefined)
  const initialApp = shellToAppBootstrap(shell)
  const snapshotAt = coreSnapshotHash(shell)

  return (
    <MainAppHydrator
      userId={user.id}
      userEmail={user?.email ?? ''}
      shell={shell}
      initialApp={initialApp}
      snapshotAt={snapshotAt}
    >
      {children}
    </MainAppHydrator>
  )
}
