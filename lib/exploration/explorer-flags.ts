/**
 * Explorer session flags (UI surfaces + research-engine behaviour).
 *
 * Every flag defaults ON — the behaviour is already live, so these are kill
 * switches: set the env var to 0/false/off to turn one off. Values are read at
 * call time so Vercel-sensitive vars are not inlined at build time on the
 * server. Client bundles only receive NEXT_PUBLIC_* values, so the flags read
 * from components reference a public alias statically.
 */

function envDisabled(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase()
  return normalized === '0' || normalized === 'false' || normalized === 'off'
}

function serverEnv(key: string): string | undefined {
  return process.env[key as keyof NodeJS.ProcessEnv]
}

/** Per-response "Response details" disclosure under the assistant chrome. */
export function isExplorerTurnDetailsEnabled(): boolean {
  return !envDisabled(
    process.env.NEXT_PUBLIC_EXPLORER_TURN_DETAILS ??
      serverEnv('EXPLORER_TURN_DETAILS') ??
      serverEnv('EXPLORER_TURN_DETAILS_UI')
  )
}

/** Source/scope-checked challenges + evidence re-check before reusing a carried tension. */
export function isExplorerEvidenceChallengesEnabled(): boolean {
  return !envDisabled(serverEnv('EXPLORER_EVIDENCE_CHALLENGES'))
}

/** Argument-role rerank inside retrieval. */
export function isExplorerArgumentRerankEnabled(): boolean {
  return !envDisabled(serverEnv('EXPLORER_ARGUMENT_RERANK'))
}

/** Tier 1/2 verification gate on floor-gated turns. */
export function isExplorerSelectiveVerificationEnabled(): boolean {
  return !envDisabled(serverEnv('EXPLORER_SELECTIVE_VERIFICATION'))
}

/** Durable extraction jobs rather than inline extraction.
 *  The inline waitUntil path has been removed; disabling this flag does not
 *  restore it. Session end still writes a job. Keep the switch so rollout
 *  monitoring can detect an explicit off without a second completion runtime. */
export function isExplorerDurableExtractionEnabled(): boolean {
  return !envDisabled(serverEnv('EXPLORER_DURABLE_EXTRACTION'))
}

/** Inquiry bottom sheet on the mobile session header. */
export function isExplorerMobileInquiryEnabled(): boolean {
  return !envDisabled(
    process.env.NEXT_PUBLIC_EXPLORER_MOBILE_INQUIRY ?? serverEnv('EXPLORER_MOBILE_INQUIRY')
  )
}
