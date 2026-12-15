/** Postgres SQLSTATE for Explorer business conflicts. Not retryable. */
export const EXPLORER_CONFLICT_SQLSTATE = 'P0001'
const LEGACY_SERIALIZATION_SQLSTATE = '40001'

export function isExplorerConflictCode(code: string | undefined | null): boolean {
  return code === EXPLORER_CONFLICT_SQLSTATE || code === LEGACY_SERIALIZATION_SQLSTATE
}

export function explorerErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined
  const code = (error as { code: unknown }).code
  return typeof code === 'string' ? code : undefined
}
