import type {
  DecomposerCaseType,
  DecomposerPreviewResult,
  PotentialBucket,
} from '@/app/agents/decomposer'
import type { CaptureRouteIntent } from '@/lib/capture/resolve-confirm-gate'

export type { DecomposerCaseType, DecomposerPreviewResult, PotentialBucket }
export type { CaptureRouteIntent }

export type FileCaptureConfirmItem = {
  content: string
  decomposition_order: number
  dimension_label?: string
  potential_bucket: PotentialBucket
  /** Default capture — Explore forces EXPLORER gate + session (Mode A: first only). */
  routeIntent?: CaptureRouteIntent
}

export type FileCaptureConfirmInput = {
  sourceText: string
  caseType: DecomposerCaseType
  parentSummary?: string
  projectName?: string
  idea_domain: string
  domain_field: string
  items: FileCaptureConfirmItem[]
  /** Phase 1c: optional live Explorer reply after mint. Absent = today's always-mint path. */
  accompanyingMessage?: string
  /** Parent-child: Explore vs Capture for the parent idea (children always SILENT). */
  parentRouteIntent?: CaptureRouteIntent
}
