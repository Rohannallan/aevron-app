export type Position = { x: number; y: number }
export type Camera = Position & { ratio: number; angle: number }
export type LayoutItem = Position & { key: string; version: number; ratio: number | null; angle: number | null; updated_at: string }
export type LayoutSnapshot = { epoch: number; items: LayoutItem[] }
export type LayoutWrite = { epoch: number; key: string; version: number; x: number; y: number; ratio?: number; angle?: number }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function validLayoutWrite(value: unknown): value is LayoutWrite {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  if (Object.keys(v).some(k => !['epoch', 'key', 'version', 'x', 'y', 'ratio', 'angle'].includes(k))) return false
  if (typeof v.key !== 'string' || (v.key !== 'camera' && !uuid.test(v.key))) return false
  if (!Number.isSafeInteger(v.epoch) || Number(v.epoch) < 0 || !Number.isSafeInteger(v.version) || Number(v.version) < 0) return false
  if (![v.x, v.y].every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e7)) return false
  return v.key === 'camera'
    ? typeof v.ratio === 'number' && Number.isFinite(v.ratio) && v.ratio >= 0.2 && v.ratio <= 20 && typeof v.angle === 'number' && Number.isFinite(v.angle) && Math.abs(v.angle) <= 100
    : v.ratio === undefined && v.angle === undefined
}
