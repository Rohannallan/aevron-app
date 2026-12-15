import { getCronSecret } from '@/lib/agents/cron-auth'

export type CronBatchParams = {
  limit: number
  offset: number
  chain: boolean
  userId?: string
  edgeOffset: number
  edgeLimit: number
  ideaOffset: number
  ideaLimit: number
}

export type CronBatchMeta = {
  batch_limit: number
  batch_offset: number
  eligible_total: number
  batch_size: number
  has_more: boolean
  next_offset: number | null
  chained: boolean
  user_id?: string
  edge_offset?: number
  edge_limit?: number
  edge_total?: number
  has_more_edges?: boolean
  next_edge_offset?: number | null
  idea_offset?: number
  idea_limit?: number
  idea_total?: number
  has_more_ideas?: boolean
  next_idea_offset?: number | null
}

const DEFAULT_USER_BATCH_SIZE = 1
const MAX_USER_BATCH_SIZE = 5
const DEFAULT_EDGE_BATCH_SIZE = 2
const MAX_EDGE_BATCH_SIZE = 10
const DEFAULT_IDEA_BATCH_SIZE = 1
const MAX_IDEA_BATCH_SIZE = 3

function readBoundedInt(
  raw: string | undefined,
  fallback: number,
  max: number
): number {
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number.parseInt(raw.trim(), 10)
    if (Number.isFinite(n) && n >= 1) return Math.min(n, max)
  }
  return fallback
}

/** Users processed per cron HTTP invocation (override via AGENT_CRON_USER_BATCH_SIZE). */
export function getCronUserBatchSize(): number {
  return readBoundedInt(
    process.env.AGENT_CRON_USER_BATCH_SIZE,
    DEFAULT_USER_BATCH_SIZE,
    MAX_USER_BATCH_SIZE
  )
}

/** Connector edges scored per cron HTTP invocation (AGENT_CRON_EDGE_BATCH_SIZE). */
export function getCronEdgeBatchSize(): number {
  return readBoundedInt(
    process.env.AGENT_CRON_EDGE_BATCH_SIZE,
    DEFAULT_EDGE_BATCH_SIZE,
    MAX_EDGE_BATCH_SIZE
  )
}

/** Developer ideas processed per cron HTTP invocation (AGENT_CRON_IDEA_BATCH_SIZE). */
export function getCronIdeaBatchSize(): number {
  return readBoundedInt(
    process.env.AGENT_CRON_IDEA_BATCH_SIZE,
    DEFAULT_IDEA_BATCH_SIZE,
    MAX_IDEA_BATCH_SIZE
  )
}

export function parseCronBatchBody(body: unknown): CronBatchParams {
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const defaultLimit = getCronUserBatchSize()

  let limit = defaultLimit
  let offset = 0
  let chain = true
  let userId: string | undefined
  let edgeOffset = 0
  let edgeLimit = getCronEdgeBatchSize()
  let ideaOffset = 0
  let ideaLimit = getCronIdeaBatchSize()

  if (typeof o.limit === 'number' && Number.isFinite(o.limit) && o.limit >= 1) {
    limit = Math.min(Math.floor(o.limit), MAX_USER_BATCH_SIZE)
  }
  if (typeof o.offset === 'number' && Number.isFinite(o.offset) && o.offset >= 0) {
    offset = Math.floor(o.offset)
  }
  if (o.chain === false) chain = false
  if (typeof o.user_id === 'string' && o.user_id.trim()) userId = o.user_id.trim()
  if (typeof o.edge_offset === 'number' && Number.isFinite(o.edge_offset) && o.edge_offset >= 0) {
    edgeOffset = Math.floor(o.edge_offset)
  }
  if (typeof o.edge_limit === 'number' && Number.isFinite(o.edge_limit) && o.edge_limit >= 1) {
    edgeLimit = Math.min(Math.floor(o.edge_limit), MAX_EDGE_BATCH_SIZE)
  }
  if (typeof o.idea_offset === 'number' && Number.isFinite(o.idea_offset) && o.idea_offset >= 0) {
    ideaOffset = Math.floor(o.idea_offset)
  }
  if (typeof o.idea_limit === 'number' && Number.isFinite(o.idea_limit) && o.idea_limit >= 1) {
    ideaLimit = Math.min(Math.floor(o.idea_limit), MAX_IDEA_BATCH_SIZE)
  }

  return {
    limit,
    offset,
    chain,
    userId,
    edgeOffset,
    edgeLimit,
    ideaOffset,
    ideaLimit,
  }
}

export function buildCronBatchMeta(
  params: CronBatchParams,
  eligibleTotal: number,
  batchSize: number,
  chained: boolean
): CronBatchMeta {
  const hasMore = params.offset + batchSize < eligibleTotal
  return {
    batch_limit: params.limit,
    batch_offset: params.offset,
    eligible_total: eligibleTotal,
    batch_size: batchSize,
    has_more: hasMore,
    next_offset: hasMore ? params.offset + batchSize : null,
    chained,
  }
}

export type CronChainPayload = {
  offset?: number
  limit?: number
  chain?: boolean
  user_id?: string
  edge_offset?: number
  edge_limit?: number
  idea_offset?: number
  idea_limit?: number
}

/** Fire-and-forget next batch so Vercel stays under FUNCTION_INVOCATION_TIMEOUT. */
export function chainCronBatch(
  path: '/api/agents/connector' | '/api/agents/developer',
  payload: CronChainPayload
): void {
  const secret = getCronSecret()
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, '')
  if (!secret || !appUrl) {
    console.error('[cron-batch] skip chain: missing CRON_SECRET or NEXT_PUBLIC_APP_URL')
    return
  }

  void fetch(`${appUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-cron-secret': secret,
    },
    body: JSON.stringify({ ...payload, chain: payload.chain ?? true }),
  }).catch((e) => console.error(`[cron-batch] chain ${path} failed:`, e))
}
