import type { CapabilityContext, CapabilityModuleResult } from '../types'

export function runFootballCapability(ctx: CapabilityContext): CapabilityModuleResult {
  const promptBlock = [
    'CAPABILITY MODULE — football_coaching (peer to finance)',
    'OBJECT CHECK: Analysis must name the thinker\'s team/unit/session/match from the capture or graph — not a generic elite-club lecture.',
    'PATTERN vs NOISE: Separate one-match results from multi-match / multi-session recurring patterns before prescribing.',
    'LOAD vs TACTICS: Do not collapse fitness/load issues into pure tactical blame (or vice versa) without evidence in their captures.',
    'SELECTION REALITY: Ideal XI ≠ available XI; respect constraints already in the graph.',
    'FORBIDDEN: Invented sports-science citations, GPS norms, or psych inventories from memory.',
    'FALSIFIER: Name the next session observation or match clip that would confirm or kill the read.',
    `Agent ${ctx.pipelineAgent}: produce coaching-native output (session call, selection stress-test, drill plan, etc.) — not startup validation theatre.`,
  ].join('\n')

  return {
    moduleId: 'football_coaching',
    promptBlock,
    artifacts: { football_gates: true },
  }
}
