/**
 * Threads research model (Option C) feature flags.
 *
 * Testing policy: phase scripts and CI must never call Anthropic. Keep
 * THREADS_RESEARCH_LLM_ENABLED unset or 0 in tests; generation uses
 * heuristics + graph claims only until explicitly enabled in production.
 */

/** Read at request/runtime — avoids build-time inlining when Vercel marks vars Sensitive. */
function envTruthy(key: string): boolean {
  const v = process.env[key as keyof NodeJS.ProcessEnv]?.trim().toLowerCase()
  return v === '1' || v === 'true' || v === 'yes'
}

/** User-facing research thread UI + data model (working question, etc.). */
export function isThreadsResearchModelEnabled(): boolean {
  return envTruthy('THREADS_RESEARCH_MODEL_V1')
}

/**
 * Allow Sonnet calls for entailed C / subproblem generation.
 * Default off — heuristic + graph paths only.
 */
export function isThreadsResearchLlmEnabled(): boolean {
  return (
    isThreadsResearchModelEnabled() && envTruthy('THREADS_RESEARCH_LLM_ENABLED')
  )
}
