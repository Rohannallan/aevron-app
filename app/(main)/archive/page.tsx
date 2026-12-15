import { redirect } from 'next/navigation'
import { getUser } from '@/lib/auth/get-user'
import ArchivePageClient from './_components/ArchivePageClient'

export default async function ArchivePage() {
  const user = await getUser()
  if (!user) redirect('/login')

  return <ArchivePageClient userId={user.id} />
}
