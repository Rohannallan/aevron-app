import {
  classifyCaptureSemantic,
  type CaptureSemanticState,
} from '@/lib/capture/capture-semantic-classifier'

/** Review-panel / file-confirm user choice before mint. */
export type CaptureRouteIntent = 'explore' | 'capture'

/**
 * Resolve output_agent_gate for a confirm mint.
 * - explore → force EXPLORER
 * - capture → run capture-flow; EXPLORER coerced to SILENT (user declined session)
 */
export async function resolveGateForRouteIntent(args: {
  text: string
  routeIntent?: CaptureRouteIntent | null
}): Promise<CaptureSemanticState> {
  if (args.routeIntent === 'explore') return 'EXPLORER'

  const semantic = await classifyCaptureSemantic(args.text)
  if (semantic.state === 'EXPLORER') return 'SILENT'
  return semantic.state
}
