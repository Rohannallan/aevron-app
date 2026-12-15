'use client'

import { LayoutGroup } from 'framer-motion'
import { usePathname } from 'next/navigation'
import Sidebar, {
  resolveActiveNav,
  shouldShowSidebar,
} from '@/app/(main)/dashboard/_components/Sidebar'

export default function PersistentSidebar() {
  const pathname = usePathname()

  if (!shouldShowSidebar(pathname)) return null

  return (
    <LayoutGroup id="app-sidebar">
      <Sidebar
        collectionsCount={0}
        activeNav={resolveActiveNav(pathname)}
        fadeChrome={pathname === '/exploration'}
      />
    </LayoutGroup>
  )
}
