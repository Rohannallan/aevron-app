/** Shared thread-membership predicates for graph nodes/edges. */

export function isSameThread(
  sourceThreadId: string | null | undefined,
  targetThreadId: string | null | undefined
): boolean {
  return (
    sourceThreadId != null &&
    targetThreadId != null &&
    sourceThreadId === targetThreadId
  )
}

export function isInThreadContradiction(edge: {
  contradiction: boolean
  source_thread_id: string | null
  target_thread_id: string | null
}): boolean {
  return edge.contradiction && isSameThread(edge.source_thread_id, edge.target_thread_id)
}

export function isCrossThreadContradiction(edge: {
  contradiction: boolean
  source_thread_id: string | null
  target_thread_id: string | null
}): boolean {
  return edge.contradiction && !isSameThread(edge.source_thread_id, edge.target_thread_id)
}
