/** Max capture pipelines kicked off in one import-approve request. */
export const MAX_IMPORT_PIPELINES_PER_APPROVE = 5

export type ImportApproveCandidate = {
  id: string
  potential_bucket: string | null
}

/**
 * Which approved candidates *may* run `runFormCapturePipeline`.
 * Import approve is capture-only and does not call this. Kept for the
 * historical cap tests and any later opt-in develop-now path.
 */
export function selectImportPipelineCandidateIds(
  candidates: ImportApproveCandidate[],
  requestedOrder: string[],
  limit = MAX_IMPORT_PIPELINES_PER_APPROVE
): Set<string> {
  const byId = new Map(candidates.map(c => [c.id, c]))
  const selected = new Set<string>()

  for (const id of requestedOrder) {
    if (selected.size >= limit) break
    if (byId.get(id)?.potential_bucket === 'high') selected.add(id)
  }

  if (selected.size < limit) {
    for (const candidate of candidates) {
      if (selected.size >= limit) break
      if (candidate.potential_bucket === 'high') selected.add(candidate.id)
    }
  }

  return selected
}
