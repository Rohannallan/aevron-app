import { createHash } from 'node:crypto'

/** Deterministic id for an SSR payload so client effects stay pure and re-sync when data changes. */
export function coreSnapshotHash(value: unknown): string {
  return createHash('sha1').update(JSON.stringify(value)).digest('hex')
}
