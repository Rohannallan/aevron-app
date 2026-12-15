import { sanitizeClaimInsight } from '@/lib/claims'

/** Convert proof for `/onboarding`: a new thought C, not a mind map. */
export const ONBOARDING_DEMO_CLAIM = {
  textA: 'I will not ship until the argument is airtight.',
  textB: 'They need a working version on Tuesday.',
  claim: 'Tuesday and airtight cannot both be the release gate.',
  wrongIf: 'Tuesday only needs a sketch',
} as const

export function onboardingDemoClaimPassesLanguage(): boolean {
  return (
    sanitizeClaimInsight(
      ONBOARDING_DEMO_CLAIM.claim,
      ONBOARDING_DEMO_CLAIM.textA,
      ONBOARDING_DEMO_CLAIM.textB
    ) === ONBOARDING_DEMO_CLAIM.claim &&
    sanitizeClaimInsight(
      ONBOARDING_DEMO_CLAIM.wrongIf,
      ONBOARDING_DEMO_CLAIM.textA,
      ONBOARDING_DEMO_CLAIM.textB
    ) === ONBOARDING_DEMO_CLAIM.wrongIf
  )
}
