import type { LatestProgressionSnapshot } from '@/lib/data/fetch-validator-output'

export type ProgressionMapLike =
  | Map<string, LatestProgressionSnapshot>
  | Record<string, LatestProgressionSnapshot>
  | null
  | undefined

/** Revive progressions after RSC serialization (Map → plain object). */
export function asProgressionMap(
  value: ProgressionMapLike
): Map<string, LatestProgressionSnapshot> {
  if (!value) return new Map()
  if (value instanceof Map) return value
  return new Map(Object.entries(value))
}

/** Serialize for RSC / JSON-safe payloads. */
export function progressionMapToRecord(
  map: Map<string, LatestProgressionSnapshot>
): Record<string, LatestProgressionSnapshot> {
  return Object.fromEntries(map.entries())
}
