'use client'

import { useState } from 'react'
import { colors } from '@/lib/design-tokens'
import { FONT } from './constants'
import './home-layout.css'
import HomeNeuralBackground from './HomeNeuralBackground'
import HomeNav from './HomeNav'
import Hero from './Hero'
import WhatAevronIs from './WhatAevronIs'
import SynthesisDemo from './SynthesisDemo'
import BuildingToward from './BuildingToward'
import TrustSection from './TrustSection'
import ShiftStatement from './ShiftStatement'
import ClosingCta from './ClosingCta'
import ReturningUserInterstitial, {
  readMarketingStayDismissed,
} from './ReturningUserInterstitial'

/** aevron.co marketing home page. */
export default function HomePage({
  appEntryHref,
  signInHref,
  hasSession,
  appRedirectHref,
  displayName,
}: {
  appEntryHref: string
  signInHref: string
  hasSession: boolean
  appRedirectHref: string
  displayName?: string | null
}) {
  const [marketingUnlocked, setMarketingUnlocked] = useState(
    () => !hasSession || readMarketingStayDismissed()
  )

  const showInterstitial = hasSession && !marketingUnlocked

  return (
    <main
      className="home-page"
      style={{
        position: 'relative',
        minHeight: '100vh',
        width: '100%',
        background: showInterstitial ? '#07051A' : 'transparent',
        color: colors.foreground,
        fontFamily: FONT.inter,
        overflowX: 'hidden',
      }}
    >
      {showInterstitial ? (
        <ReturningUserInterstitial
          hasSession={hasSession}
          redirectHref={appRedirectHref}
          displayName={displayName}
          onDismiss={() => setMarketingUnlocked(true)}
        />
      ) : (
        <>
          <HomeNeuralBackground />

          <div className="home-foreground">
            <HomeNav
              appEntryHref={appEntryHref}
              signInHref={signInHref}
              hasSession={hasSession}
            />
            <Hero appEntryHref={appEntryHref} />
            <WhatAevronIs />
            <SynthesisDemo />
            <BuildingToward />
            <TrustSection />
            <ShiftStatement />
            <ClosingCta appEntryHref={appEntryHref} />
          </div>
        </>
      )}
    </main>
  )
}
