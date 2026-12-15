'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { shouldShowSidebar } from '@/app/dashboard/_components/Sidebar'

type Props = {
  children: ReactNode
}

function isGraphRoute(pathname: string): boolean {
  return pathname === '/graph' || pathname.startsWith('/graph/')
}

export default function MainContentShell({ children }: Props) {
  const pathname = usePathname()

  if (!shouldShowSidebar(pathname)) {
    return <>{children}</>
  }

  if (isGraphRoute(pathname)) {
    return <>{children}</>
  }

  return (
    <div
      className="dashboard-main"
      style={{
        marginLeft: 220,
        width: 'calc(100% - 220px)',
        paddingTop: 57,
        minHeight: '100vh',
      }}
    >
      {children}
    </div>
  )
}
