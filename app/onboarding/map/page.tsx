'use client'

import { useRouter } from 'next/navigation'
import DemoGraph from '@/app/components/demo/DemoGraph'

export default function OnboardingMapPage() {
  const router = useRouter()

  return <DemoGraph onStart={() => router.push('/onboarding/welcome')} />
}
