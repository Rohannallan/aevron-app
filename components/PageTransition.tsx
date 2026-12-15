'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { motion, type Transition } from 'framer-motion'
import { motionTransition, variants } from '@/lib/animation-config'

type Props = {
  children: React.ReactNode
}

export default function PageTransition({ children }: Props) {
  const pathname = usePathname()
  const isHome = pathname === '/'
  const page = variants.page
  const [transition, setTransition] = useState<Transition>(page.transition)

  useEffect(() => {
    setTransition(motionTransition(page.transition))
  }, [page.transition])

  // Marketing home uses a viewport-fixed canvas; skip transform so position:fixed works.
  if (isHome) {
    return <div className="flex min-h-full flex-1 flex-col">{children}</div>
  }

  return (
    <motion.div
      initial={page.initial}
      animate={page.animate}
      exit={page.exit}
      transition={transition}
      className="flex min-h-full flex-1 flex-col"
    >
      {children}
    </motion.div>
  )
}
