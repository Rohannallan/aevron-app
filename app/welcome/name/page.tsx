import NameForm from '@/app/welcome/name/NameForm'
import { resolveSafeNextRedirect } from '@/lib/user/display-name'

type Props = {
  searchParams?: Promise<{ next?: string | string[] }>
}

export default async function WelcomeNamePage({ searchParams }: Props) {
  const sp = searchParams ? await searchParams : {}
  const rawNext = Array.isArray(sp.next) ? sp.next[0] : sp.next
  const next = resolveSafeNextRedirect(rawNext)

  return <NameForm next={next} />
}
