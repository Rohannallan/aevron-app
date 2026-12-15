export * from '@/lib/threads/types'
export * from '@/lib/threads/constants'
export {
  THREAD_LIST_SELECT,
  THREAD_LIST_LIMIT,
  mapThreadListItem,
  threadIdByIdeaMap,
  fetchThreadMembershipsForUser,
  fetchThreadListForUser,
} from '@/lib/threads/list'
export type {
  ThreadMembershipJoinRow,
  ThreadListRow,
} from '@/lib/threads/list'
export {
  cosineSimilarity,
  euclideanDistance,
  weightedCentroid,
  parseEmbedding,
} from '@/lib/threads/math'
export {
  extractDomainTerms,
  mergeDomainTerms,
  vocabularyOverlapScore,
  MAX_DOMAIN_TERMS,
  THREAD_DOMAIN_TERMS_PER_CAPTURE,
} from '@/lib/threads/vocabulary'
export {
  classifyCaptureForThreads,
  confirmThreadAssignment,
} from '@/lib/threads/classify'
export type {
  ConfirmThreadAssignmentParams,
  ConfirmThreadAssignmentResult,
  ConfirmThreadAssignmentOutcome,
} from '@/lib/threads/classify'
export {
  buildThreadActivityBrief,
  formatThreadActivityBriefInjection,
  formatDeadlineStatusInjection,
} from '@/lib/threads/activity-brief'
export {
  proposeThreadsOffline,
  commitBatchThreadProposals,
} from '@/lib/threads/batch-propose'
export type {
  BatchProposeCluster,
  BatchProposeResult,
} from '@/lib/threads/batch-propose'
export {
  writeThreadRoutingProposal,
  getThreadRoutingProposal,
  awaitThreadRoutingResolution,
  proposeAndAwaitThreadRouting,
  resolveThreadRoutingProposal,
} from '@/lib/threads/proposals'
export type {
  ThreadProposalRow,
  ThreadProposalStatus,
  ResolveThreadProposalInput,
} from '@/lib/threads/proposals'
export {
  loadThreadCapturePacket,
  formatThreadCapturePacketInjection,
  loadThreadActivityInjection,
  fetchThreadContinuityInjection,
  formatSharedThreadPairNote,
  pushThreadContinuity,
  THREAD_CONNECTOR_INSTRUCTIONS,
  THREAD_AGENT_INSTRUCTIONS,
} from '@/lib/threads/agent-context'
export {
  runThreadSynthesis,
  scheduleThreadSynthesis,
  scheduleThreadSynthesisForIdea,
  THREAD_SYNTHESIS_COGNITIVE_INSTRUCTIONS,
} from '@/lib/threads/synthesis'
export {
  isThreadsResearchModelEnabled,
  isThreadsResearchLlmEnabled,
} from '@/lib/threads/research-flags'
export {
  formatThreadResearchInjection,
  loadThreadResearchSummaries,
  loadThreadResearchSummary,
  loadThreadResearchListCounts,
  threadAnchorQuestion,
} from '@/lib/threads/research-injection'
export type {
  ThreadResearchSummary,
  ThreadResearchListCounts,
} from '@/lib/threads/research-injection'
export {
  runWorkingQuestionBackfill,
  planWorkingQuestionBackfill,
  captureTokenOverlap,
  maxCaptureOverlap,
} from '@/lib/threads/backfill-working-questions'
export type {
  BackfillRunResult,
  BackfillThreadOutcome,
} from '@/lib/threads/backfill-working-questions'
export {
  scheduleThreadPostConfirm,
  scheduleThreadPostConfirmForIdea,
  runThreadResearchUpdate,
} from '@/lib/threads/research-update'
export {
  pickWorkingQuestionFromCaptures,
  normalizeWorkingQuestionInput,
  isLiteratureCaptureHint,
} from '@/lib/threads/working-question'
export {
  ensureWorkingQuestion,
  setWorkingQuestionUserEdit,
} from '@/lib/threads/working-question-db'
export {
  inferCaptureRoleHeuristic,
  persistCaptureRole,
} from '@/lib/threads/evidence-labels'
export {
  runThreadEntailedC,
  normalizeEntailedClaimKey,
} from '@/lib/threads/entailed-c'
export { loadThreadInquiryState } from '@/lib/threads/entailed-c-load'
export {
  applyEntailedClaimVerdict,
  pinThreadConjecture,
  unpinThreadConjecture,
} from '@/lib/threads/entailed-c-verdict'
export {
  runThreadSubproblems,
  closeThreadSubproblem,
  proposeSubproblemText,
  normalizeSubproblemKey,
  MAX_OPEN_SUBPROBLEMS,
} from '@/lib/threads/subproblems'
export type {
  ThreadSynthesisResult,
  RunThreadSynthesisArgs,
  CaptureJudgment,
} from '@/lib/threads/synthesis'
export { truncateAtBoundary } from '@/lib/threads/truncate'
export {
  computeThreadRoutingAccuracy,
  scoreFirstAttempt,
  THREAD_DEFAULT_ACCEPT_MIN_SAMPLES,
  THREAD_ACCURACY_SAMPLE_WINDOW,
} from '@/lib/threads/accuracy'
export type { ThreadRoutingAccuracy, ProposalOutcome } from '@/lib/threads/accuracy'
export { createManualThread } from '@/lib/threads/create'
export type { CreateManualThreadResult } from '@/lib/threads/create'
export {
  inheritChildrenOntoThread,
  expandIdeaIdsWithChildren,
} from '@/lib/threads/inherit'
export { companionIdeaIds } from '@/lib/threads/companions'
export { rebuildThreadSpine } from '@/lib/threads/spine'
export {
  addIdeasToThread,
  removeIdeaFromThread,
  moveIdeaToThread,
  mergeThreads,
} from '@/lib/threads/manage'
export { loadThreadArcEdges } from '@/lib/threads/edges'
export { loadThreadCrossLinks } from '@/lib/threads/cross-links'
export {
  computeThreadDirection,
  resolveThreadDirectionForIdea,
  loadThreadPriorDeltas,
  loadLatestStoredThreadDirections,
  THREAD_DIRECTION_BASELINE_K,
  THREAD_DIRECTION_MIN_PRIORS,
  THREAD_DIRECTION_PIVOT_RATIO,
  THREAD_DIRECTION_CONSOLIDATION_RATIO,
} from '@/lib/threads/direction'
export type { ThreadDirectionComputation } from '@/lib/threads/direction'
export {
  maybeProposeThreadFork,
  getPendingForkProposal,
  dismissForkProposal,
  acceptForkProposal,
  executeThreadSplit,
  splitThreadAtPosition,
} from '@/lib/threads/fork'
export type {
  ThreadForkProposalRow,
  ThreadForkProposalView,
  ThreadSplitResult,
} from '@/lib/threads/fork'
export {
  evaluateSilenceSynthesisTrigger,
  resolveSilenceSynthesisProposal,
  buildSilenceProposalTurnInstruction,
  applySilenceProposalFromStateDelta,
  readSilenceProposalFromDelta,
  clearPendingSilenceProposal,
  acceptSilenceSynthesisProposal,
} from '@/lib/threads/silence-synthesis'
export type {
  SilenceSynthesisMatch,
  SilenceSynthesisCheckResult,
  PendingSilenceProposal,
  SilenceTriggerKind,
} from '@/lib/threads/silence-synthesis'
export {
  computeThreadRisk,
  computeThreadRiskBatch,
  THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER,
  THREAD_RISK_PIVOT_RESOLUTION_RATIO_PLACEHOLDER,
  THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER,
  THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER,
  THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER,
} from '@/lib/threads/risk'
export type { ThreadRiskSignals, ThreadRiskInputKind } from '@/lib/threads/risk'
export {
  declareThread,
  setThreadPriority,
  setThreadTargetDate,
  markThreadDelivered,
  markThreadArchived,
  listThreadActionItems,
  addThreadActionItem,
  setThreadActionItemDone,
} from '@/lib/threads/pm'
export type { ThreadActionItem, PmResult } from '@/lib/threads/pm'
export {
  resolveDeclaredThreadTouch,
  buildActionItemProposalTurnInstruction,
  applyActionItemProposalFromStateDelta,
  readActionItemProposalFromDelta,
  clearPendingActionItemProposal,
  acceptActionItemProposal,
} from '@/lib/threads/action-item-proposal'
export type {
  ActionItemProposalTarget,
  PendingActionItemProposal,
  ActionItemProposalDelta,
} from '@/lib/threads/action-item-proposal'
