import { isLayerTokenShape } from '@/lib/layer/token'

export const LAYER_PATHS = {
  mcp: '/api/layer/mcp',
  connector: '/api/layer/v1',
  openapi: '/api/layer/v1/openapi',
  plugin: '/layer/embed',
  search: '/api/layer/v1/search',
  profile: '/api/layer/v1/profile',
  save: '/api/layer/v1/captures',
} as const

export type PluginCommand =
  | { type: 'connect'; token: string }
  | { type: 'query'; query: string }
  | { type: 'save'; text: string }

/** Messages a host page may send into the embed. Anything else is ignored. */
export function readPluginCommand(data: unknown): PluginCommand | null {
  if (!data || typeof data !== 'object') return null
  const record = data as Record<string, unknown>
  if (record.type === 'aevron:connect' && typeof record.token === 'string' && isLayerTokenShape(record.token)) {
    return { type: 'connect', token: record.token }
  }
  if (record.type === 'aevron:query' && typeof record.query === 'string') {
    const query = record.query.trim()
    if (query.length === 0) return null
    return { type: 'query', query }
  }
  if (record.type === 'aevron:save' && typeof record.text === 'string') {
    const text = record.text.trim()
    if (text.length === 0) return null
    return { type: 'save', text }
  }
  return null
}

export type PluginNotice =
  | { type: 'aevron:ready' }
  | { type: 'aevron:connected' }
  | { type: 'aevron:resize'; height: number }
  | { type: 'aevron:saved'; id: string }
  | { type: 'aevron:error'; message: string }

/** Notices the embed may send its parent. The corpus is not one of them. */
export function pluginNotice(notice: PluginNotice): PluginNotice {
  return notice
}
