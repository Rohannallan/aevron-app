import { getAnthropic } from '@/lib/anthropic/client'
import { isSemanticRepeatedResponse } from '@/lib/exploration/semantic-repetition'
import { assessChallenge, challengeSources, authorizeChallengeDelta, evidenceStillPresent } from '@/lib/exploration/challenge-eligibility'
import { loadIdeaProvenance } from '@/lib/exploration/evidence-provenance'
import { recordExplorerTurnDiagnostics } from '@/lib/exploration/turn-diagnostics'
import { TurnTrace } from '@/lib/exploration/turn-trace'
import {
  isExplorerEvidenceChallengesEnabled,
  isExplorerSelectiveVerificationEnabled,
} from '@/lib/exploration/explorer-flags'
import type Anthropic from '@anthropic-ai/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createHash } from 'crypto'
import type {
  CapturedWebSearchResult,
  ExplorationSession,
  Grounding,
  RetrievedIdea,
  SearchResult,
  SendMessageRequest,
  SessionGroundingOutcome,
  SessionMessage,
  SessionPositionBearingPrecheck,
  SessionState,
  SessionTension,
  StateDelta,
  TurnContext,
} from '@/app/agents/explorer-types'
import { getStaticThinkerProfile } from '@/app/agents/explorer-types'
import { persistState } from '@/app/agents/explorer-state'
import { serializeStaticContext } from '@/app/agents/explorer-context'
import { retrieveRelevantIdeas, serializeRetrievedIdeas, embedTurnMessage } from '@/app/agents/explorer-retrieval'
import {
  awaitMintedIdeaSimilarGrounding,
  logMintReplyTier1Grounding,
} from '@/lib/capture/tier1-grounding'
import {
  groundingOutcomeFromTier1,
  hydrateSessionPipelineFollowups,
  positionBearingPrecheckFromMatches,
  serializePipelineFollowups,
  stampTurnGroundingOutcome,
} from '@/lib/exploration/pipeline-reconciliation'
import { appendEvidenceTriageToTurnInstructions } from '@/lib/exploration/explorer-evidence-triage'
import {
  applyUnsourcedStatsDropOrLabel,
  buildUnsourcedStatsRewriteInstruction,
  findUnsourcedExternalStats,
  hadExternalResearchThisTurn,
} from '@/lib/exploration/unsourced-external-stats'
import { maybeWriteExplorerLiveFromRaceWon } from '@/lib/exploration/explorer-live-development'
import { waitUntil } from '@vercel/functions'
import { isPositionBearingClosed } from '@/lib/capture/position-bearing'
import { classifyCaptureForThreads } from '@/lib/threads/classify'
import {
  ideaIdsOnThreads,
  matchClosedPostureIdeas,
  proposedThreadId,
  serializeCrossThreadClosedMatches,
  serializeThreadCentroidPrecheck,
  threadIdForIdea,
  type ClosedPostureMatch,
} from '@/lib/threads/prep-grounding'
import { serializeSearchResults } from '@/app/agents/explorer-search'
import { evaluateResearchFloor } from '@/app/agents/explorer-research-floor'
import {
  getCachedClaim,
  setCachedClaim,
  formatCachedClaimInstruction,
} from '@/app/agents/explorer-claim-cache'
import {
  runTier1Check,
  runTier2Check,
  groundingFailed,
  retainVerifiedParagraphs,
  claimRecordsFromGate,
  formatVerificationFailureLine,
  type CapturedFetchPageEvidence,
  type Tier2Result,
  type Tier2Verdict,
} from '@/app/agents/explorer-verification-gate'
import { CALCULATE_TOOL, executeCalculateTool } from '@/lib/calc/tool'
import {
  FETCH_PAGE_TOOL,
  executeFetchPageTool,
} from '@/app/agents/explorer-fetch-page'
import {
  detectFinanceMode,
  financeModeForStance,
  isFinanceCodeOrMethodologyAsk,
  isFinanceResultListAsk,
  isFinanceNamedWatchlistAsk,
  extractNamedFinanceWatchlistEntities,
  fetchNamedWatchlistQuotes,
  formatNamedWatchlistQuoteEvidence,
  normalizeFinanceExchangeAliases,
  financeExchangeContextFromMessages,
  shouldForceFinanceRefresh,
  isFinanceLivePackFresh,
  buildExplorerFinancePhraseBlock,
  FINANCE_MULTI_PASS_TIMEOUT_MS,
  FINANCE_RESULTS_MULTI_PASS_TIMEOUT_MS,
  buildSharedFinanceHonestyBlocks,
  applyFinanceOutputGate,
  persistFinanceOutputGateRun,
  applyFinanceExplorerTokenFloor,
  parseFinanceLivePack,
  resolveFinanceLivePack,
  buildFinanceDeterministicHeader,
  stripFinanceHeaderFromUserText,
  resolveFinanceEntityClosest,
  formatFinanceEntityClarifyPrompt,
  financeAskWithEntityLock,
  financeEntityIsLocked,
  isDecisionAsk,
  buildFinanceThinPackShapeBlock,
  thinPackExplorerTokenCap,
  packChipSummary,
  type FinanceLivePack,
} from '@/lib/agents/finance-domain'
import { runSplitFinanceSearch } from '@/lib/agents/finance-domain/split-finance-search'
import { persistFinanceRetrievalRun } from '@/lib/agents/finance-domain/retrieval-run'
import { detectPatterns, serializePatternNotes } from '@/app/agents/explorer-patterns'
import {
  buildTurnStreamMeta,
  encodeTurnStreamMetaLine,
  encodeTurnStreamStatusLine,
  sanitizeTurnStreamText,
  stripTurnStreamMetaLine,
  TURN_KEEPALIVE_LINE,
  type TurnStreamStatus,
} from '@/lib/exploration/turn-stream'
import { fetchIdeaRetrievalStats, fetchIdeasWithContradictionEdges, type IdeaRetrievalStats } from '@/lib/exploration/idea-retrieval-stats'
import { enrichSignalsWithSurprises } from '@/lib/exploration/signal-surprise'
import { buildBeliefArcInjection } from '@/lib/exploration/belief-arc'
import { resolveUniversalContext } from '@/lib/exploration/universal-context/router'
import { serializeArgumentLedger } from '@/lib/exploration/argument-ledger'
import { loadRecentSessionMessages } from '@/lib/exploration/recent-messages'
import { VERIFICATION_UNAVAILABLE_MESSAGE } from '@/lib/exploration/visible-response'
import {
  isRepeatedResponse,
  permitsRepeatedResponse,
  repeatedPrefixState,
  REPETITION_RECOVERY_INSTRUCTION,
  REPETITION_RECOVERY_MESSAGE,
} from '@/lib/exploration/response-repetition'
import { buildQuotedSelectionInstruction } from '@/lib/exploration/quoted-reply'
import {
  beginTurnPersistence,
  finalizeTurnPersistence,
  partialTurnPersistence,
  runUnlockedTurnFollowup,
  type TurnPersistenceHandles,
} from '@/lib/exploration/turn-persistence'
import { fetchThinkerContext } from '@/lib/agents/cognitive-map-context'
import { classifyTurn } from '@/app/agents/explorer-turn-classifier'
import { deriveTurnPlan } from '@/app/agents/explorer-turn-plan'
import {
  isPlatformReformatRequest,
  liveDiscussionRetrievalQuery,
  shouldApplyContentCreationInstructions,
} from '@/lib/exploration/content-platforms'
import { fetchDisplayName, isUsableDisplayName } from '@/lib/user/display-name'
import {
  appendPersonalizationToTurnPlan,
  derivePersonalizationAnchors,
  derivePersonalizationAnchorsHeuristic,
} from '@/app/agents/explorer-personalization-anchors'
import { shouldDerivePersonalizationAnchors } from '@/app/agents/explorer-turn-types'
import type { TurnPlan, Engagement } from '@/app/agents/explorer-turn-types'
import {
  normalizeSessionState,
  applyExplicitReasoningPreference,
} from '@/app/agents/explorer-engagement'
import {
  CALIBRATED_LENGTH_RETRY_INSTRUCTION,
  exceedsCalibratedInitiativeLimit,
  looksTruncated,
  responseWordCount,
} from '@/app/agents/explorer-input-calibration'
import {
  buildExplorerSystemPromptParts,
  toExplorerCachedSystemBlocks,
  type ExplorerSystemPromptParts,
} from '@/app/agents/explorer-prompt'
import {
  appendInsightBriefToTurnPlan,
  deriveInsightBriefHeuristic,
} from '@/app/agents/explorer-insight-brief'
import { fetchProjectById } from '@/lib/exploration/project-assignment'
import { serializeProjectBrief } from '@/lib/exploration/projects'
import { serializeSurfacingBrief } from '@/lib/exploration/proactive-surfacing'
import { buildThreadActivityBrief, formatDeadlineStatusInjection } from '@/lib/threads/activity-brief'
import type { ThreadActivityBrief } from '@/lib/threads/types'
import {
  applySilenceProposalFromStateDelta,
  buildSilenceProposalTurnInstruction,
  resolveSilenceSynthesisProposal,
  type PendingSilenceProposal,
  type SilenceSynthesisMatch,
} from '@/lib/threads/silence-synthesis'
import {
  applyActionItemProposalFromStateDelta,
  buildActionItemProposalTurnInstruction,
  resolveDeclaredThreadTouch,
  type ActionItemProposalTarget,
  type PendingActionItemProposal,
} from '@/lib/threads/action-item-proposal'
import { resolveAmbientDigest } from '@/lib/exploration/ambient-intelligence'
import { prepareAgentDomainContext } from '@/lib/agents/prepare-agent-domain-context'
import { buildThinkerProfileContext } from '@/lib/types/thinker-profile'
import { loadWorldClockForUser } from '@/lib/world-clock'
import {
  buildAttachmentInstruction,
  buildExplorerUserContent,
  parseSessionAttachments,
  parseSessionMentions,
  type SessionAttachment,
  type SessionMention,
} from '@/lib/exploration/session-attachments'
import {
  buildPinnedSessionInstruction,
  resolvePinnedMentions,
} from '@/lib/exploration/pinned-mentions'

export { buildExplorerSystemPrompt } from '@/app/agents/explorer-prompt'
export { deriveOpenerTurnPlan } from '@/app/agents/explorer-turn-plan'

function mergeRetrievedIdeas(
  primary: RetrievedIdea[],
  secondary: RetrievedIdea[]
): RetrievedIdea[] {
  const merged = new Map<string, RetrievedIdea>()
  for (const idea of [...primary, ...secondary]) {
    if (!merged.has(idea.id)) merged.set(idea.id, idea)
  }
  return [...merged.values()]
}

export type ExplorerTurnOptions = {
  /** Fixture replay: use frozen prior messages instead of loading from DB */
  priorMessagesOverride?: SessionMessage[]
  /** Skip persisting messages/state after generation */
  dryRun?: boolean
  /** ISO timestamp for since-last-visit ambient queries */
  sinceLastVisit?: string | null
  /** Passage the thinker selected to respond to */
  quotedSelection?: SendMessageRequest['quoted_selection']
  /** Turn action modifier */
  turnAction?: SendMessageRequest['turn_action']
  /** Client disconnected or clicked Stop — save partial output when set */
  abortSignal?: AbortSignal | null
  /**
   * Mint+reply capture handoff only: idea minted in this same request.
   * Triggers a bounded wait at checkpoint 2 for Tagger similar edges.
   * Omit on reply-only and on later session turns (messages route).
   */
  mintedIdeaId?: string | null
  /** Test-only override of the checkpoint-2 wait. Production never sets this. */
  tier1WaitMs?: number
  /** Turn-only attached sources. Never mint. */
  attachments?: SessionAttachment[]
  /** @-pinned retrieval. */
  mentions?: SessionMention[]
}

const MODEL = 'claude-sonnet-4-6'
// Proxies often idle-kill ~10–15s; finance search can run ~90s before tokens.
const BUFFERED_KEEPALIVE_MS = 5_000
const PERSONALIZATION_TIMEOUT_MS = 3_000
/** Wall-clock: quote + results tracks run in parallel — take the longer budget. */
const FINANCE_SEARCH_TIMEOUT_MS = Math.max(
  FINANCE_MULTI_PASS_TIMEOUT_MS,
  FINANCE_RESULTS_MULTI_PASS_TIMEOUT_MS
)
// Part E (Phase 2) — cost ceiling for floor-gated turns (main call + Tier 2 +
// regenerate). $0.50 is a conservative placeholder, not tuned — revisit once
// Decision 9's telemetry gives real observed turn costs.
const MAX_TURN_COST_USD = 0.5
const SONNET_PRICE_PER_MTOK = { input: 3.0, output: 15.0 } // claude-sonnet-4-6
const HAIKU_PRICE_PER_MTOK = { input: 1.0, output: 5.0 } // claude-haiku-4-5

function estimateCostUsd(
  usage: { inputTokens: number; outputTokens: number },
  price: { input: number; output: number }
): number {
  return (usage.inputTokens / 1_000_000) * price.input + (usage.outputTokens / 1_000_000) * price.output
}

/** Session-scoped first cache-relevant Sonnet call wall-ms (Decision 9 TTL diagnostics). */
const sessionCacheFirstCallWallMs = new Map<string, number>()

/**
 * Decision 9 — production prompt-cache observability (write/read tokens, wall clock,
 * tools-payload identity). Retained deliberately: floor-gated turns write residual
 * server-tool cache tokens even when the tools+static system prefix is byte-stable;
 * wall + tools sha distinguish that from TTL miss or tools-array drift.
 */
function logPromptCacheUsage(
  label: string,
  turnNumber: number,
  sessionId: string,
  usage: {
    input_tokens?: number | null
    cache_creation_input_tokens?: number | null
    cache_read_input_tokens?: number | null
  } | null | undefined,
  meta?: {
    toolsPresent?: boolean
    toolsJsonSha16?: string
    toolsJsonChars?: number
    callDurationMs?: number
    cacheableSha16?: string
  }
): void {
  if (!usage) return
  const write = usage.cache_creation_input_tokens ?? 0
  const read = usage.cache_read_input_tokens ?? 0
  const input = usage.input_tokens ?? 0
  const hit = read > 0
  const wallMs = Date.now()
  const wallIso = new Date(wallMs).toISOString()
  if (!sessionCacheFirstCallWallMs.has(sessionId) && (write > 0 || read > 0 || input > 0)) {
    sessionCacheFirstCallWallMs.set(sessionId, wallMs)
  }
  const firstWall = sessionCacheFirstCallWallMs.get(sessionId)
  const elapsedSinceFirstCacheCallMs = firstWall != null ? wallMs - firstWall : 0
  // Anthropic default ephemeral TTL = 5 minutes from request *start* that
  // wrote/read the entry (see docs: prompt-caching). 300_000 = boundary.
  const ttlRemainingHintMs = Math.max(0, 300_000 - elapsedSinceFirstCacheCallMs)
  console.log(
    `[explorer] prompt_cache turn=${turnNumber} session=${sessionId} call=${label} hit=${hit} cache_read_tokens=${read} cache_write_tokens=${write} input_tokens=${input} sum_exclusive=${read + write + input} wall_iso=${wallIso} wall_ms=${wallMs} elapsed_since_session_first_cache_call_ms=${elapsedSinceFirstCacheCallMs} ephemeral_ttl_remaining_hint_ms=${ttlRemainingHintMs} call_duration_ms=${meta?.callDurationMs ?? -1} tools_present=${meta?.toolsPresent ?? '?'} tools_json_sha16=${meta?.toolsJsonSha16 ?? '?'} tools_json_chars=${meta?.toolsJsonChars ?? -1} cacheable_sha16=${meta?.cacheableSha16 ?? '?'}`
  )
}

/** Decision 9/12 — log session-static prefix identity for cache-hit diagnosis. */
function logPromptCachePrefixShape(
  turnNumber: number,
  sessionId: string,
  parts: ExplorerSystemPromptParts,
  opts: { tools: boolean; hasExtraDynamic: boolean; callSite: string }
): void {
  const sha = createHash('sha256').update(parts.cacheableText).digest('hex').slice(0, 16)
  // Rough decomposition for isolating which section shifts the hash if it does.
  const markers = [
    'CONVERSATIONAL CONTRACT',
    'RESEARCH & VERIFICATION CONTRACT',
    'DOMAIN EXPERTISE',
    'COGNITIVE PROFILE',
    'THOUGHT EVOLUTION',
    'CAPTURE THREAD CONTINUITY',
  ] as const
  const indexes = markers.map((m) => ({ m, i: parts.cacheableText.indexOf(m) }))
  console.log(
    `[explorer] prompt_cache_prefix turn=${turnNumber} session=${sessionId} site=${opts.callSite} tools=${opts.tools} extra_dynamic=${opts.hasExtraDynamic} cacheable_chars=${parts.cacheableText.length} dynamic_chars=${parts.dynamicText.length} cacheable_sha16=${sha} marker_offsets=${indexes.map((x) => `${x.m.slice(0, 12)}@${x.i}`).join(',')}`
  )
}

type ExplorerAnthropicSystem =
  | string
  | ReturnType<typeof toExplorerCachedSystemBlocks>

// Part B (Phase 3) + Phase 5 — tool definitions.
// web_search is server-executed (Anthropic runs it, injects results inline).
// calculate and fetch_page are client-executed custom tools — no `type` field
// (reserved for Anthropic-defined tools like web_search); just
// {name, description, input_schema}. All client tools share one dispatch map
// (CLIENT_TOOL_EXECUTORS) so the tool loop never grows if/else branches per tool.
const WEB_SEARCH_TOOL = { type: 'web_search_20250305' as const, name: 'web_search' as const }
const EXPLORER_TOOLS = [WEB_SEARCH_TOOL, CALCULATE_TOOL, FETCH_PAGE_TOOL]

/**
 * Byte-stable tools payload identity. Docs: cache hierarchy is tools → system →
 * messages; changing tool defs invalidates the entire cache.
 */
function explorerToolsPayloadIdentity(includeTools: boolean): {
  tools_present: boolean
  tools_json_sha16: string
  tools_json_chars: number
  tools_names: string
} {
  if (!includeTools) {
    return {
      tools_present: false,
      tools_json_sha16: 'none',
      tools_json_chars: 0,
      tools_names: '',
    }
  }
  const json = JSON.stringify(EXPLORER_TOOLS)
  return {
    tools_present: true,
    tools_json_sha16: createHash('sha256').update(json).digest('hex').slice(0, 16),
    tools_json_chars: json.length,
    tools_names: EXPLORER_TOOLS.map((t) => ('name' in t ? String(t.name) : '?')).join(','),
  }
}

/** Bound on client-tool (calculate / fetch_page) round-trips per stream/buffered call. */
const MAX_CLIENT_TOOL_ITERATIONS = 5

const STATE_DELTA_TAG = '<state_delta>'
const STATE_DELTA_HOLD_BACK = STATE_DELTA_TAG.length
const STATE_DELTA_OPEN = /<state_delta>/i
const STREAM_TRUNCATION_CONTINUE_TOKENS = 2500
const STREAM_TRUNCATION_CONTINUE_INSTRUCTION = `OUTPUT TRUNCATION RECOVERY (mandatory):
Your previous reply was cut mid-sentence by the output token limit.
Continue EXACTLY from where the assistant text above ended — do not restart, do not repeat finished sentences.
Finish the incomplete thought cleanly. Prefer finishing the visible reply over starting state_delta early.
If you include <state_delta>, it must be a complete block with closing tag.`

function stateDeltaOpenIndex(text: string): number {
  const match = text.match(STATE_DELTA_OPEN)
  return match?.index ?? -1
}

/** Trim a tail that could be a partial `<state_delta>` tag split across stream chunks. */
function trimPartialStateDeltaSuffix(text: string): string {
  const lower = text.toLowerCase()
  for (let len = Math.min(STATE_DELTA_HOLD_BACK - 1, text.length); len > 0; len--) {
    if (STATE_DELTA_TAG.startsWith(lower.slice(-len))) {
      return text.slice(0, -len)
    }
  }
  return text
}

export async function readExplorerTurnText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()

  if (raw.startsWith('@@AEVRON_META@@')) {
    raw = stripTurnStreamMetaLine(raw)
  }

  raw = sanitizeTurnStreamText(raw)

  const tagIndex = stateDeltaOpenIndex(raw)
  return (tagIndex >= 0 ? raw.slice(0, tagIndex) : raw).trim()
}

type TurnContextWithMessage = TurnContext & {
  current_message: string
  search_query: string | null
}

/** Replaces the old runSearchIfWarranted() return shape now that it's deleted (Part B/C). */
type SearchOutcome = { results: SearchResult[]; query: string | null; ran: boolean }

function getStreamTextDelta(event: unknown): string | null {
  if (
    typeof event === 'object' &&
    event !== null &&
    'type' in event &&
    event.type === 'content_block_delta' &&
    'delta' in event &&
    typeof event.delta === 'object' &&
    event.delta !== null &&
    'type' in event.delta &&
    event.delta.type === 'text_delta' &&
    'text' in event.delta &&
    typeof event.delta.text === 'string'
  ) {
    return event.delta.text
  }
  return null
}

/**
 * Native web_search results arrive as a `web_search_tool_result` content
 * block on `content_block_start` (Part D) — the whole result list lands in
 * one event, not as deltas. Returns null for anything else, including the
 * WebSearchToolResultError variant (logged, not captured).
 */
function getStreamWebSearchResults(event: unknown): CapturedWebSearchResult[] | null {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('type' in event) ||
    event.type !== 'content_block_start' ||
    !('content_block' in event)
  ) {
    return null
  }
  const block = event.content_block as { type?: string; content?: unknown }
  if (block?.type !== 'web_search_tool_result') return null
  if (!Array.isArray(block.content)) {
    const err = block.content as { error_code?: string } | undefined
    console.warn(`[explorer] web_search_tool_result_error code=${err?.error_code ?? 'unknown'}`)
    return null
  }
  return (block.content as Array<{ title: string; url: string; page_age: string | null }>).map((r) => ({
    title: r.title,
    url: r.url,
    page_age: r.page_age ?? null,
  }))
}

function isWebSearchToolUseStart(event: unknown): boolean {
  return (
    typeof event === 'object' &&
    event !== null &&
    'type' in event &&
    event.type === 'content_block_start' &&
    'content_block' in event &&
    typeof (event as { content_block?: unknown }).content_block === 'object' &&
    (event as { content_block?: { type?: string; name?: string } }).content_block?.type === 'server_tool_use' &&
    (event as { content_block?: { type?: string; name?: string } }).content_block?.name === 'web_search'
  )
}

/**
 * Non-streaming analog of getStreamWebSearchResults — for a completed
 * response's response.content array (buffered generation, Part D) rather
 * than a single stream event.
 */
function extractWebSearchResultsFromContent(content: unknown[]): CapturedWebSearchResult[] {
  const results: CapturedWebSearchResult[] = []
  for (const raw of content) {
    if (typeof raw !== 'object' || raw === null) continue
    const block = raw as { type?: string; content?: unknown }
    if (block.type !== 'web_search_tool_result') continue
    if (!Array.isArray(block.content)) {
      const err = block.content as { error_code?: string } | undefined
      console.warn(`[explorer] web_search_tool_result_error code=${err?.error_code ?? 'unknown'} (buffered)`)
      continue
    }
    for (const r of block.content as Array<{ title: string; url: string; page_age: string | null }>) {
      results.push({ title: r.title, url: r.url, page_age: r.page_age ?? null })
    }
  }
  return results
}

/** Part F telemetry: how many times Sonnet actually invoked web_search in a buffered call. */
function countWebSearchToolUseBlocks(content: unknown[]): number {
  return content.filter((raw) => {
    if (typeof raw !== 'object' || raw === null) return false
    const block = raw as { type?: string; name?: string }
    return block.type === 'server_tool_use' && block.name === 'web_search'
  }).length
}

// ─── Client-executed tools (Phase 3 calculate + Phase 5 fetch_page) ─────────
// Unlike web_search (server_tool_use, Anthropic runs it), these surface
// tool_use blocks the app must execute and return as tool_result.
// Dispatch is name → executor; runExplorerStreamWithToolLoop and the
// buffered path both use this map so a fourth tool only needs an entry here.

type ClientToolResult = { content: string; is_error: boolean }
type ClientToolExecutor = (input: unknown) => ClientToolResult | Promise<ClientToolResult>

const CLIENT_TOOL_EXECUTORS: Record<string, ClientToolExecutor> = {
  calculate: executeCalculateTool,
  fetch_page: executeFetchPageTool,
}

function isClientToolName(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(CLIENT_TOOL_EXECUTORS, name)
}

/**
 * Detects the start of any registered client tool_use content block mid-stream.
 * Client tool_use `input` is NOT present at content_block_start; it streams via
 * input_json_delta and must be accumulated by block index.
 */
function isClientToolUseStart(
  event: unknown
): { index: number; id: string; name: string } | null {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('type' in event) ||
    event.type !== 'content_block_start' ||
    !('content_block' in event) ||
    !('index' in event)
  ) {
    return null
  }
  const block = (event as { content_block?: { type?: string; name?: string; id?: string } }).content_block
  if (
    block?.type !== 'tool_use' ||
    typeof block.name !== 'string' ||
    !isClientToolName(block.name) ||
    typeof block.id !== 'string'
  ) {
    return null
  }
  const index = (event as { index?: unknown }).index
  if (typeof index !== 'number') return null
  return { index, id: block.id, name: block.name }
}

/** Accumulates a client tool_use block's JSON input, one partial_json chunk at a time. */
function getClientToolInputDelta(event: unknown): { index: number; json: string } | null {
  if (
    typeof event !== 'object' ||
    event === null ||
    !('type' in event) ||
    event.type !== 'content_block_delta' ||
    !('delta' in event) ||
    !('index' in event)
  ) {
    return null
  }
  const delta = (event as { delta?: { type?: string; partial_json?: unknown } }).delta
  if (delta?.type !== 'input_json_delta' || typeof delta.partial_json !== 'string') return null
  const index = (event as { index?: unknown }).index
  if (typeof index !== 'number') return null
  return { index, json: delta.partial_json }
}

async function dispatchClientTool(
  name: string,
  input: unknown
): Promise<ClientToolResult> {
  const executor = CLIENT_TOOL_EXECUTORS[name]
  if (!executor) {
    return { content: `Unknown client tool "${name}".`, is_error: true }
  }
  return executor(input)
}

/**
 * Runs one Anthropic streaming call and handles the client-tool loop
 * (calculate, fetch_page, …) via CLIENT_TOOL_EXECUTORS: text deltas forward
 * live via `onText`; on stop_reason tool_use / pause_turn, append reconstructed
 * assistant turn + tool_result(s) and re-call, up to MAX_CLIENT_TOOL_ITERATIONS
 * or until the cost ceiling trips.
 *
 * Shared by BOTH the main streaming call and the truncation-recovery
 * contStream — single implementation so a third tool cannot land in one path only.
 */
async function runExplorerStreamWithToolLoop(params: {
  initialMessages: Anthropic.MessageParam[]
  system: ExplorerAnthropicSystem
  maxTokens: number
  includeTools: boolean
  onText: (text: string) => void
  onWebSearchToolUseStart: () => void
  onWebSearchResults: (results: CapturedWebSearchResult[]) => void
  onClientToolUse: (name: string) => void
  onContinuationCost: (usage: { inputTokens: number; outputTokens: number }) => void
  onPromptCacheUsage?: (
    label: string,
    usage: {
      input_tokens?: number | null
      cache_creation_input_tokens?: number | null
      cache_read_input_tokens?: number | null
    },
    meta: {
      callDurationMs: number
      toolsPresent: boolean
      toolsJsonSha16: string
      toolsJsonChars: number
      cacheableSha16?: string
    }
  ) => void
  cacheableSha16?: string
  aborted: () => boolean
  costTripped: () => boolean
}): Promise<void> {
  const {
    initialMessages,
    system,
    maxTokens,
    includeTools,
    onText,
    onWebSearchToolUseStart,
    onWebSearchResults,
    onClientToolUse,
    onContinuationCost,
    onPromptCacheUsage,
    cacheableSha16,
    aborted,
    costTripped,
  } = params
  const toolsMeta = explorerToolsPayloadIdentity(includeTools)
  const messages: Anthropic.MessageParam[] = [...initialMessages]
  let iterations = 0

  while (true) {
    const t0 = Date.now()
    const stream = await getAnthropic().messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages,
      stream: true,
      ...(includeTools ? { tools: EXPLORER_TOOLS } : {}),
    })

    const pendingClientBlocks = new Map<number, { id: string; name: string; jsonBuf: string }>()
    let iterationText = ''
    let streamStopReason: string | null = null
    let inputTokens = 0
    let outputTokens = 0
    let cacheCreationTokens = 0
    let cacheReadTokens = 0

    for await (const event of stream) {
      if (aborted()) break

      if (includeTools) {
        if (isWebSearchToolUseStart(event)) onWebSearchToolUseStart()
        const webResults = getStreamWebSearchResults(event)
        if (webResults) onWebSearchResults(webResults)

        const toolStart = isClientToolUseStart(event)
        if (toolStart) {
          pendingClientBlocks.set(toolStart.index, {
            id: toolStart.id,
            name: toolStart.name,
            jsonBuf: '',
          })
        }
        const toolDelta = getClientToolInputDelta(event)
        if (toolDelta) {
          const entry = pendingClientBlocks.get(toolDelta.index)
          if (entry) entry.jsonBuf += toolDelta.json
        }
      }

      const text = getStreamTextDelta(event)
      if (text) {
        iterationText += text
        onText(text)
        continue
      }

      if (typeof event === 'object' && event !== null && 'type' in event) {
        const e = event as {
          type: string
          message?: {
            usage?: {
              input_tokens?: number
              cache_creation_input_tokens?: number | null
              cache_read_input_tokens?: number | null
            }
          }
          delta?: { stop_reason?: string }
          usage?: { output_tokens?: number }
        }
        if (e.type === 'message_start' && e.message?.usage) {
          if (typeof e.message.usage.input_tokens === 'number') {
            inputTokens = e.message.usage.input_tokens
          }
          if (typeof e.message.usage.cache_creation_input_tokens === 'number') {
            cacheCreationTokens = e.message.usage.cache_creation_input_tokens
          }
          if (typeof e.message.usage.cache_read_input_tokens === 'number') {
            cacheReadTokens = e.message.usage.cache_read_input_tokens
          }
        }
        if (e.type === 'message_delta') {
          if (typeof e.delta?.stop_reason === 'string') streamStopReason = e.delta.stop_reason
          if (typeof e.usage?.output_tokens === 'number') outputTokens = e.usage.output_tokens
        }
      }
    }

    if (aborted()) return

    onPromptCacheUsage?.(
      iterations === 0 ? 'stream_main' : `stream_continuation_${iterations}`,
      {
        input_tokens: inputTokens,
        cache_creation_input_tokens: cacheCreationTokens,
        cache_read_input_tokens: cacheReadTokens,
      },
      {
        callDurationMs: Date.now() - t0,
        toolsPresent: toolsMeta.tools_present,
        toolsJsonSha16: toolsMeta.tools_json_sha16,
        toolsJsonChars: toolsMeta.tools_json_chars,
        cacheableSha16,
      }
    )

    // Only continuation calls are cost-tracked (iterations > 0 means this
    // stream was itself a re-call after a tool_use/pause_turn) — the base
    // call of an ordinary streaming turn stays untracked. Continues after
    // calculate OR fetch_page count the same way (Decision 13 + Gap 1).
    if (iterations > 0) {
      onContinuationCost({ inputTokens, outputTokens })
    }

    const orderedIndexes = [...pendingClientBlocks.keys()].sort((a, b) => a - b)

    if (
      (streamStopReason === 'tool_use' || streamStopReason === 'pause_turn') &&
      iterations < MAX_CLIENT_TOOL_ITERATIONS &&
      !costTripped()
    ) {
      // tool_use with no parsed client tool blocks: terminal (nothing to resolve).
      if (streamStopReason === 'tool_use' && orderedIndexes.length === 0) return

      iterations++

      const parsedInputs = new Map<number, unknown>()
      for (const idx of orderedIndexes) {
        const entry = pendingClientBlocks.get(idx)
        if (!entry) continue
        try {
          parsedInputs.set(idx, JSON.parse(entry.jsonBuf || '{}'))
        } catch {
          parsedInputs.set(idx, {})
        }
      }

      // Reconstruct assistant turn: optional text + tool_use blocks in index order.
      const assistantContent: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; id: string; name: string; input: unknown }
      > = []
      if (iterationText) assistantContent.push({ type: 'text', text: iterationText })
      for (const idx of orderedIndexes) {
        const entry = pendingClientBlocks.get(idx)
        if (!entry) continue
        assistantContent.push({
          type: 'tool_use',
          id: entry.id,
          name: entry.name,
          input: parsedInputs.get(idx),
        })
      }
      messages.push({ role: 'assistant', content: assistantContent })

      if (orderedIndexes.length > 0) {
        const toolResults: Anthropic.ToolResultBlockParam[] = []
        for (const idx of orderedIndexes) {
          const entry = pendingClientBlocks.get(idx)
          if (!entry) continue
          onClientToolUse(entry.name)
          const result = await dispatchClientTool(entry.name, parsedInputs.get(idx))
          console.log(
            `[explorer] ${entry.name}_tool_use stream is_error=${result.is_error} content_chars=${result.content.length} preview="${result.content.slice(0, 80).replace(/\n/g, ' ')}"`
          )
          toolResults.push({
            type: 'tool_result',
            tool_use_id: entry.id,
            content: result.content,
            is_error: result.is_error,
          })
        }
        messages.push({ role: 'user', content: toolResults })
      }

      continue
    }

    if (streamStopReason === 'tool_use' && costTripped()) {
      console.warn(
        '[explorer] cost_ceiling tripped mid-stream — stopping client tool loop, shipping forwarded text as-is'
      )
    }

    return
  }
}

function getClientForwardChunk(
  fullText: string,
  clientSentLength: number
): { chunk: string; clientSentLength: number; stopForwarding: boolean } {
  const tagIndex = stateDeltaOpenIndex(fullText)
  if (tagIndex !== -1) {
    if (clientSentLength < tagIndex) {
      return {
        chunk: fullText.slice(clientSentLength, tagIndex),
        clientSentLength: tagIndex,
        stopForwarding: true,
      }
    }
    return { chunk: '', clientSentLength, stopForwarding: true }
  }

  const unsent = fullText.slice(clientSentLength)
  if (unsent.length <= STATE_DELTA_HOLD_BACK) {
    return { chunk: '', clientSentLength, stopForwarding: false }
  }

  const safeChunk = unsent.slice(0, unsent.length - STATE_DELTA_HOLD_BACK)
  return {
    chunk: safeChunk,
    clientSentLength: clientSentLength + safeChunk.length,
    stopForwarding: false,
  }
}

async function withTimeoutFallback<T>(
  promise: Promise<T>,
  ms: number,
  fallback: () => T,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  // Swallow late rejection if the race already settled on timeout.
  const guarded = promise.then(
    (v) => v,
    (err) => {
      console.warn(
        `[explorer] ${label} late reject:`,
        err instanceof Error ? err.message : err
      )
      throw err
    }
  )
  try {
    return await Promise.race([
      guarded,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
      }),
    ])
  } catch (error) {
    console.warn(
      `[explorer] ${label} fallback:`,
      error instanceof Error ? error.message : error
    )
    // Detach the underlying work so a post-timeout reject is not unhandled.
    void guarded.catch(() => {})
    try {
      return fallback()
    } catch (fallbackError) {
      console.warn(
        `[explorer] ${label} fallback threw:`,
        fallbackError instanceof Error ? fallbackError.message : fallbackError
      )
      throw fallbackError
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

type BufferedGenerationResult = {
  /** Visible reply only — state_delta stripped. */
  cleanText: string
  /**
   * Full model text including <state_delta> when present.
   * Must be what post-stream consumers parse for thread_proposal /
   * action_item_proposal — cleanText alone drops those fields.
   */
  rawText: string
  groundings: Grounding[]
  capturedWebSearchResults: CapturedWebSearchResult[]
  /** Successful fetch_page results this generation (for Tier 1/2 evidence). */
  successfulFetches: CapturedFetchPageEvidence[]
  webSearchToolUseCount: number
  calcToolUseCount: number
  fetchPageToolUseCount: number
  usage: { inputTokens: number; outputTokens: number }
}

/** Build fetch_page evidence: requested URL + final URL + full tool_result body. */
function evidenceFromSuccessfulFetchPage(
  input: unknown,
  resultContent: string
): CapturedFetchPageEvidence {
  const urls: string[] = []
  if (typeof input === 'object' && input !== null && 'url' in input) {
    const u = (input as { url?: unknown }).url
    if (typeof u === 'string' && u.trim()) urls.push(u.trim())
  }
  const m = resultContent.match(/^Fetched:\s*(\S+)/m)
  if (m?.[1]) urls.push(m[1].trim())
  return { urls: [...new Set(urls)], content: resultContent }
}

/**
 * Buffered generation for calibrated length gate, insight prep, or (Phase 2)
 * floor-gated verification turns. `options.tools` is the ONLY way a floor-
 * gated turn gets web_search/calculate/fetch_page access — non-floor buffered
 * turns (calibrated-length-limit, insight-prep) must never get it.
 *
 * Client tools (calculate, fetch_page) are executed via CLIENT_TOOL_EXECUTORS
 * on stop_reason tool_use; pause_turn re-calls for server-side web_search caps.
 * Bound by MAX_CLIENT_TOOL_ITERATIONS.
 */
async function completeBufferedExplorerMessage(
  systemParts: ExplorerSystemPromptParts,
  userContent: string | import('@/lib/exploration/session-attachments').ExplorerUserContentPart[],
  maxTokens: number,
  wordLimit: number | null,
  options?: {
    tools?: boolean
    extraInstruction?: string
    cacheableSha16?: string
    /** Optional turn trace — tool names and cited web URLs only, never tool output. */
    trace?: { recordTool: (name: string) => void; recordWebSource: (url: string) => void }
    onPromptCacheUsage?: (
      label: string,
      usage: {
        input_tokens?: number | null
        cache_creation_input_tokens?: number | null
        cache_read_input_tokens?: number | null
      },
      meta: {
        callDurationMs: number
        toolsPresent: boolean
        toolsJsonSha16: string
        toolsJsonChars: number
        cacheableSha16?: string
      }
    ) => void
  }
): Promise<BufferedGenerationResult> {
  const toolsMeta = explorerToolsPayloadIdentity(!!options?.tools)
  const emitCache = (
    label: string,
    usage: {
      input_tokens?: number | null
      cache_creation_input_tokens?: number | null
      cache_read_input_tokens?: number | null
    },
    callDurationMs: number
  ) => {
    options?.onPromptCacheUsage?.(label, usage, {
      callDurationMs,
      toolsPresent: toolsMeta.tools_present,
      toolsJsonSha16: toolsMeta.tools_json_sha16,
      toolsJsonChars: toolsMeta.tools_json_chars,
      cacheableSha16: options?.cacheableSha16,
    })
  }

  const generate = async (
    extra?: string,
    callLabel = 'buffered_main'
  ): Promise<BufferedGenerationResult> => {
    const combinedExtra = [options?.extraInstruction, extra].filter(Boolean).join('\n\n')
    const system = toExplorerCachedSystemBlocks(systemParts, combinedExtra || null)
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: userContent }]

    const t0 = Date.now()
    let response = await getAnthropic().messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages,
      ...(options?.tools ? { tools: EXPLORER_TOOLS } : {}),
    })
    emitCache(callLabel, response.usage, Date.now() - t0)

    let totalInputTokens = response.usage.input_tokens
    let totalOutputTokens = response.usage.output_tokens
    let calcToolUseCount = 0
    let fetchPageToolUseCount = 0
    let capturedWebSearchResults: CapturedWebSearchResult[] = []
    const successfulFetches: CapturedFetchPageEvidence[] = []
    let webSearchToolUseCount = 0
    const accumulateWebSearch = (content: unknown[]) => {
      if (!options?.tools) return
      const results = extractWebSearchResultsFromContent(content)
      capturedWebSearchResults = capturedWebSearchResults.concat(results)
      const toolUses = countWebSearchToolUseBlocks(content)
      webSearchToolUseCount += toolUses
      if (toolUses > 0) options?.trace?.recordTool('web_search')
      for (const result of results) if (result.url) options?.trace?.recordWebSource(result.url)
    }
    accumulateWebSearch(response.content)

    let iterations = 0
    while (
      (response.stop_reason === 'tool_use' || response.stop_reason === 'pause_turn') &&
      iterations < MAX_CLIENT_TOOL_ITERATIONS
    ) {
      iterations++
      const clientBlocks = response.content.filter(
        (b): b is Anthropic.ToolUseBlock =>
          b.type === 'tool_use' && typeof b.name === 'string' && isClientToolName(b.name)
      )
      if (response.stop_reason === 'tool_use' && clientBlocks.length === 0) break

      messages.push({ role: 'assistant', content: response.content })

      if (clientBlocks.length > 0) {
        const toolResults: Anthropic.ToolResultBlockParam[] = []
        for (const block of clientBlocks) {
          if (block.name === 'calculate') calcToolUseCount++
          if (block.name === 'fetch_page') fetchPageToolUseCount++
          options?.trace?.recordTool(block.name)
          const result = await dispatchClientTool(block.name, block.input)
          console.log(
            `[explorer] ${block.name}_tool_use buffered is_error=${result.is_error} content_chars=${result.content.length} preview="${result.content.slice(0, 80).replace(/\n/g, ' ')}"`
          )
          if (block.name === 'fetch_page' && !result.is_error) {
            successfulFetches.push(evidenceFromSuccessfulFetchPage(block.input, result.content))
          }
          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: result.content,
            is_error: result.is_error,
          })
        }
        messages.push({ role: 'user', content: toolResults })
      }

      const tc0 = Date.now()
      response = await getAnthropic().messages.create({
        model: MODEL,
        max_tokens: maxTokens,
        system,
        messages,
        ...(options?.tools ? { tools: EXPLORER_TOOLS } : {}),
      })
      emitCache(`${callLabel}_continuation_${iterations}`, response.usage, Date.now() - tc0)
      totalInputTokens += response.usage.input_tokens
      totalOutputTokens += response.usage.output_tokens
      accumulateWebSearch(response.content)
    }

    const raw = response.content
      .filter((b) => b.type === 'text')
      .map((b) => ('text' in b ? b.text : ''))
      .join('')
    const parsed = parseStateDelta(raw)
    return {
      cleanText: parsed.cleanText.trim(),
      rawText: raw,
      groundings: parsed.groundings,
      capturedWebSearchResults,
      successfulFetches,
      webSearchToolUseCount,
      calcToolUseCount,
      fetchPageToolUseCount,
      usage: { inputTokens: totalInputTokens, outputTokens: totalOutputTokens },
    }
  }

  let result = await generate(undefined, 'buffered_main')
  const overLimit = wordLimit != null && exceedsCalibratedInitiativeLimit(result.cleanText)
  if (overLimit || looksTruncated(result.cleanText)) {
    console.warn(
      `[explorer] buffered generation retry (words=${responseWordCount(result.cleanText)}, truncated=${looksTruncated(result.cleanText)}, limit=${wordLimit ?? 'none'})`
    )
    const retry = await generate(CALIBRATED_LENGTH_RETRY_INSTRUCTION, 'buffered_retry')
    const retryBetter =
      (wordLimit == null || !exceedsCalibratedInitiativeLimit(retry.cleanText)) &&
      (!looksTruncated(retry.cleanText) ||
        responseWordCount(retry.cleanText) < responseWordCount(result.cleanText))
    // Phase 3 fix: sum usage across BOTH attempts regardless of which wins.
    const combinedUsage = {
      inputTokens: result.usage.inputTokens + retry.usage.inputTokens,
      outputTokens: result.usage.outputTokens + retry.usage.outputTokens,
    }
    const combinedFetches = [...result.successfulFetches, ...retry.successfulFetches]
    const combinedSearch = [
      ...result.capturedWebSearchResults,
      ...retry.capturedWebSearchResults,
    ]
    result = retryBetter
      ? {
          ...retry,
          usage: combinedUsage,
          successfulFetches: combinedFetches,
          capturedWebSearchResults: combinedSearch,
          webSearchToolUseCount: result.webSearchToolUseCount + retry.webSearchToolUseCount,
          calcToolUseCount: result.calcToolUseCount + retry.calcToolUseCount,
          fetchPageToolUseCount: result.fetchPageToolUseCount + retry.fetchPageToolUseCount,
        }
      : {
          ...result,
          usage: combinedUsage,
          successfulFetches: combinedFetches,
          capturedWebSearchResults: combinedSearch,
          webSearchToolUseCount: result.webSearchToolUseCount + retry.webSearchToolUseCount,
          calcToolUseCount: result.calcToolUseCount + retry.calcToolUseCount,
          fetchPageToolUseCount: result.fetchPageToolUseCount + retry.fetchPageToolUseCount,
        }
  }

  return result
}

export function buildTurnUserMessage(turnContext: TurnContext, turnPlan: TurnPlan): string {
  const ctx = turnContext as TurnContextWithMessage
  const sections: string[] = []

  const includeBeliefArcs =
    turnPlan.injection_tier === 'full' ||
    (turnPlan.injection_tier === 'standard' && turnPlan.elevation !== 'none')

  if (turnContext.universal_context_injection) {
    sections.push(turnContext.universal_context_injection)
  }

  if (turnContext.project_brief) {
    sections.push(turnContext.project_brief)
  }

  if (turnContext.proactive_surfacing_brief) {
    sections.push(turnContext.proactive_surfacing_brief)
  }

  if (turnContext.ambient_digest_brief) {
    sections.push(turnContext.ambient_digest_brief)
  }

  if (includeBeliefArcs && turnContext.belief_arcs_injection) {
    sections.push(turnContext.belief_arcs_injection)
  }

  if (turnContext.finance_injection) {
    sections.push(turnContext.finance_injection)
  }

  if (turnContext.thread_centroid_injection) {
    sections.push(turnContext.thread_centroid_injection)
  }

  if (turnContext.cross_thread_closed_injection) {
    sections.push(turnContext.cross_thread_closed_injection)
  }

  if (turnContext.pipeline_followup_brief) {
    sections.push(turnContext.pipeline_followup_brief)
  }

  const retrieved = serializeRetrievedIdeas(
    turnContext.retrieved_ideas,
    turnPlan.injection_tier
  )
  if (retrieved) sections.push(retrieved)

  if (
    turnContext.search_results?.length &&
    (turnContext.force_inject_search ||
      turnPlan.injection_tier === 'full' ||
      turnPlan.inject_world_knowledge)
  ) {
    const searchBlock = serializeSearchResults(
      turnContext.search_results,
      ctx.search_query ?? ''
    )
    if (searchBlock) sections.push(searchBlock)
  }

  const patterns = serializePatternNotes(turnContext.pattern_notes, turnPlan.elevation)
  if (patterns) sections.push(patterns)

  const argumentLedger = serializeArgumentLedger(turnContext.state.tensions ?? [])
  if (argumentLedger) sections.push(argumentLedger)

  if (turnContext.compressed_history) {
    sections.push(
      `EARLIER IN THIS SESSION (compressed)\n${turnContext.compressed_history}`
    )
  }

  const recentLines = turnContext.recent_messages.map((m) => {
    const label = m.role === 'user' ? 'Thinker' : 'AEVRON'
    return `[${label}]: ${m.content}`
  })
  if (recentLines.length > 0) {
    sections.push(`RECENT CONVERSATION\n${recentLines.join('\n')}`)
  }

  sections.push(`Thinker: ${ctx.current_message}`)

  return sections.join('\n\n')
}

const GROUNDING_SOURCE_TYPES = new Set(['web', 'graph', 'calculation'])

/** Drops malformed groundings entries rather than crashing the whole parse. */
function normalizeGroundings(raw: unknown): Grounding[] {
  if (!Array.isArray(raw)) return []
  const out: Grounding[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const g = item as Record<string, unknown>
    if (typeof g.claim !== 'string' || !g.claim.trim()) continue
    if (typeof g.source_type !== 'string' || !GROUNDING_SOURCE_TYPES.has(g.source_type)) continue
    if (typeof g.source_ref !== 'string' || !g.source_ref.trim()) continue
    out.push({
      claim_id: `claim_${out.length}`,
      response_span: typeof g.response_span === 'string' ? g.response_span : undefined,
      claim: g.claim,
      source_type: g.source_type as Grounding['source_type'],
      source_ref: g.source_ref,
      source_quote: typeof g.source_quote === 'string' ? g.source_quote : '',
      stated_value: typeof g.stated_value === 'string' ? g.stated_value : '',
    })
  }
  return out
}

/** Append thinker-visible notes without stripping a trailing <state_delta> block. */

function spliceCleanTextPreservingStateDelta(rawText: string, nextClean: string): string {
  const closed = rawText.match(/<state_delta>[\s\S]*?<\/state_delta>/i)
  if (closed && closed.index != null) {
    return `${nextClean.trim()}\n${rawText.slice(closed.index)}`
  }
  const openIndex = stateDeltaOpenIndex(rawText)
  if (openIndex >= 0) {
    return `${nextClean.trim()}\n${rawText.slice(openIndex)}`
  }
  return nextClean.trim()
}

export function parseStateDelta(responseText: string): {
  cleanText: string
  delta: StateDelta | null
  groundings: Grounding[]
} {
  const closed = responseText.match(/<state_delta>([\s\S]*?)<\/state_delta>/i)
  if (closed) {
    const cleanText = responseText.replace(/<state_delta>[\s\S]*?<\/state_delta>/gi, '').trim()
    try {
      // Groundings (Phase 2) ride along in the same JSON block as StateDelta's
      // fields — the runtime object has an extra `groundings` key that
      // StateDelta's type doesn't declare (and shouldn't, see explorer-types.ts).
      const parsed = JSON.parse(closed[1].trim()) as StateDelta & { groundings?: unknown }
      return { cleanText, delta: parsed, groundings: normalizeGroundings(parsed.groundings) }
    } catch {
      console.error('[explorer] failed to parse state delta')
      return { cleanText, delta: null, groundings: [] }
    }
  }

  const openIndex = stateDeltaOpenIndex(responseText)
  if (openIndex >= 0) {
    console.warn('[explorer] stripped unclosed state_delta block (truncated or missing close tag)')
    return { cleanText: responseText.slice(0, openIndex).trim(), delta: null, groundings: [] }
  }

  return { cleanText: responseText.trim(), delta: null, groundings: [] }
}

export async function getRecentMessages(
  sessionId: string,
  supabase: SupabaseClient,
  coveredThroughTurn?: number
): Promise<SessionMessage[]> {
  try {
    return await loadRecentSessionMessages(sessionId, supabase, coveredThroughTurn)
  } catch (error) {
    console.error('[explorer] getRecentMessages failed:', error)
    throw error
  }
}

async function runPostStreamProcessing(params: {
  session: ExplorationSession
  turnNumber: number
  message: string
  fullResponse: string
  retrievedIdeas: RetrievedIdea[]
  searchOutput: SearchOutcome
  patternNotes: Awaited<ReturnType<typeof detectPatterns>>['patternNotes']
  updatedTopics: Record<string, number>
  engagement: Engagement | null
  userRequestedNoChallenge: boolean
  supabase: SupabaseClient
  persistenceHandles?: TurnPersistenceHandles | null
  streamStatus?: 'complete' | 'partial'
  pendingSilenceProposal?: PendingSilenceProposal | null
  silenceProposalStateTouched?: boolean
  pendingActionItemProposal?: PendingActionItemProposal | null
  actionItemProposalStateTouched?: boolean
  groundingOutcome?: SessionGroundingOutcome | null
  positionBearingPrecheck?: SessionPositionBearingPrecheck | null
  matchingAgent?: string | null
  authorizedTension?: SessionTension | null
}): Promise<(() => Promise<unknown>) | null> {
  const {
    session,
    turnNumber,
    message,
    fullResponse,
    retrievedIdeas,
    searchOutput,
    patternNotes,
    updatedTopics,
    engagement,
    userRequestedNoChallenge,
    supabase,
    persistenceHandles,
    streamStatus = 'complete',
    pendingSilenceProposal,
    silenceProposalStateTouched = false,
    pendingActionItemProposal,
    actionItemProposalStateTouched = false,
    groundingOutcome,
    positionBearingPrecheck,
    matchingAgent,
  } = params

  try {
    const { cleanText, delta: rawDelta } = parseStateDelta(fullResponse)
    const delta = authorizeChallengeDelta(rawDelta, params.authorizedTension ?? null)
    const retrievedIdeaIds = retrievedIdeas.map((idea) => idea.id)
    const persistArgs = {
      supabase,
      session,
      cleanText,
      delta,
      updatedTopics,
      engagement,
      userRequestedNoChallenge,
      streamStatus,
      userContent: message,
      retrievedIdeaIds,
      pendingSilenceProposal,
      silenceProposalStateTouched,
      pendingActionItemProposal,
      actionItemProposalStateTouched,
      groundingOutcome,
      positionBearingPrecheck,
      matchingAgent,
      deferUnlockedFollowup: true as const,
    }

    let handles = persistenceHandles ?? null
    let committedState = null
    if (handles) {
      committedState = await finalizeTurnPersistence({ ...persistArgs, handles })
    } else {
      handles = await beginTurnPersistence(
        supabase,
        session,
        turnNumber,
        message,
        retrievedIdeas,
        searchOutput
      )
      if (handles) {
        committedState = await finalizeTurnPersistence({ ...persistArgs, handles })
      }
    }

    console.log(
      `[explorer] turn complete turn=${turnNumber} search=${searchOutput.ran} retrieved=${retrievedIdeas.length} patterns=${patternNotes.length} status=${streamStatus}`
    )

    const followupHandles = handles
    const followupState = committedState
    return async () => {
      if (streamStatus === 'complete' && followupHandles && followupState) {
        await runUnlockedTurnFollowup({
          supabase,
          session,
          handles: followupHandles,
          userContent: message,
          retrievedIdeaIds,
          newState: followupState,
        }).catch((error) => {
          console.error('[explorer] unlocked followup failed:', error)
        })
      }
      if (streamStatus === 'complete') {
        console.log(
          `[explorer-live] race_won scheduled after stream close session=${session.id} turn=${turnNumber}`
        )
        await maybeWriteExplorerLiveFromRaceWon({
          supabase,
          ideaId: session.idea_id,
          sessionId: session.id,
          turnNumber,
          groundingOutcome,
          matchingAgent,
          content: cleanText,
        })
      }
    }
  } catch (error) {
    console.error('[explorer] post-stream processing failed:', error)
    throw error
  }
}

export function runExplorerTurn(
  session: ExplorationSession,
  message: string,
  supabase: SupabaseClient,
  options?: ExplorerTurnOptions
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let keepaliveTimer: ReturnType<typeof setInterval> | null = null
      const startKeepalive = () => {
        if (keepaliveTimer) return
        keepaliveTimer = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(TURN_KEEPALIVE_LINE))
          } catch {
            stopKeepalive()
          }
        }, BUFFERED_KEEPALIVE_MS)
      }
      const stopKeepalive = () => {
        if (!keepaliveTimer) return
        clearInterval(keepaliveTimer)
        keepaliveTimer = null
      }
      const emitStatus = (
        label: string,
        step?: TurnStreamStatus['step']
      ) => {
        try {
          controller.enqueue(
            encoder.encode(encodeTurnStreamStatusLine({ v: 1, label, step }))
          )
        } catch {
          /* stream closed */
        }
      }

      let fullText = ''
      let clientSentLength = 0
      let stopForwarding = false
      let metaEnqueued = false
      let bodyEnqueued = false
      let pinnedSessionExcerpts: string[] = []
      let persistenceHandles: TurnPersistenceHandles | null = null
      let deferredExplorerLiveWrite: (() => Promise<unknown>) | null = null
      let turnGroundingOutcome: SessionGroundingOutcome = 'not_applicable'
      let turnPositionBearingPrecheck: SessionPositionBearingPrecheck = 'not_applicable'
      let updatedTopics: Record<string, number> = {}
      let turnNumber = session.turn_count + 1
      const diagnosticStartedAt = Date.now()
      // Request-scoped: one collector per attempt, never shared across turns.
      const trace = new TurnTrace({
        model: MODEL, provider: 'anthropic', version: 'explorer-evidence-v1', route: 'preparing',
      })
      const persistDiagnostic = async () => {
        if (options?.dryRun || !persistenceHandles) return
        trace.timing.totalMs = Date.now() - diagnosticStartedAt
        await recordExplorerTurnDiagnostics(supabase, { sessionId: session.id, userId: session.user_id,
          assistantMessageId: persistenceHandles.assistantMessageId, attempt: 1, diagnostics: trace.toDiagnostics() }).catch(() => false)
      }

      try {
        startKeepalive()
        const prepStartedAt = Date.now()
        emitStatus('Opening…')

        const recentMessages =
          options?.priorMessagesOverride ??
          (await getRecentMessages(
            session.id,
            supabase,
            normalizeSessionState(session.state).compression_through_turn ?? 0
          ))
        turnNumber = session.turn_count + 1
        const hydratedSession = await hydrateSessionPipelineFollowups(
          supabase,
          session
        )
        const baseState = applyExplicitReasoningPreference(normalizeSessionState(hydratedSession.state), message)

        // Context-gated exchange typos (NSC→NSE) before finance detect/resolve.
        const exchangeNorm = normalizeFinanceExchangeAliases(message, {
          recentText: financeExchangeContextFromMessages(recentMessages, [
            session.entry_angle,
            session.static_context?.idea_content,
            baseState.compressed_history,
          ]),
        })
        const financeMessage = exchangeNorm.message

        // ── Silence synthesis (Phase 7): pending from state_delta; accept/dismiss via UI ──
        let silenceProposalStateTouched = false
        let nextPendingSilence: PendingSilenceProposal | null =
          baseState.pending_silence_proposal ?? null
        let silenceMatchToPropose: SilenceSynthesisMatch | null = null

        // ── Action-item proposal (Phase 4): declared-thread gate; no accuracy gate; no auto-accept ──
        let actionItemProposalStateTouched = false
        let nextPendingActionItem: PendingActionItemProposal | null =
          baseState.pending_action_item_proposal ?? null
        let actionItemTarget: ActionItemProposalTarget | null = null

        const existingSilence = baseState.pending_silence_proposal ?? null
        // Pending stays until explicit UI accept/dismiss — never clear on chat.
        // Skip a new silence proposal while one is already pending.
        // Action-item proposals do NOT session-cap and do NOT skip for prior pending —
        // a new turn may replace pending (explicit accept/dismiss still required).
        const worldClock = await loadWorldClockForUser(supabase, session.user_id)
        let activityBrief: ThreadActivityBrief | null = null
        try {
          const brief = await buildThreadActivityBrief(
            supabase,
            session.user_id,
            worldClock
          )
          activityBrief = brief

          if (!existingSilence) {
            try {
              const resolved = await resolveSilenceSynthesisProposal({
                supabase,
                userId: session.user_id,
                turnContent: message,
                activeThreads: brief.active,
                quietThreads: brief.quiet,
                sessionId: session.id,
                turnNumber,
              })
              if (resolved.proposal && !options?.dryRun) {
                silenceMatchToPropose = resolved.proposal
              } else if (resolved.check.match && !resolved.gateOpen) {
                console.log(
                  `[threads/silence] silent_gate_closed session=${session.id} turn=${turnNumber} reason=${JSON.stringify(resolved.gateReason)}`
                )
              }
            } catch (err) {
              console.error('[threads/silence] trigger failed (non-fatal):', err)
            }
          } else {
            console.log(
              `[threads/silence] skip_propose_pending_exists session=${session.id} turn=${turnNumber} thread=${existingSilence.thread_id}`
            )
          }

          // Declared-only mechanical gate before Sonnet judgment (no accuracy gate).
          if (!options?.dryRun) {
            const touch = await resolveDeclaredThreadTouch({
              turnContent: message,
              candidates: [...brief.active, ...brief.quiet],
            })
            if (touch.target) {
              actionItemTarget = touch.target
            }
          }
        } catch (err) {
          console.error('[threads] activity brief / proposal gates failed (non-fatal):', err)
        }

        const discussionQuery = liveDiscussionRetrievalQuery(
          message,
          recentMessages,
          session.entry_angle || session.static_context?.idea_content || message
        )
        const platformReformat = isPlatformReformatRequest(message)

        const universalContext = platformReformat
          ? {
              intents: [],
              injection: '',
              force_web_search: false,
              idea_retrieval_limit: 0,
              supplemental_ideas: [],
              focal_idea_id: null,
            }
          : await resolveUniversalContext({
              userId: session.user_id,
              message: discussionQuery,
              session,
              staticContext: session.static_context!,
              supabase,
              sinceLastVisit: options?.sinceLastVisit ?? null,
            })

        const cachedPack = parseFinanceLivePack(baseState.finance_live_pack)
        const financeDetection = detectFinanceMode(financeMessage)
        // Follow-up "Should I hold/sell?" inherits session company (never Entity: Should)
        const entityLock = financeAskWithEntityLock(financeMessage, {
          priorEntityHint: cachedPack?.entity ?? null,
        })
        const financeAskMessage = entityLock.message
        const forceRefresh = shouldForceFinanceRefresh(financeAskMessage)
        const namedWatchlistExtraction = extractNamedFinanceWatchlistEntities(financeMessage)
        const financeNamedWatchlist =
          isFinanceNamedWatchlistAsk(financeMessage) ||
          namedWatchlistExtraction.entities.length >= 2
        const financeTurn =
          financeDetection.isFinanceDomainAsk ||
          universalContext.force_web_search ||
          financeNamedWatchlist
        const financeCodeShape = isFinanceCodeOrMethodologyAsk(financeMessage)
        const financeResultListAsk = isFinanceResultListAsk(financeMessage)
        const packFresh =
          financeTurn &&
          isFinanceLivePackFresh(cachedPack, financeDetection.mode, {
            forceRefresh,
            message: financeAskMessage,
          })
        // Live multi-pass only when mode says forceSearch (entity + live need).
        // Finance-domain alone (NSE screener / methodology) must not hunt quotes.
        // Named watchlists use per-entity yahoo + tools instead of split multi-pass.
        const runFinanceSearch =
          financeTurn &&
          !packFresh &&
          financeDetection.forceSearch &&
          !financeCodeShape &&
          !financeNamedWatchlist

        if (financeTurn && !runFinanceSearch) {
          console.log(
            `[explorer] finance_search_skipped domain=${financeDetection.isFinanceDomainAsk}` +
              ` forceSearch=${financeDetection.forceSearch} code_shape=${financeCodeShape}` +
              ` result_list=${financeResultListAsk}` +
              ` named_watchlist=${financeNamedWatchlist}` +
              ` named_count=${namedWatchlistExtraction.entities.length}` +
              ` entity_locked=${financeEntityIsLocked(entityLock.entity)}` +
              ` pack_fresh=${Boolean(packFresh)}`
          )
        }

        // First visible status ASAP — before classifier / retrieval (can take seconds).
        if (financeNamedWatchlist) {
          emitStatus('Checking named stocks…', 'quote')
        } else if (runFinanceSearch) {
          emitStatus('Checking current information…', 'results')
        } else if (financeTurn) {
          emitStatus('Reading your finance pack…', 'pack')
        } else {
          emitStatus('Assembling context…')
        }

        // Named watchlist: real per-entity quotes (parallel, capped) — start ASAP.
        const namedWatchlistQuotesPromise = financeNamedWatchlist
          ? fetchNamedWatchlistQuotes(namedWatchlistExtraction.entities).catch((err) => {
              console.error('[explorer] named watchlist quote fetch failed:', err)
              return [] as Awaited<ReturnType<typeof fetchNamedWatchlistQuotes>>
            })
          : Promise.resolve([] as Awaited<ReturnType<typeof fetchNamedWatchlistQuotes>>)

        // Start search immediately, but do NOT block the first stream bytes on it.
        // Waiting for ~90s finance search before meta caused proxy idle kills and
        // "Something went wrong" after a long silent wait.
        // Non-finance turns no longer pre-fetch search results at all (Decision 1) —
        // Sonnet calls web_search natively mid-stream instead (Part D below).
        const searchPromise = runFinanceSearch
          ? withTimeoutFallback<SearchOutcome>(
              runSplitFinanceSearch({
                message: financeAskMessage,
                mode: financeDetection.mode,
                telemetry: {
                  userId: session.user_id,
                  ideaId: session.idea_id,
                  onRun: async (run) => {
                    await persistFinanceRetrievalRun(supabase, run)
                  },
                },
              }).then((multi) => ({
                results: multi.results,
                query: multi.queries.join(' | ') || null,
                ran: multi.ran,
                finance_passes: multi.passes_run,
                finance_evidence: multi.evidence,
                finance_quote_passes: multi.quote_passes,
                finance_results_passes: multi.results_passes,
                finance_results_miss: multi.results_miss,
                finance_table_deepen: multi.table_deepen,
                finance_pdf_fetched: multi.pdf_fetched,
                finance_retrieval_diagnostics: multi.retrieval_diagnostics,
                finance_retrieval_run: multi.retrieval_run,
              })),
              FINANCE_SEARCH_TIMEOUT_MS,
              () => ({ results: [], query: null, ran: false }),
              'search'
            )
          : Promise.resolve({ results: [], query: null, ran: false })

        const turnEmbedding = platformReformat
          ? []
          : await embedTurnMessage(message)

        const [semanticResult, patternResult, threadCentroidClass] = await Promise.all([
          platformReformat
            ? Promise.resolve({
                ideas: [],
                priorStats: new Map(),
                challengedIdeaIds: new Set<string>(),
              })
            : retrieveRelevantIdeas(
                session.user_id,
                message,
                session.static_context!,
                supabase,
                {
                  maxIdeas: universalContext.idea_retrieval_limit,
                  embedding: turnEmbedding,
                }
              ),
          platformReformat
            ? Promise.resolve({ patternNotes: [], updatedTopics: {} as Record<string, number> })
            : detectPatterns(
                message,
                baseState
              ),
          turnEmbedding.length
            ? classifyCaptureForThreads(
                supabase,
                session.user_id,
                message,
                turnEmbedding
              )
            : Promise.resolve(null),
        ])
        const semanticIdeas = semanticResult.ideas
        const pinnedMentions = await resolvePinnedMentions(
          supabase,
          session.user_id,
          parseSessionMentions(options?.mentions)
        )
        pinnedSessionExcerpts = pinnedMentions.sessionExcerpts

        const retrievedIdeas = mergeRetrievedIdeas(
          pinnedMentions.ideas,
          mergeRetrievedIdeas(universalContext.supplemental_ideas, semanticIdeas)
        )
        // Supplemental paths need the same attribution as semantic retrieval.
        const provenance = await loadIdeaProvenance(supabase, session.user_id, retrievedIdeas.map((idea) => idea.id))
        for (const idea of retrievedIdeas) idea.provenance = provenance.get(idea.id) ?? []
        trace.recordRetrieval(10, retrievedIdeas.map((idea) => ({ id: idea.id, reason: idea.selection_reason })))

        const positionBearing = isPositionBearingClosed(message)
        let closedMatches: ClosedPostureMatch[] = []
        if (positionBearing && turnEmbedding.length) {
          let activeThreadId: string | null = null
          if (session.idea_id) {
            activeThreadId = await threadIdForIdea(
              supabase,
              session.user_id,
              session.idea_id
            )
          }
          if (!activeThreadId) {
            activeThreadId = proposedThreadId(threadCentroidClass)
          }
          const excludeIdeaIds = activeThreadId
            ? await ideaIdsOnThreads(supabase, session.user_id, [activeThreadId])
            : []
          if (session.idea_id) excludeIdeaIds.push(session.idea_id)
          closedMatches = await matchClosedPostureIdeas({
            supabase,
            userId: session.user_id,
            queryEmbedding: turnEmbedding,
            excludeIdeaIds,
          })
        }
        console.log(
          `[explorer] thread_centroid_precheck session=${session.id} turn=${turnNumber} state=${threadCentroidClass?.state ?? 'skipped'} thread=${threadCentroidClass?.proposed?.thread_id ?? 'none'} title=${JSON.stringify(threadCentroidClass?.proposed?.title ?? null)}`
        )
        const precheckState: SessionState = {
          ...baseState,
          thread_centroid_precheck: threadCentroidClass,
        }
        session.state = precheckState
        void persistState(session.id, precheckState, supabase)
        console.log(
          `[explorer] closed_posture_precheck session=${session.id} turn=${turnNumber} heuristic=${positionBearing} rpc=${Boolean(positionBearing && turnEmbedding.length)} matches=${closedMatches.length}` +
            (closedMatches[0] ? ` top_sim=${closedMatches[0].similarity.toFixed(3)}` : '')
        )
        turnPositionBearingPrecheck = positionBearingPrecheckFromMatches(
          positionBearing,
          closedMatches.length
        )
        const { patternNotes, updatedTopics: detectedTopics } = patternResult
        updatedTopics = detectedTopics

        const stateForClassifier: SessionState = {
          ...precheckState,
          topics_circled: updatedTopics,
        }

        const ideaIds = retrievedIdeas.map((idea) => idea.id)
        let ideaCreatedAt = new Map<string, string>()
        let ideaRetrievalCounts = new Map<string, number>()
        let ideaLastRetrievedAt = new Map<string, string>()
        let beliefArcsInjection: string | null = null
        let challengedIdeaIds = new Set<string>()
        let thoughtEvolution: Awaited<
          ReturnType<typeof fetchThinkerContext>
        >['thoughtEvolution'] = null
        let priorStats = new Map<string, IdeaRetrievalStats>()

        if (universalContext.intents.length > 1 || universalContext.injection) {
          console.log(
            `[explorer] universal intents=${universalContext.intents.join(',')} force_search=${universalContext.force_web_search} supplemental=${universalContext.supplemental_ideas.length}`
          )
        }

        // retrieveRelevantIdeas already fetched retrieval-stats/contradiction
        // data for semanticIdeas (to drive its own rerank) — reuse that
        // instead of re-querying session_messages/knowledge_graph_edges for
        // ids we already have. Only fetch fresh for supplemental-only ids
        // (from universalContext, which retrieveRelevantIdeas never saw).
        const semanticIds = new Set(semanticIdeas.map((idea) => idea.id))
        const supplementalOnlyIds = ideaIds.filter((id) => !semanticIds.has(id))

        const enrichPromise =
          ideaIds.length > 0
            ? Promise.all([
                supabase.from('ideas').select('id, created_at').in('id', ideaIds),
                supplementalOnlyIds.length > 0
                  ? fetchIdeaRetrievalStats(supabase, session.user_id, supplementalOnlyIds)
                  : Promise.resolve(new Map<string, IdeaRetrievalStats>()),
                fetchThinkerContext(supabase, session.user_id),
                supplementalOnlyIds.length > 0
                  ? fetchIdeasWithContradictionEdges(supabase, session.user_id, supplementalOnlyIds)
                  : Promise.resolve(new Set<string>()),
              ]).then(([ideaDatesResult, supplementalStats, thinkerCtx, supplementalChallenged]) => {
                const retrievedNow = new Date().toISOString()
                ideaCreatedAt = new Map(
                  (ideaDatesResult.data ?? []).map((row) => [
                    row.id as string,
                    row.created_at as string,
                  ])
                )
                // Merged so priorStats/challengedIdeaIds stay fully populated
                // across all of ideaIds — belief-arc.ts's skip-fetch
                // optimization depends on that coverage.
                const stats = new Map<string, IdeaRetrievalStats>([
                  ...semanticResult.priorStats,
                  ...supplementalStats,
                ])
                priorStats = stats
                ideaRetrievalCounts = new Map(
                  ideaIds.map((id) => [id, (stats.get(id)?.count ?? 0) + 1])
                )
                ideaLastRetrievedAt = new Map(ideaIds.map((id) => [id, retrievedNow]))
                thoughtEvolution = thinkerCtx.thoughtEvolution
                challengedIdeaIds = new Set([
                  ...semanticResult.challengedIdeaIds,
                  ...supplementalChallenged,
                ])
              })
            : Promise.resolve()

        const classifierPromise = classifyTurn({
          message,
          recentMessages,
          state: stateForClassifier,
          retrievedIdeas,
          thinkerProfile: session.static_context
            ? (session.static_context.thinker_profile ?? session.static_context.writer_profile ?? null)
            : null,
        })

        const [, classifierOutput] = await Promise.all([enrichPromise, classifierPromise])
        trace.classifierMode = classifierOutput.mode
        const closedTensions = (stateForClassifier.tensions ?? []).filter((item) =>
          ['resolved', 'rejected', 'superseded'].includes(item.status))
        const priorChallenge = (stateForClassifier.tensions ?? []).find((item) => item.status === 'active' || item.status === 'reopened')
        const challengesEnabled = isExplorerEvidenceChallengesEnabled()
        const tensionSources = challengeSources(session.id, turnNumber, message, recentMessages, retrievedIdeas)
        // A carried tension re-earns its proposal only while its user evidence is still present verbatim.
        const carriedIssue = challengesEnabled && priorChallenge && evidenceStillPresent(priorChallenge, tensionSources)
          ? priorChallenge.summary : undefined
        const proposedIssue = classifierOutput.substance_hit?.summary ?? carriedIssue
        const authorizedTension = challengesEnabled && proposedIssue && !baseState.user_requested_no_challenge
          ? await assessChallenge(tensionSources, turnNumber, message, proposedIssue, closedTensions)
          : null
        trace.challengeVerdict = !challengesEnabled ? 'disabled'
          : authorizedTension ? 'eligible'
          : proposedIssue ? 'uncertain' : 'skipped'
        // Stored evidence never grants perpetual authority to challenge on later turns.
        stateForClassifier.tensions = (stateForClassifier.tensions ?? []).map((item) =>
          item.status === 'active' || item.status === 'reopened' ? { ...item, status: 'proposed' as const } : item)
        if (authorizedTension) stateForClassifier.tensions.push(authorizedTension)
        if (!authorizedTension) {
          classifierOutput.substance_hit = null
          if (classifierOutput.mode === 'challenge' && !/\b(critique|challenge|devil.?s advocate|argue against)\b/i.test(message)) classifierOutput.mode = 'explore'
        }
        session.state = stateForClassifier

        const turnMeta = buildTurnStreamMeta(
          retrievedIdeas,
          patternNotes,
          turnNumber,
          ideaCreatedAt,
          ideaRetrievalCounts,
          ideaLastRetrievedAt
        )
        turnMeta.signals = enrichSignalsWithSurprises(turnMeta.signals, challengedIdeaIds)
        // Pause keepalive so it cannot inject a newline into the middle of the
        // meta payload on the wire while this large line is flushing.
        stopKeepalive()
        controller.enqueue(encoder.encode(encodeTurnStreamMetaLine(turnMeta)))
        metaEnqueued = true
        startKeepalive()
        console.log(
          `[explorer] early_meta turn=${turnNumber} session=${session.id} prep_ms=${Date.now() - prepStartedAt} finance_search_pending=${runFinanceSearch}`
        )

        // Await search after meta so the client has stream bytes + keepalive
        // covering the remaining finance wall-clock.
        if (runFinanceSearch) {
          emitStatus('Still checking…', 'results')
        }
        const initialSearch = await searchPromise
        const searchOutput = initialSearch
        if (runFinanceSearch) {
          const miss = Boolean(
            (initialSearch as { finance_results_miss?: boolean }).finance_results_miss
          )
          emitStatus(
            miss
              ? 'Looking deeper into the sources…'
              : 'Grounding the answer in current sources…',
            miss ? 'page' : 'pack'
          )
        }

        const needsAuthorName =
          platformReformat ||
          shouldApplyContentCreationInstructions(message, recentMessages)
        const authorNameRaw = needsAuthorName
          ? await fetchDisplayName(supabase, session.user_id)
          : ''
        const authorName = isUsableDisplayName(authorNameRaw) ? authorNameRaw : null

        const turnPlanBaseRaw = deriveTurnPlan(
          classifierOutput,
          stateForClassifier,
          message,
          session.static_context
            ? (session.static_context.thinker_profile ?? session.static_context.writer_profile ?? null)
            : null,
          recentMessages,
          session.static_context?.content_voice_injection ?? null,
          { displayName: authorName }
        )
        const turnPlanBase = {
          ...turnPlanBaseRaw,
          turn_instructions: appendEvidenceTriageToTurnInstructions(
            turnPlanBaseRaw.turn_instructions,
            turnPlanBaseRaw.matching_agent
          ),
        }
        turnPlanBase.turn_instructions += authorizedTension
          ? `\nSOURCE-CHECKED CHALLENGE: ${JSON.stringify(authorizedTension)}. Ask only if helpful; eligibility is not a requirement to challenge.`
          : '\nNo contradiction has passed source and scope checks for this turn. Answer, explain, or clarify directly. Do not assert an unresolved tension, contradiction, compulsory fork, or a reversal of the user\'s beliefs. Requested critique may examine assumptions without inventing a contradiction.'
        trace.route = turnPlanBase.effective_mode
        trace.verification.checks.push(authorizedTension ? 'challenge_eligible' : 'challenge_not_established')
        if (turnPlanBaseRaw.matching_agent) {
          console.log(
            `[explorer] evidence_triage session=${session.id} turn=${turnNumber} matching_agent=${turnPlanBaseRaw.matching_agent} injected=${turnPlanBase.turn_instructions !== turnPlanBaseRaw.turn_instructions}`
          )
        }

        // Capture / first-turn UX: never blank-buffer turn 1. Lean token budget
        // for open explore; matched personas keep their higher depth budget.
        // Floor / finance gates may re-enable buffering later when verification
        // truly requires a rewrite-before-send path.
        let turnPlanBaseAdjusted = turnPlanBase
        if (turnNumber === 1 && turnPlanBase.buffer_generation) {
          turnPlanBaseAdjusted = { ...turnPlanBase, buffer_generation: false }
          console.log(
            `[explorer] turn1 force stream session=${session.id} (was buffer_generation)`
          )
        }
        if (
          turnNumber === 1 &&
          !turnPlanBaseAdjusted.matching_agent &&
          turnPlanBaseAdjusted.effective_mode !== 'deliver'
        ) {
          const lean = Math.min(turnPlanBaseAdjusted.max_tokens, 2500)
          if (lean < turnPlanBaseAdjusted.max_tokens) {
            turnPlanBaseAdjusted = { ...turnPlanBaseAdjusted, max_tokens: lean }
            console.log(
              `[explorer] turn1 lean max_tokens=${lean} session=${session.id}`
            )
          }
        }

        let turnPlan = turnPlanBaseAdjusted
        const semanticRepeatGuard = !permitsRepeatedResponse(message) && recentMessages.some((m) => m.role === 'assistant' && m.content.length >= 120)
        if (
          shouldDerivePersonalizationAnchors(turnPlanBaseAdjusted.personalization_shape) &&
          !turnPlanBaseAdjusted.skip_personalization_anchors
        ) {
          emitStatus('Gathering context…')
          const shape = turnPlanBaseAdjusted.personalization_shape as Exclude<
            typeof turnPlanBaseAdjusted.personalization_shape,
            'calibrated_reply'
          >
          const personalization = await withTimeoutFallback(
            derivePersonalizationAnchors({
              message,
              state: stateForClassifier,
              staticContext: session.static_context!,
              retrievedIdeas,
              shape,
            }),
            PERSONALIZATION_TIMEOUT_MS,
            () => {
              try {
                return derivePersonalizationAnchorsHeuristic({
                  message,
                  state: stateForClassifier,
                  staticContext: session.static_context!,
                  retrievedIdeas,
                  shape,
                })
              } catch (err) {
                console.warn(
                  '[explorer] personalization heuristic failed:',
                  err instanceof Error ? err.message : err
                )
                return { anchors: [], world_frame: null }
              }
            },
            'personalization'
          )
          turnPlan = {
            ...turnPlanBaseAdjusted,
            personalization_anchors: personalization.anchors,
            world_frame: personalization.world_frame,
            turn_instructions: appendPersonalizationToTurnPlan(
              turnPlanBaseAdjusted.turn_instructions,
              personalization,
              turnPlanBaseAdjusted.personalization_shape
            ),
          }
          console.log(
            `[explorer] shape=${turnPlanBaseAdjusted.personalization_shape} anchors=${personalization.anchors.length} world_frame=${personalization.world_frame?.framework ?? 'none'}`
          )
        }

        // Skip web evidence search during insight prep — it adds 10–30s and blocks first token.
        // Use a heuristic brief from graph anchors so Sonnet can start immediately.
        if (turnPlan.use_insight_prep) {
          const insightBrief = deriveInsightBriefHeuristic({
            message,
            effectiveMode: turnPlan.effective_mode,
            elevation: turnPlan.elevation,
            substanceOverride: turnPlan.substance_override,
            engagement: classifierOutput.engagement,
            state: stateForClassifier,
            staticContext: session.static_context!,
            retrievedIdeas,
            anchors: turnPlan.personalization_anchors,
            worldFrame: turnPlan.world_frame,
          })
          turnPlan = {
            ...turnPlan,
            turn_instructions: appendInsightBriefToTurnPlan(
              turnPlan.turn_instructions,
              insightBrief
            ),
          }
          console.log(
            `[explorer] insight_prep move=${insightBrief.move_type} load_bearing=${insightBrief.load_bearing_graph.length} buffer=${turnPlan.buffer_generation} heuristic=true`
          )
        }

        if (options?.quotedSelection?.text?.trim()) {
          turnPlan = {
            ...turnPlan,
            turn_instructions: `${turnPlan.turn_instructions}\n\n${buildQuotedSelectionInstruction({
              text: options.quotedSelection.text,
              messageIndex: options.quotedSelection.message_index ?? 0,
              role: options.quotedSelection.role ?? 'assistant',
            })}`,
          }
        }

        const parsedTurnAttachments = parseSessionAttachments(options?.attachments)
        const attachmentInstruction = buildAttachmentInstruction(parsedTurnAttachments)
        if (attachmentInstruction) {
          turnPlan = {
            ...turnPlan,
            turn_instructions: `${turnPlan.turn_instructions}\n\n${attachmentInstruction}`,
          }
        }

        const pinnedSessionInstruction = buildPinnedSessionInstruction(pinnedSessionExcerpts)
        if (pinnedSessionInstruction) {
          turnPlan = {
            ...turnPlan,
            turn_instructions: `${turnPlan.turn_instructions}\n\n${pinnedSessionInstruction}`,
          }
        }

        if (options?.turnAction === 'continue') {
          turnPlan = {
            ...turnPlan,
            effective_mode: 'deliver',
            max_tokens: Math.max(turnPlan.max_tokens, 5000),
            copy_ready: true,
            turn_instructions: `${turnPlan.turn_instructions}\n\nCONTINUE (mandatory):
The thinker wants you to continue your previous long-form reply from exactly where it stopped.
Do not repeat what you already wrote. Pick up mid-thought and finish the piece naturally.`,
          }
        }

        if (silenceMatchToPropose) {
          turnPlan = {
            ...turnPlan,
            // Room for complete state_delta including thread_proposal
            max_tokens: Math.max(turnPlan.max_tokens, 1200),
            turn_instructions: `${turnPlan.turn_instructions}\n\n${buildSilenceProposalTurnInstruction(silenceMatchToPropose)}`,
          }
          // Pending is set only after state_delta.thread_proposal is confirmed
          // (see applySilenceProposalFromStateDelta post-stream). Reply text is never modified.
          console.log(
            `[threads/silence] proposing session=${session.id} turn=${turnNumber} thread=${silenceMatchToPropose.thread_id} similarity=${silenceMatchToPropose.similarity.toFixed(4)} via=state_delta.thread_proposal`
          )
        }

        if (actionItemTarget) {
          turnPlan = {
            ...turnPlan,
            // Room for complete state_delta including action_item_proposal
            // (1200 was truncating acknowledge turns mid-delta in Phase 4 e2e)
            max_tokens: Math.max(turnPlan.max_tokens, 2000),
            turn_instructions: `${turnPlan.turn_instructions}\n\n${buildActionItemProposalTurnInstruction(actionItemTarget)}`,
          }
          console.log(
            `[threads/action-item-proposal] instructing session=${session.id} turn=${turnNumber} thread=${actionItemTarget.thread_id} similarity=${actionItemTarget.similarity.toFixed(4)} via=state_delta.action_item_proposal`
          )
        }

        if (financeDetection.isFinanceDomainAsk || financeTurn) {
          const floored = applyFinanceExplorerTokenFloor(turnPlan.max_tokens, {
            codeOrMethodology: financeCodeShape,
          })
          if (floored !== turnPlan.max_tokens) {
            console.log(
              `[explorer] finance max_tokens floor ${turnPlan.max_tokens}→${floored}` +
                (financeCodeShape ? ' code_shape=true' : '')
            )
            turnPlan = { ...turnPlan, max_tokens: floored }
          }
        }

        console.log(
          `[explorer] turn=${turnNumber} session=${session.id} model=${MODEL} mode=${turnPlan.effective_mode} max_tokens=${turnPlan.max_tokens} insight_prep=${turnPlan.use_insight_prep} prep_ms=${Date.now() - prepStartedAt}`
        )

        const includeBeliefArcs =
          turnPlan.injection_tier === 'full' ||
          (turnPlan.injection_tier === 'standard' && turnPlan.elevation !== 'none')

        if (includeBeliefArcs && ideaIds.length > 0) {
          beliefArcsInjection = await buildBeliefArcInjection(
            supabase,
            session.user_id,
            retrievedIdeas,
            message,
            {
              thoughtEvolution,
              priorStats,
              challengedIdeaIds,
            }
          )
        }

        const ambientDigest = platformReformat
          ? { injection: null as string | null }
          : await resolveAmbientDigest(
              supabase,
              session.user_id,
              turnNumber
            )

        const turnContext = {
          static_context: session.static_context!,
          state: stateForClassifier,
          recent_messages: platformReformat
            ? recentMessages.filter(
                (entry) =>
                  entry.role === 'user' &&
                  !isPlatformReformatRequest(entry.content)
              )
            : recentMessages,
          compressed_history: platformReformat ? null : baseState.compressed_history,
          retrieved_ideas: platformReformat ? [] : retrievedIdeas,
          search_results: searchOutput.results.length ? searchOutput.results : null,
          pattern_notes: platformReformat ? [] : patternNotes,
          entry_angle: session.entry_angle,
          entry_type: session.entry_type,
          turn_number: turnNumber,
          current_message: message,
          search_query: searchOutput.query,
          universal_context_injection: platformReformat ? null : universalContext.injection || null,
          project_brief: null as string | null,
          proactive_surfacing_brief: platformReformat
            ? null
            : serializeSurfacingBrief(
                baseState.pending_surfacing,
                turnNumber
              ),
          ambient_digest_brief: platformReformat ? null : ambientDigest.injection,
          thread_centroid_injection: platformReformat
            ? null
            : serializeThreadCentroidPrecheck(threadCentroidClass) || null,
          cross_thread_closed_injection: platformReformat
            ? null
            : serializeCrossThreadClosedMatches(closedMatches) || null,
          pipeline_followup_brief: platformReformat
            ? null
            : serializePipelineFollowups(
                baseState.pending_pipeline_followups
              ),
        } as TurnContextWithMessage

        if (session.project_id) {
          const project = await fetchProjectById(supabase, session.user_id, session.project_id)
          if (project) {
            turnContext.project_brief = serializeProjectBrief(project)
          }
        }

        const serializedStatic = serializeStaticContext(session.static_context!)

        let expertiseBlock = baseState.domain_expertise_block ?? null
        let financeStanceRole: string | null = null
        if (!expertiseBlock) {
          const captureContent =
            session.static_context?.idea_content?.trim() ||
            session.entry_angle ||
            message
          const thinkerProfile = buildThinkerProfileContext(
            getStaticThinkerProfile(session.static_context)
          )
          const domainCtx = await prepareAgentDomainContext({
            supabase,
            ideaId: session.idea_id,
            captureContent,
            pipelineAgent: 'explorer',
            thinkerProfile,
            ephemeral: !session.idea_id,
            supplementalContent: searchOutput.results.length
              ? serializeSearchResults(searchOutput.results, searchOutput.query ?? '')
              : null,
          })
          expertiseBlock = domainCtx.expertiseBlock
          financeStanceRole =
            typeof domainCtx.inputContextFields.specialist_role === 'string'
              ? domainCtx.inputContextFields.specialist_role
              : null
          if (expertiseBlock) {
            baseState.domain_expertise_block = expertiseBlock
            session.state = { ...baseState }
          }
        }

        const stanceAwareFinance = financeModeForStance(financeMessage, financeStanceRole)
        let effectiveFinance = stanceAwareFinance.isFinanceDomainAsk
          ? stanceAwareFinance
          : financeDetection

        // Named watchlists are finance turns even when FINANCE_DOMAIN_RE missed
        // (bare ticker lists like RELIANCE/TCS/INFY with no "stock"/"NSE" word).
        if (financeNamedWatchlist && !effectiveFinance.isFinanceDomainAsk) {
          effectiveFinance = {
            mode: 'technical',
            needsLive: true,
            forceSearch: false,
            signals: [...effectiveFinance.signals, 'named_watchlist'],
            isFinanceDomainAsk: true,
          }
        } else if (financeNamedWatchlist) {
          effectiveFinance = {
            ...effectiveFinance,
            signals: [...effectiveFinance.signals, 'named_watchlist'],
          }
        }

        if (effectiveFinance.isFinanceDomainAsk) {
          const floored = applyFinanceExplorerTokenFloor(turnPlan.max_tokens, {
            codeOrMethodology: financeCodeShape || financeNamedWatchlist,
          })
          if (floored !== turnPlan.max_tokens) {
            console.log(
              `[explorer] finance max_tokens floor ${turnPlan.max_tokens}→${floored}` +
                (financeCodeShape ? ' code_shape=true' : '') +
                (financeNamedWatchlist ? ' named_watchlist=true' : '')
            )
            turnPlan = { ...turnPlan, max_tokens: floored }
          }
        }

        // Decision 1's floor-rule layer (Phase 1), extended in Phase 2 — non-finance
        // turns only. A fresh MANDATORY VERIFICATION instruction forces this turn
        // into buffer_generation (Part D) even if turnPlan originally set it to
        // stream, because the verification gate below needs the full text +
        // groundings before anything reaches the client.
        const financeFreeFloorTurn = !effectiveFinance.isFinanceDomainAsk
        const floor = evaluateResearchFloor(message)
        // True only when a fresh MANDATORY VERIFICATION instruction is injected
        // this turn (not on a cache hit — that substitutes a CACHED VERIFICATION
        // instruction instead, which Part A's grounding requirement doesn't cover,
        // so cache hits are never re-gated this phase; not on suppressAll either).
        let floorGatedTurn = false

        if (financeFreeFloorTurn) {
          let floorInstruction = ''

          if (floor.suppressAll) {
            floorInstruction = floor.instructions.join('\n\n')
          } else if (floor.forceVerify) {
            if (floor.cacheBypass || !floor.matchedClaimText) {
              floorInstruction = floor.instructions.join('\n\n')
              floorGatedTurn = true
            } else {
              // Phase 1 temp key: plain claim text as `metric`, no real entity/period
              // yet — see explorer-claim-cache.ts. Phase 2's groundings supersede this.
              const cached = await getCachedClaim(supabase, session.user_id, '', floor.matchedClaimText, '')
              if (cached) {
                floorInstruction = formatCachedClaimInstruction(cached)
              } else {
                floorInstruction = floor.instructions.join('\n\n')
                floorGatedTurn = true
              }
            }
          } else if (floor.calcRequired) {
            // Phase 3: a pure calc-only turn — neither suppressAll nor
            // forceVerify fired, so floor.instructions contains only the
            // MANDATORY CALCULATION instruction. The suppressAll/forceVerify
            // branches above already carry this instruction too (Part D's
            // withCalcInstruction appends it to whichever branch fires), so
            // this covers only the case where calc is the sole trigger.
            floorInstruction = floor.instructions.join('\n\n')
          }

          if (floorInstruction) {
            turnPlan = {
              ...turnPlan,
              turn_instructions: `${turnPlan.turn_instructions}\n\n${floorInstruction}`,
            }
          }

          // Phase 3 Design decision 2: calcRequired is an independent
          // trigger for floorGatedTurn, regardless of which branch above set
          // floorInstruction (forceVerify, suppressAll, or calc-only) — there
          // is no calc-claim cache, so this is an unconditional OR, not a new
          // cache-check path. Gives calculation groundings the same real
          // Tier 1 coverage + regenerate/disclosure protection web claims
          // already get (see explorer-verification-gate.ts Part E).
          if (floor.calcRequired) floorGatedTurn = true

          if (floorGatedTurn && !turnPlan.buffer_generation) {
            console.log(
              `[explorer] floor gate forcing buffer_generation turn=${turnNumber} session=${session.id} forceVerify=${floor.forceVerify} calcRequired=${floor.calcRequired} — verification gate requires buffered output`
            )
            turnPlan = { ...turnPlan, buffer_generation: true }
          }
          // Decision 7 — floor-flagged live search path: plain-language status
          // (not finance copy). Only when forceVerify is the reason for a search.
          if (floorGatedTurn && floor.forceVerify) {
            emitStatus('Checking that against current sources…')
          }
        }

        let financeLivePack: FinanceLivePack | null = null
        let financeInjection: string | null = null
        // Fix-2: server-authored header + buffer valuation/verdict turns so the
        // user never sees pre-rewrite false listing prose.
        let financeHeader: string | null = null
        let financeClarify: string | null = null
        // FI2: finance turns are buffered for verdict/header gates — except named
        // watchlists, which need native web_search/fetch_page for per-entity volume
        // / trend sources on top of server-fetched quotes.
        const bufferFinanceTurn =
          effectiveFinance.isFinanceDomainAsk && !financeNamedWatchlist

        const namedWatchlistQuoteRows = await namedWatchlistQuotesPromise
        const namedWatchlistQuoteBlock = formatNamedWatchlistQuoteEvidence(
          namedWatchlistQuoteRows
        )
        if (financeNamedWatchlist) {
          const ok = namedWatchlistQuoteRows.filter(
            (r) => r.snapshot.source !== 'unavailable' && r.snapshot.last_price != null
          ).length
          console.log(
            `[explorer] named_watchlist quotes=${namedWatchlistQuoteRows.length} filled=${ok} truncated=${namedWatchlistExtraction.truncated}`
          )
        }

        if (effectiveFinance.isFinanceDomainAsk) {
          const evidence =
            (initialSearch as { finance_evidence?: string }).finance_evidence ||
            (searchOutput.ran
              ? serializeSearchResults(searchOutput.results, searchOutput.query ?? '')
              : '')
          // Always re-resolve Stage A+B from this turn's evidence (incl. PDF IR PAGE FETCH).
          const resolved = await resolveFinanceLivePack({
            supabase,
            ideaId: session.idea_id,
            sessionPack: cachedPack,
            mode: effectiveFinance.mode,
            messageOrCapture: financeAskMessage,
            freshEvidence: evidence || null,
            searchQueries: searchOutput.query
              ? searchOutput.query.split(' | ').map((s) => s.trim()).filter(Boolean)
              : [],
            forceRefresh:
              forceRefresh ||
              /PAGE FETCH\s*\(/i.test(evidence) ||
              /PDF IR\s*\(/i.test(evidence),
            persist: Boolean(session.idea_id),
            retrievalDiagnostics: (initialSearch as {
              finance_retrieval_diagnostics?: import('@/lib/agents/finance-domain/retrieval-diagnostics').FinanceRetrievalDiagnostics
            }).finance_retrieval_diagnostics,
            retrievalTraceId: (initialSearch as {
              finance_retrieval_run?: { trace_id?: string }
            }).finance_retrieval_run?.trace_id ?? null,
          })
          financeLivePack = resolved.pack
          if (
            financeLivePack.source_notes?.some((n) => /RE-RESOLVE/i.test(n)) ||
            /PAGE FETCH\s*\(/i.test(evidence)
          ) {
            emitStatus('Re-verifying the details…', 'pack')
          }
          baseState.finance_live_pack = financeLivePack
          session.state = { ...baseState }

          const closestEntity = resolveFinanceEntityClosest(financeAskMessage)
          const locked = financeEntityIsLocked(entityLock.entity)
          const decisionWithoutCompany =
            isDecisionAsk(message) && !locked && !closestEntity.aliasKey

          if (financeNamedWatchlist) {
            // Multi-name watchlist: quotes + tools path — never exchange-wide disclosure,
            // never thin-pack quote essay for a single missing pack.
            financeInjection = [
              buildExplorerFinancePhraseBlock(effectiveFinance, financeAskMessage),
              namedWatchlistQuoteBlock,
              'TOOLING: web_search and fetch_page are available this turn — use them for volume / source corroboration when a quote row is thin or unavailable. Cite URLs. Do not invent RSI/MACD/SMA.',
            ]
              .filter(Boolean)
              .join('\n\n')
          } else if (closestEntity.needsClarification || decisionWithoutCompany) {
            // Ambiguous / missing company on hold-sell → ask, never invent a verdict.
            financeClarify = closestEntity.needsClarification
              ? formatFinanceEntityClarifyPrompt(closestEntity)
              : 'Which company are you asking hold/sell on? Name the company or ticker — I will not invent a position call without an entity lock.'
            financeInjection = [
              'FINANCE ENTITY CLARIFY (mandatory short path — ambiguous or missing company reference):',
              'Reply with only the clarifying question below, then stop.',
              'Do not assume a listing, do not pull or invent figures, and do not write a hold/sell essay until the thinker confirms the entity.',
              `Clarify question: ${financeClarify}`,
            ].join('\n')
          } else {
            // INTERNAL ONLY — never stream/persist this block to the thinker.
            financeHeader = buildFinanceDeterministicHeader({
              message: financeAskMessage,
              pack: financeLivePack,
              priorEntityHint: cachedPack?.entity ?? financeLivePack?.entity ?? null,
            })
            const headerInjection = [
              'FINANCE HEADER (server-authored — INTERNAL control plane; do NOT paste, quote, or open your reply with this block; never contradict its fields; write the user-facing narrative only):',
              financeHeader,
            ].join('\n')
            const thinShape = buildFinanceThinPackShapeBlock(
              financeLivePack,
              financeAskMessage
            )
            if (thinShape) {
              const capped = thinPackExplorerTokenCap(turnPlan.max_tokens)
              if (capped !== turnPlan.max_tokens) {
                console.log(
                  `[explorer] thin_pack max_tokens ${turnPlan.max_tokens}→${capped} chip=${packChipSummary(financeLivePack)}`
                )
                turnPlan = { ...turnPlan, max_tokens: capped }
              }
            }
            financeInjection = [
              headerInjection,
              buildExplorerFinancePhraseBlock(effectiveFinance, financeAskMessage),
              thinShape,
              buildSharedFinanceHonestyBlocks({
                message: financeAskMessage,
                pack: financeLivePack,
                evidence: financeLivePack?.raw_evidence,
              }),
              resolved.block,
            ]
              .filter(Boolean)
              .join('\n\n')
          }

          if ((initialSearch as { finance_passes?: number }).finance_passes) {
            const splitMeta = initialSearch as {
              finance_passes?: number
              finance_quote_passes?: number
              finance_results_passes?: number
              finance_results_miss?: boolean
            }
            console.log(
              `[explorer] finance split-search passes=${splitMeta.finance_passes} quote=${splitMeta.finance_quote_passes ?? '?'} results=${splitMeta.finance_results_passes ?? '?'} results_miss=${splitMeta.finance_results_miss ?? false} hits=${searchOutput.results.length}`
            )
          }
        }

        const systemPromptParts = buildExplorerSystemPromptParts(
          session,
          serializedStatic,
          turnPlan,
          expertiseBlock,
          worldClock,
          formatDeadlineStatusInjection(activityBrief, worldClock)
        )
        const systemPromptBlocks = toExplorerCachedSystemBlocks(systemPromptParts)
        const cacheableSha16 = createHash('sha256')
          .update(systemPromptParts.cacheableText)
          .digest('hex')
          .slice(0, 16)
        const toolsIdentity = explorerToolsPayloadIdentity(
          floorGatedTurn ||
            turnPlan.matching_agent === 'validator' ||
            (!turnPlan.buffer_generation && !bufferFinanceTurn)
        )
        const logCache = (
          label: string,
          usage: {
            input_tokens?: number | null
            cache_creation_input_tokens?: number | null
            cache_read_input_tokens?: number | null
          } | null | undefined,
          meta?: {
            callDurationMs: number
            toolsPresent: boolean
            toolsJsonSha16: string
            toolsJsonChars: number
            cacheableSha16?: string
          }
        ) =>
          logPromptCacheUsage(label, turnNumber, session.id, usage, {
            toolsPresent: meta?.toolsPresent ?? toolsIdentity.tools_present,
            toolsJsonSha16: meta?.toolsJsonSha16 ?? toolsIdentity.tools_json_sha16,
            toolsJsonChars: meta?.toolsJsonChars ?? toolsIdentity.tools_json_chars,
            callDurationMs: meta?.callDurationMs,
            cacheableSha16: meta?.cacheableSha16 ?? cacheableSha16,
          })

        // Path diagnosis for Decision 12: same sha across turns in one session
        // proves the cacheable string is stable; char count ≈ the write/read budget.
        const toolsForShape = floorGatedTurn || !bufferFinanceTurn
        logPromptCachePrefixShape(turnNumber, session.id, systemPromptParts, {
          tools: toolsForShape,
          hasExtraDynamic: false,
          callSite: turnPlan.buffer_generation
            ? floorGatedTurn
              ? 'pre_call_buffered_floor'
              : 'pre_call_buffered_other'
            : 'pre_call_stream',
        })
        // Tools offered this turn; recordTool below adds the ones actually called.
        for (const name of toolsIdentity.tools_names.split(',')) trace.recordTool(name)
        console.log(
          `[explorer] prompt_cache_tools_identity turn=${turnNumber} session=${session.id} wall_iso=${new Date().toISOString()} tools_present=${toolsIdentity.tools_present} tools_json_sha16=${toolsIdentity.tools_json_sha16} tools_json_chars=${toolsIdentity.tools_json_chars} tools_names=${toolsIdentity.tools_names} cacheable_sha16=${cacheableSha16}`
        )

        const userMessageContext = {
          ...turnContext,
          belief_arcs_injection: beliefArcsInjection,
          force_inject_search: effectiveFinance.isFinanceDomainAsk,
          finance_injection: financeInjection,
          search_results:
            effectiveFinance.isFinanceDomainAsk &&
            !searchOutput.results.length &&
            financeLivePack?.raw_evidence
              ? [
                  {
                    title: 'Cached finance live pack',
                    url: 'session:finance_live_pack',
                    excerpt: financeLivePack.raw_evidence.slice(0, 1500),
                  },
                ]
              : turnContext.search_results,
        }

        let userMessage = buildTurnUserMessage(userMessageContext, turnPlan)

        if (!options?.dryRun) {
          persistenceHandles = await beginTurnPersistence(
            supabase,
            session,
            turnNumber,
            message,
            retrievedIdeas,
            searchOutput
          )
        }

        // Checkpoint 2 — last mutable prompt point before generation.
        // Mint+reply only: bounded wait for Tagger similar edges (Tier 1).
        // Timeout → proceed on Tier 0. Connector (Tier 2) is never live-injected.
        const mintedIdeaId = options?.mintedIdeaId?.trim() || null
        if (mintedIdeaId) {
          try {
            const grounding = await awaitMintedIdeaSimilarGrounding({
              supabase,
              userId: session.user_id,
              ideaId: mintedIdeaId,
              excludeIdeaIds: [
                mintedIdeaId,
                ...retrievedIdeas.map((idea) => idea.id),
              ],
              waitMs: options?.tier1WaitMs,
            })
            logMintReplyTier1Grounding({
              sessionId: session.id,
              turnNumber,
              ideaId: mintedIdeaId,
              grounding,
            })
            turnGroundingOutcome = groundingOutcomeFromTier1(
              mintedIdeaId,
              grounding.status
            )
            if (grounding.ideas.length > 0) {
              const folded = mergeRetrievedIdeas(
                userMessageContext.retrieved_ideas,
                grounding.ideas
              )
              turnContext.retrieved_ideas = folded
              userMessageContext.retrieved_ideas = folded
              userMessage = buildTurnUserMessage(userMessageContext, turnPlan)
            }
          } catch (err) {
            console.error('[explorer] mint_reply_tier1_grounding failed:', err)
            turnGroundingOutcome = 'tier0_only'
          }
        }

        if (!options?.dryRun && persistenceHandles) {
          await stampTurnGroundingOutcome({
            supabase,
            session,
            assistantMessageId: persistenceHandles.assistantMessageId,
            turnNumber,
            ideaId: mintedIdeaId,
            groundingOutcome: turnGroundingOutcome,
            positionBearingPrecheck: turnPositionBearingPrecheck,
            matchingAgent: turnPlan.matching_agent,
          })
        }

        const aborted = () => options?.abortSignal?.aborted === true
        const userContent = buildExplorerUserContent(userMessage, parsedTurnAttachments)
        if (Array.isArray(userContent)) {
          const visionImages = userContent.filter((part) => part.type === 'image').length
          console.log(`[explorer] vision_images=${visionImages}`)
        }

        if (persistenceHandles) {
          controller.enqueue(encoder.encode(encodeTurnStreamStatusLine({
            v: 1,
            label: 'Writing your response…',
            step: 'write',
            attempt: {
              assistantMessageId: persistenceHandles.assistantMessageId,
              turnNumber,
            },
          })))
        }

        if (effectiveFinance.isFinanceDomainAsk || runFinanceSearch) {
          emitStatus('Writing…', 'write')
        }

        // Populated from BOTH the streaming branch and the buffer_generation branch
        // (Phase 2 forces floor.forceVerify turns into buffer_generation) — used
        // for Part F's post-branch claim-cache write below.
        const capturedWebSearchResults: CapturedWebSearchResult[] = []

        // Part E — cost ceiling tracking. Scope: floor-gated turns
        // (main call, Tier 2, regenerate — Phase 2), AND any turn where a
        // client tool (calculate / fetch_page) triggers a multi-call loop
        // (streaming or buffered). Ordinary single-response turns never
        // touch this. fetch_page uses the SAME MAX_TURN_COST_USD path
        // (Decision 13) — content returned is billed on the next Sonnet
        // continuation as input tokens via onContinuationCost/addTurnCost.
        let turnCostUsd = 0
        const addTurnCost = (
          usage: { inputTokens: number; outputTokens: number },
          price: { input: number; output: number },
          label: string
        ) => {
          const cost = estimateCostUsd(usage, price)
          turnCostUsd += cost
          trace.tokens.input = (trace.tokens.input ?? 0) + usage.inputTokens
          trace.tokens.output = (trace.tokens.output ?? 0) + usage.outputTokens
          console.log(
            `[explorer] turn_cost_add turn=${turnNumber} session=${session.id} call=${label} in=${usage.inputTokens} out=${usage.outputTokens} cost_usd=${cost.toFixed(4)} cumulative_usd=${turnCostUsd.toFixed(4)}`
          )
        }
        const turnCostTripped = () => turnCostUsd > MAX_TURN_COST_USD

        if (semanticRepeatGuard) turnPlan = { ...turnPlan, buffer_generation: true }

        if (turnPlan.buffer_generation) {
          let bufferedResult: BufferedGenerationResult
          try {
            bufferedResult = await completeBufferedExplorerMessage(
              systemPromptParts,
              userContent,
              turnPlan.max_tokens,
              turnPlan.calibrated_word_limit,
              {
                tools:
                  floorGatedTurn || turnPlan.matching_agent === 'validator',
                cacheableSha16,
                trace,
                onPromptCacheUsage: (label, usage, meta) => logCache(label, usage, meta),
              }
            )
            if (!permitsRepeatedResponse(message) && (isRepeatedResponse(bufferedResult.cleanText, recentMessages) ||
              await isSemanticRepeatedResponse(bufferedResult.cleanText, recentMessages, message))) {
              trace.repetition.detected = true
              emitStatus('Revisiting the latest question…')
              const retried = await completeBufferedExplorerMessage(
                systemPromptParts, userContent, turnPlan.max_tokens, turnPlan.calibrated_word_limit,
                { tools: floorGatedTurn || turnPlan.matching_agent === 'validator', cacheableSha16, trace,
                  extraInstruction: REPETITION_RECOVERY_INSTRUCTION }
              )
              if (isRepeatedResponse(retried.cleanText, recentMessages) || await isSemanticRepeatedResponse(retried.cleanText, recentMessages, message)) {
                throw new Error('EXPLORER_REPETITION')
              }
              bufferedResult = retried
              trace.repetition.repaired = true
            }
            if (turnPlan.matching_agent === 'validator' && bufferedResult.rawText.trim()) {
              const webGroundingCount = bufferedResult.groundings.filter(
                (g) => g.source_type === 'web'
              ).length
              const researched = hadExternalResearchThisTurn({
                searchRan: searchOutput.ran,
                webSearchToolUseCount: bufferedResult.webSearchToolUseCount,
                fetchPageToolUseCount: bufferedResult.fetchPageToolUseCount,
                capturedWebSearchCount: bufferedResult.capturedWebSearchResults.length,
                webGroundingCount,
              })
              if (!researched) {
                console.log(
                  `[explorer] unsourced_external_stats skip reason=no_external_research turn=${turnNumber} session=${session.id} search_ran=${searchOutput.ran} web_search=${bufferedResult.webSearchToolUseCount} fetch_page=${bufferedResult.fetchPageToolUseCount} web_groundings=${webGroundingCount}`
                )
              } else {
                for (let pass = 0; pass < 2; pass++) {
                  const { cleanText: draftClean } = parseStateDelta(bufferedResult.rawText)
                  const unsourced = findUnsourcedExternalStats(draftClean)
                  if (unsourced.length === 0) break
                  if (unsourced.length === 1) {
                    const labeled = applyUnsourcedStatsDropOrLabel(draftClean, unsourced)
                    bufferedResult = {
                      ...bufferedResult,
                      cleanText: labeled,
                      rawText: spliceCleanTextPreservingStateDelta(
                        bufferedResult.rawText,
                        labeled
                      ),
                    }
                    console.warn(
                      `[explorer] unsourced_external_stats turn=${turnNumber} session=${session.id} pass=${pass + 1} n=1 tokens=${unsourced.join(',')} action=drop_or_label`
                    )
                    continue
                  }
                  console.warn(
                    `[explorer] unsourced_external_stats turn=${turnNumber} session=${session.id} pass=${pass + 1} n=${unsourced.length} tokens=${unsourced.join(',')} action=rewrite`
                  )
                  bufferedResult = await completeBufferedExplorerMessage(
                    systemPromptParts,
                    userContent,
                    turnPlan.max_tokens,
                    turnPlan.calibrated_word_limit,
                    {
                      tools: true,
                      cacheableSha16,
                      trace,
                      extraInstruction: buildUnsourcedStatsRewriteInstruction(unsourced),
                      onPromptCacheUsage: (label, usage, meta) =>
                        logCache(`unsourced_rewrite_${label}`, usage, meta),
                    }
                  )
                }
              }
            }
          } finally {
            startKeepalive()
          }
          fullText = bufferedResult.rawText

          // Phase 5: accumulate successful fetch_page evidence across main +
          // regenerate buffered generations for Tier 1 (URL validity) and
          // Tier 2 (grade against real tool_result text).
          const successfulFetches: CapturedFetchPageEvidence[] = []

          if (floorGatedTurn) {
            capturedWebSearchResults.push(...bufferedResult.capturedWebSearchResults)
            successfulFetches.push(...bufferedResult.successfulFetches)
            addTurnCost(bufferedResult.usage, SONNET_PRICE_PER_MTOK, 'main')

            console.log(
              `[explorer] verification_gate turn=${turnNumber} session=${session.id} floor_claim_count=${floor.instructions.length} web_search_tool_use_count=${bufferedResult.webSearchToolUseCount} calc_tool_use_count=${bufferedResult.calcToolUseCount} fetch_page_tool_use_count=${bufferedResult.fetchPageToolUseCount} successful_fetch_urls=${successfulFetches.reduce((n, f) => n + f.urls.length, 0)} groundings=${bufferedResult.groundings.length}`
            )

            // Per-claim outcomes are re-mapped against the FINAL visible text below,
            // so what is persisted matches what the user actually sees.
            let finalClaimGroundings: Grounding[] = []
            let finalClaimFailures: Array<{ claim: string; claim_id?: string; verdict?: Tier2Verdict }> = []

            if (!isExplorerSelectiveVerificationEnabled()) {
              trace.verification.status = 'not_run'
              console.log(
                `[explorer] verification_gate_disabled turn=${turnNumber} session=${session.id}`
              )
            } else if (turnCostTripped()) {
              fullText = VERIFICATION_UNAVAILABLE_MESSAGE
              console.warn(
                `[explorer] cost_ceiling tripped before tier1 turn=${turnNumber} session=${session.id} cost_usd=${turnCostUsd.toFixed(4)} ceiling=${MAX_TURN_COST_USD} — withholding unverified draft`
              )
            } else {
              const tier1 = runTier1Check(
                bufferedResult.groundings,
                capturedWebSearchResults,
                retrievedIdeas,
                true,
                successfulFetches,
                bufferedResult.cleanText
              )
              const tier1Survivors = bufferedResult.groundings.filter(
                (g) => g.source_type !== 'calculation' && !groundingFailed(g, tier1.failures)
              )

              let tier2: Tier2Result = { passed: true, failures: [], usage: null }
              if (!turnCostTripped()) {
                tier2 = await runTier2Check(tier1Survivors, successfulFetches, retrievedIdeas, capturedWebSearchResults)
                if (tier2.usage) addTurnCost(tier2.usage, HAIKU_PRICE_PER_MTOK, 'tier2')
              } else {
                console.warn(`[explorer] cost_ceiling tripped before tier2 turn=${turnNumber} session=${session.id} — skipping tier2`)
              }

              const gateFailed = !tier1.passed || !tier2.passed
              trace.verification.status = gateFailed ? 'flagged' : 'passed'
              trace.verification.checks.push(...tier2.failures.map((failure) => failure.verdict))
              finalClaimGroundings = bufferedResult.groundings
              finalClaimFailures = [...tier1.failures, ...tier2.failures]
              console.log(
                `[explorer] regenerate_decision turn=${turnNumber} session=${session.id} gate_failed=${gateFailed} cost_tripped=${turnCostTripped()}`
              )

              if (gateFailed && !turnCostTripped()) {
                const allFailures = [
                  ...tier1.failures.map((f) => ({ claim: f.claim, reason: f.reason })),
                  ...tier2.failures.map((f) => ({ claim: f.claim, reason: f.reason })),
                ]
                const regenerateInstruction = [
                  'VERIFICATION FAILURE — REGENERATE (mandatory):',
                  'Revise the previous answer coherently. Keep supported explanations and independently supported paragraphs. Correct, qualify, or remove flagged claims and any conclusions that depend on them. A missing source or unavailable verifier does not establish falsehood. Open real source text with fetch_page where necessary. Return fresh groundings with exact response_span for EVERY retained factual claim subject to verification. Do not invent a new conflict or repeat a failed claim.',
                  `Previous answer: ${bufferedResult.cleanText}`,
                  ...allFailures.map((f) => formatVerificationFailureLine(f)),
                ].join('\n')

                // Decision 7 — verification-gate regenerate (plain language only).
                emitStatus('Double-checking a detail before I answer…')
                // Keepalive may already be running for floor-gated turns (see
                // finally above); startKeepalive is idempotent.
                startKeepalive()

                console.log(`[explorer] verification_regenerate turn=${turnNumber} session=${session.id} failing_claims=${allFailures.length}`)

                const regenerated = await completeBufferedExplorerMessage(
                  systemPromptParts,
                  userContent,
                  turnPlan.max_tokens,
                  turnPlan.calibrated_word_limit,
                  {
                    tools: true,
                    cacheableSha16,
                    trace,
                    extraInstruction: regenerateInstruction,
                    onPromptCacheUsage: (label, usage, meta) =>
                      logCache(`regenerate_${label}`, usage, meta),
                  }
                )
                capturedWebSearchResults.push(...regenerated.capturedWebSearchResults)
                successfulFetches.push(...regenerated.successfulFetches)
                addTurnCost(regenerated.usage, SONNET_PRICE_PER_MTOK, 'regenerate')

                // Keep rawText (incl. state_delta) — cleanText alone drops
                // action_item_proposal / thread_proposal (Phase 4 / Phase 7).
                const finalText = regenerated.rawText
                let stillFailingClaims: string[] = []
                let safePartial: string | null = null

                if (!turnCostTripped()) {
                  const regenTier1 = runTier1Check(
                    regenerated.groundings,
                    capturedWebSearchResults,
                    retrievedIdeas,
                    true,
                    successfulFetches,
                    regenerated.cleanText
                  )
                  const regenTier1Survivors = regenerated.groundings.filter(
                    (g) => g.source_type !== 'calculation' && !groundingFailed(g, regenTier1.failures)
                  )
                  let regenTier2: Tier2Result = { passed: true, failures: [], usage: null }
                  if (!turnCostTripped()) {
                    regenTier2 = await runTier2Check(regenTier1Survivors, successfulFetches, retrievedIdeas, capturedWebSearchResults)
                    if (regenTier2.usage) addTurnCost(regenTier2.usage, HAIKU_PRICE_PER_MTOK, 'tier2_regenerate')
                  }
                  stillFailingClaims = [
                    ...regenTier1.failures.map((f) => f.claim),
                    ...regenTier2.failures.map((f) => f.claim),
                  ]
                  safePartial = retainVerifiedParagraphs(regenerated.cleanText, regenerated.groundings,
                    [...regenTier1.failures, ...regenTier2.failures])
                  trace.verification.status = stillFailingClaims.length ? 'flagged' : 'passed'
                  trace.verification.checks.push(...regenTier2.failures.map((failure) => failure.verdict))
                  finalClaimGroundings = regenerated.groundings
                  finalClaimFailures = [...regenTier1.failures, ...regenTier2.failures]
                  console.log(
                    `[explorer] regenerate_result turn=${turnNumber} session=${session.id} still_failing=${stillFailingClaims.length}`
                  )
                } else {
                  stillFailingClaims = ['verification incomplete']
                  console.warn(
                    `[explorer] cost_ceiling tripped during regenerate re-check turn=${turnNumber} session=${session.id} — withholding unverified regenerated draft`
                  )
                }

                // Do not retain the failed draft's cognitive delta or expose
                // internal claim placeholders to the user.
                fullText = stillFailingClaims.length > 0
                  ? safePartial ?? VERIFICATION_UNAVAILABLE_MESSAGE
                  : finalText
              } else if (gateFailed && turnCostTripped()) {
                // The cost ceiling ends recovery; an unverified draft is withheld.
                fullText = VERIFICATION_UNAVAILABLE_MESSAGE
              }
            }

            // Salvage / withhold changed what survives — claims dropped from the
            // visible answer are recorded as removed_from_final, not as failures.
            trace.recordVerificationClaims(claimRecordsFromGate(finalClaimGroundings, finalClaimFailures,
              parseStateDelta(fullText).cleanText))
            for (const result of capturedWebSearchResults) if (result.url) trace.recordWebSource(result.url)

            console.log(
              `[explorer] turn_cost_final turn=${turnNumber} session=${session.id} cost_usd=${turnCostUsd.toFixed(4)} ceiling=${MAX_TURN_COST_USD} tripped=${turnCostTripped()}`
            )
          }

          if (bufferFinanceTurn && fullText.trim()) {
            // Fix-2: rewrite before send. Header stays internal — never prepend.
            const gated = applyFinanceOutputGate({
              text: fullText,
              message: financeAskMessage,
              pack: financeLivePack,
            })
            if (!options?.dryRun) await persistFinanceOutputGateRun(supabase, {
              gateRunId: gated.gateRunId,
              userId: session.user_id,
              ideaId: session.idea_id,
              agent: 'explorer',
              resultOk: gated.ok,
              violations: gated.violations,
              pack: financeLivePack,
              policyVersion: gated.policyVersion,
              deploymentSha: gated.deploymentSha,
            })
            if (!gated.ok) {
              console.warn(
                `[explorer] finance_buffered_gate fail session=${session.id} rewritten=${gated.rewritten} codes=${gated.violations.map((v) => v.code).join(',')}`
              )
            }
            fullText = stripFinanceHeaderFromUserText(gated.rewrittenText.trim())
          }
          if (!fullText.trim()) {
            fullText =
              'I could not finish a live-gated answer for this finance ask (search or pack was thin). Retry, or narrow to quote-only / fundamentals-only.'
          }

          if (!aborted()) {
            // Client must never see <state_delta>; post-stream still needs raw fullText.
            const { cleanText: clientVisible } = parseStateDelta(fullText)
            controller.enqueue(encoder.encode(clientVisible))
            bodyEnqueued = true
          }
        } else {
          const prefixState: { value: 'hold' | 'repeat' | 'release' } = {
            value: permitsRepeatedResponse(message) || recentMessages.length === 0 ? 'release' : 'hold',
          }
          await runExplorerStreamWithToolLoop({
            initialMessages: [{ role: 'user', content: userContent }],
            system: systemPromptBlocks,
            maxTokens: turnPlan.max_tokens,
            // Part D: Sonnet holds web_search natively and calls it mid-stream
            // on its own judgment (Decision 1); calculate (Phase 3) and
            // fetch_page (Phase 5 / Decision 13) are client-executed via the
            // same tool loop. Finance turns keep their own pipeline.
            includeTools: !bufferFinanceTurn,
            onWebSearchToolUseStart: () => {
              console.log(`[explorer] web_search_tool_use turn=${turnNumber} session=${session.id}`)
            },
            onWebSearchResults: (results) => {
              capturedWebSearchResults.push(...results)
              trace.recordTool('web_search')
              for (const result of results) if (result.url) trace.recordWebSource(result.url)
              console.log(
                `[explorer] web_search_tool_result turn=${turnNumber} session=${session.id} count=${results.length}`
              )
            },
            onClientToolUse: (name) => {
              trace.recordTool(name)
              console.log(`[explorer] ${name}_tool_use turn=${turnNumber} session=${session.id}`)
            },
            onContinuationCost: (usage) => {
              // Same MAX_TURN_COST_USD tracker as floor-gated turns (Gap 1 /
              // Decision 13). Label is generic: continuation may follow
              // calculate, fetch_page, or pause_turn web_search.
              addTurnCost(usage, SONNET_PRICE_PER_MTOK, 'tool_loop_stream')
            },
            onPromptCacheUsage: (label, usage, meta) => logCache(label, usage, meta),
            cacheableSha16,
            aborted,
            costTripped: turnCostTripped,
            onText: (text) => {
              fullText += text
              if (prefixState.value === 'hold') prefixState.value = repeatedPrefixState(parseStateDelta(fullText).cleanText, recentMessages)

              // Fix-2: buffered finance turns never forward raw model deltas —
              // the header + rewritten body are enqueued in one shot below.
              if (!stopForwarding && !bufferFinanceTurn && prefixState.value === 'release') {
                const { chunk, clientSentLength: nextSent, stopForwarding: stop } =
                  getClientForwardChunk(fullText, clientSentLength)
                clientSentLength = nextSent
                stopForwarding = stop
                if (chunk) {
                  controller.enqueue(encoder.encode(chunk))
                  bodyEnqueued = true
                }
              }
            },
          })

          if (!aborted() && (prefixState.value === 'repeat' ||
              (prefixState.value === 'hold' && isRepeatedResponse(parseStateDelta(fullText).cleanText, recentMessages)))) {
            emitStatus('Revisiting the latest question…')
            const retried = await completeBufferedExplorerMessage(
              systemPromptParts, userContent, turnPlan.max_tokens, turnPlan.calibrated_word_limit,
              { tools: !bufferFinanceTurn, cacheableSha16, trace, extraInstruction: REPETITION_RECOVERY_INSTRUCTION }
            )
            if (isRepeatedResponse(retried.cleanText, recentMessages)) {
              fullText = ''
              throw new Error('EXPLORER_REPETITION')
            }
            fullText = retried.rawText
            capturedWebSearchResults.push(...retried.capturedWebSearchResults)
            addTurnCost(retried.usage, SONNET_PRICE_PER_MTOK, 'repetition_recovery')
          }

          // Buffered finance turns keep the keepalive running until persist
          // commits, not merely until the body is on the wire.
          if (!stopForwarding && !aborted() && !bufferFinanceTurn) {
            let remaining = fullText.slice(clientSentLength)
            const tagIndex = stateDeltaOpenIndex(remaining)
            if (tagIndex >= 0) {
              remaining = remaining.slice(0, tagIndex)
            } else {
              remaining = trimPartialStateDeltaSuffix(remaining)
            }
            if (remaining) {
              controller.enqueue(encoder.encode(remaining))
              clientSentLength += remaining.length
              bodyEnqueued = true
            }
          }

          // Streaming path previously only logged truncation — continue once so
          // finance/long replies are not committed mid-sentence (e.g. "If you meant Clean").
          if (!aborted()) {
            const { cleanText: firstClean } = parseStateDelta(fullText)
            if (looksTruncated(firstClean)) {
              console.warn(
                `[explorer] streaming truncation recovery turn=${turnNumber} session=${session.id} chars=${firstClean.length} max_tokens=${turnPlan.max_tokens}`
              )
              const contMax =
                turnPlan.matching_agent === 'validator'
                  ? Math.max(STREAM_TRUNCATION_CONTINUE_TOKENS, turnPlan.max_tokens)
                  : Math.max(
                      STREAM_TRUNCATION_CONTINUE_TOKENS,
                      Math.min(turnPlan.max_tokens, 4000)
                    )

              // Client already has firstClean (minus any leaked state_delta). Resume from there.
              fullText = firstClean
              clientSentLength = Math.min(clientSentLength, firstClean.length)
              stopForwarding = false
              let continuation = ''

              await runExplorerStreamWithToolLoop({
                initialMessages: [
                  { role: 'user', content: userContent },
                  { role: 'assistant', content: firstClean },
                  {
                    role: 'user',
                    content:
                      'Continue exactly from where you stopped. Do not repeat. Finish the incomplete sentence and the rest of the reply.',
                  },
                ],
                system: toExplorerCachedSystemBlocks(
                  systemPromptParts,
                  STREAM_TRUNCATION_CONTINUE_INSTRUCTION
                ),
                maxTokens: contMax,
                // Mirror the main call's tool access so a truncated search- or
                // calculation-driven reply doesn't silently lose tool access
                // on continuation.
                includeTools: !bufferFinanceTurn,
                onWebSearchToolUseStart: () => {
                  console.log(`[explorer] web_search_tool_use turn=${turnNumber} session=${session.id} recovery=true`)
                },
                onWebSearchResults: (results) => {
                  capturedWebSearchResults.push(...results)
                  console.log(
                    `[explorer] web_search_tool_result turn=${turnNumber} session=${session.id} recovery=true count=${results.length}`
                  )
                },
                onClientToolUse: (name) => {
                  console.log(
                    `[explorer] ${name}_tool_use turn=${turnNumber} session=${session.id} recovery=true`
                  )
                },
                onContinuationCost: (usage) => {
                  addTurnCost(usage, SONNET_PRICE_PER_MTOK, 'tool_loop_stream_recovery')
                },
                onPromptCacheUsage: (label, usage, meta) =>
                  logCache(`recovery_${label}`, usage, meta),
                cacheableSha16,
                aborted,
                costTripped: turnCostTripped,
                onText: (text) => {
                  continuation += text
                  const combined = firstClean + continuation
                  fullText = combined
                  if (!stopForwarding && !bufferFinanceTurn) {
                    const { chunk, clientSentLength: nextSent, stopForwarding: stop } =
                      getClientForwardChunk(combined, clientSentLength)
                    clientSentLength = nextSent
                    stopForwarding = stop
                    if (chunk) {
                      controller.enqueue(encoder.encode(chunk))
                    }
                  }
                },
              })

              if (!stopForwarding && !aborted() && !bufferFinanceTurn) {
                let remaining = fullText.slice(clientSentLength)
                const tagIndex = stateDeltaOpenIndex(remaining)
                if (tagIndex >= 0) {
                  remaining = remaining.slice(0, tagIndex)
                } else {
                  remaining = trimPartialStateDeltaSuffix(remaining)
                }
                if (remaining) {
                  controller.enqueue(encoder.encode(remaining))
                }
              }

              const { cleanText: recovered } = parseStateDelta(fullText)
              if (looksTruncated(recovered)) {
                console.warn(
                  `[explorer] response still truncated after recovery turn=${turnNumber} session=${session.id} chars=${recovered.length}`
                )
              }
            }
          }

          // Fix-2: buffered finance turn — gate/rewrite, then enqueue body only.
          // FINANCE HEADER is prompt-internal; never stream or persist it.
          if (bufferFinanceTurn) {
            const { cleanText } = parseStateDelta(fullText)
            const gated = fullText.trim()
              ? applyFinanceOutputGate({
                  text: cleanText,
                  message: financeAskMessage,
                  pack: financeLivePack,
                })
              : null
            if (gated && !options?.dryRun) {
              await persistFinanceOutputGateRun(supabase, {
                gateRunId: gated.gateRunId,
                userId: session.user_id,
                ideaId: session.idea_id,
                agent: 'explorer',
                resultOk: gated.ok,
                violations: gated.violations,
                pack: financeLivePack,
                policyVersion: gated.policyVersion,
                deploymentSha: gated.deploymentSha,
              })
            }
            if (gated && !gated.ok) {
              console.warn(
                `[explorer] finance_buffered_gate fail session=${session.id} rewritten=${gated.rewritten} codes=${gated.violations.map((v) => v.code).join(',')}`
              )
            }
            let visible = stripFinanceHeaderFromUserText(
              (gated?.rewrittenText ?? cleanText).trim()
            )
            if (!visible.trim()) {
              visible =
                'I could not finish a live-gated answer for this finance ask (search or pack was thin). Retry, or narrow to quote-only / fundamentals-only.'
            }
            if (!aborted()) {
              controller.enqueue(encoder.encode(visible))
              bodyEnqueued = true
            }
            // Persist body only (header never stored as user-facing text)
            const tagIndex = stateDeltaOpenIndex(fullText)
            fullText =
              tagIndex >= 0
                ? `${visible}\n\n${fullText.slice(tagIndex)}`
                : visible
          }
        }

        // Part F: cache what Sonnet actually verified this turn, keyed by the
        // Phase-1 temporary plain-text claim key (see explorer-claim-cache.ts).
        // Runs once here regardless of which branch produced the turn (streaming
        // or buffer_generation) — Phase 2 forces floor.forceVerify turns into
        // buffer_generation, so this can no longer live inside the streaming
        // branch alone (it would silently stop firing for the turns it exists to
        // cover). Written even on an OVERRIDE ("check the latest") — that only
        // skips the *read* earlier, not the write, so a later normal ask of the
        // same claim still hits the cache. Skipped on dryRun (fixture replay /
        // regression tests), matching every other persistence write in this fn.
        if (
          financeFreeFloorTurn &&
          !options?.dryRun &&
          !aborted() &&
          floor.forceVerify &&
          !floor.suppressAll &&
          floor.matchedClaimText &&
          fullText !== VERIFICATION_UNAVAILABLE_MESSAGE &&
          capturedWebSearchResults.length > 0
        ) {
          await setCachedClaim(
            supabase,
            session.user_id,
            '',
            floor.matchedClaimText,
            '',
            'live_volatile',
            capturedWebSearchResults
          )
        }

        if (!options?.dryRun) {
          const streamStatus = aborted() ? 'partial' : 'complete'
          if (streamStatus === 'partial') {
            console.warn(
              `[explorer] turn aborted mid-stream turn=${turnNumber} session=${session.id} chars=${fullText.length}`
            )
          }
          if (looksTruncated(fullText) && streamStatus === 'complete') {
            console.warn(
              `[explorer] response looks truncated at max_tokens turn=${turnNumber} session=${session.id} chars=${fullText.length} max_tokens=${turnPlan.max_tokens}`
            )
          }

          // Fix-1 / R3: finance claim contract — REWRITE body against pack/compute.
          // R3: never stream CORRECTION footer; logs only via correctionFooter.
          // Fix-2 buffered turns were already gated+rewritten before enqueue.
          if (
            streamStatus === 'complete' &&
            effectiveFinance.isFinanceDomainAsk &&
            !bufferFinanceTurn &&
            fullText.trim()
          ) {
            const { cleanText } = parseStateDelta(fullText)
            const gated = applyFinanceOutputGate({
              text: cleanText,
              message: financeAskMessage,
              pack: financeLivePack,
            })
            await persistFinanceOutputGateRun(supabase, {
              gateRunId: gated.gateRunId,
              userId: session.user_id,
              ideaId: session.idea_id,
              agent: 'explorer',
              resultOk: gated.ok,
              violations: gated.violations,
              pack: financeLivePack,
              policyVersion: gated.policyVersion,
              deploymentSha: gated.deploymentSha,
            })
            if (!gated.ok) {
              console.warn(
                `[explorer] finance_output_gate fail session=${session.id} rewritten=${gated.rewritten} codes=${gated.violations.map((v) => v.code).join(',')}`
              )
            }
            // Always strip accidental FINANCE HEADER paste; never user-facing
            const bodyOnly = stripFinanceHeaderFromUserText(gated.rewrittenText)
            const deltaIdx = fullText.indexOf('<state_delta>')
            fullText =
              deltaIdx >= 0 ? `${bodyOnly}\n${fullText.slice(deltaIdx)}` : bodyOnly
          }

          // Silence synthesis: set pending only when state_delta.thread_proposal
          // was set — never modify Explorer reply text (Option 2 UI surfacing).
          if (streamStatus === 'complete') {
            const { delta: silenceDelta } = parseStateDelta(fullText)
            const applied = applySilenceProposalFromStateDelta({
              delta: silenceDelta,
              expected: silenceMatchToPropose,
              contributionText: message,
              turnNumber,
            })
            if (applied.outcome === 'pending_set') {
              silenceProposalStateTouched = true
              nextPendingSilence = applied.pending
              console.log(
                `[threads/silence] proposal_from_delta session=${session.id} turn=${turnNumber} outcome=${applied.outcome} thread=${applied.pending?.thread_id ?? '?'}`
              )
            } else if (silenceMatchToPropose) {
              console.log(
                `[threads/silence] proposal_from_delta session=${session.id} turn=${turnNumber} outcome=${applied.outcome} expected_thread=${silenceMatchToPropose.thread_id}`
              )
            }

            // Action-item proposal: pending only from state_delta; never auto-accept.
            if (actionItemTarget) {
              const aiApplied = applyActionItemProposalFromStateDelta({
                delta: silenceDelta,
                target: actionItemTarget,
                turnNumber,
              })
              if (aiApplied.outcome === 'pending_set') {
                actionItemProposalStateTouched = true
                nextPendingActionItem = aiApplied.pending
              }
              console.log(
                `[threads/action-item-proposal] from_delta session=${session.id} turn=${turnNumber} outcome=${aiApplied.outcome} thread=${actionItemTarget.thread_id}`
              )
            }
          }

          if (streamStatus === 'partial' && persistenceHandles) {
            await partialTurnPersistence(
              supabase,
              session,
              persistenceHandles,
              fullText,
              updatedTopics
            )
          } else {
            deferredExplorerLiveWrite = await runPostStreamProcessing({
              session,
              turnNumber,
              message,
              fullResponse: fullText,
              retrievedIdeas,
              searchOutput,
              patternNotes,
              updatedTopics,
              engagement: classifierOutput.engagement,
              userRequestedNoChallenge: classifierOutput.user_requested_no_challenge,
              supabase,
              persistenceHandles,
              streamStatus,
              pendingSilenceProposal: nextPendingSilence,
              silenceProposalStateTouched,
              pendingActionItemProposal: nextPendingActionItem,
              actionItemProposalStateTouched,
              groundingOutcome: turnGroundingOutcome,
              positionBearingPrecheck: turnPositionBearingPrecheck,
              matchingAgent: turnPlan.matching_agent,
              authorizedTension,
            })
          }
        }

        await persistDiagnostic()
        emitStatus('Ready.', 'committed')
        stopKeepalive()
        controller.close()
        if (deferredExplorerLiveWrite) {
          waitUntil(
            deferredExplorerLiveWrite().catch((err) => {
              console.error('[explorer] post-commit followup failed:', err)
            })
          )
        }
      } catch (error) {
        trace.route = 'interrupted'
        await persistDiagnostic()
        console.error('[explorer] stream failed:', error)
        const repetitionFailed = error instanceof Error && error.message === 'EXPLORER_REPETITION'
        const failureText = repetitionFailed ? REPETITION_RECOVERY_MESSAGE :
          'I could not finish this response. Your message is saved. Try regenerating the reply.'
        let persisted = !persistenceHandles || Boolean(options?.dryRun)
        if (persistenceHandles && !options?.dryRun) {
          try {
            await partialTurnPersistence(
              supabase,
              session,
              persistenceHandles,
              parseStateDelta(fullText).cleanText || failureText,
              updatedTopics
            )
            persisted = true
          } catch {
            persisted = false
          }
        }
        try {
          if (!metaEnqueued) {
            controller.enqueue(
              encoder.encode(
                encodeTurnStreamMetaLine({
                  v: 1,
                  turnNumber,
                  ideas: [],
                  signals: [],
                })
              )
            )
            metaEnqueued = true
          }
          if (!bodyEnqueued) {
            const fallback =
              parseStateDelta(fullText).cleanText || failureText
            controller.enqueue(encoder.encode(fallback))
          }
          if (persisted) emitStatus('Ready.', 'committed')
          stopKeepalive()
          controller.close()
        } catch {
          stopKeepalive()
          controller.error(error)
        }
      }
    },
  })
}
