/**
 * Kill-switch for background output-agent sweeps (Developer cron / run-agents).
 *
 * Product: cron must not auto-develop connected ideas. Capture AUTO_OUTPUT and
 * post-Explorer orchestrate are the only automatic Tier-2 triggers. Per-idea
 * Develop / run-agent routes stay available.
 *
 * Set CAPTURE_OUTPUT_AGENT_CRON_ENABLED=true to re-enable legacy sweeps temporarily.
 */
export function isCaptureOutputAgentCronEnabled(): boolean {
  const raw = process.env.CAPTURE_OUTPUT_AGENT_CRON_ENABLED?.trim().toLowerCase()
  return raw === '1' || raw === 'true' || raw === 'yes'
}
