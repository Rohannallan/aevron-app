import { redirect } from 'next/navigation'
import { getUser } from '@/lib/auth/get-user'
import SettingsPageClient from './_components/SettingsPageClient'

export default async function SettingsPage() {
  const user = await getUser()
  if (!user) redirect('/login')

  return <SettingsPageClient />
}
