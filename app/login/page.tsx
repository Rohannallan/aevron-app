import { cookies } from 'next/headers'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import LoginForm from '@/app/login/LoginForm'
import {
  DISPLAY_NAME_COOKIE,
  fetchDisplayName,
  isUsableDisplayName,
} from '@/lib/user/display-name'
import { nameFromDisplayNameCookie } from '@/lib/utils/returning-user'

export default async function LoginPage() {
  const cookieStore = await cookies()
  const cookieName = nameFromDisplayNameCookie(
    cookieStore.get(DISPLAY_NAME_COOKIE)?.value ?? null
  )

  let initialName: string | null = cookieName

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (user) {
    const profileName = await fetchDisplayName(supabase, user.id)
    if (isUsableDisplayName(profileName)) {
      initialName = profileName
    }
  }

  return (
    <Suspense>
      <LoginForm initialName={initialName} />
    </Suspense>
  )
}
