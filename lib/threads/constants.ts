/** Tunables for continuity thread classify / centroid / activity (V1). */

/** Fixed λ for v1 centroid weighting (measurement instrument; see design). */
export const THREAD_CENTROID_LAMBDA = 0.12

/** Layer 1 candidate count. */
export const THREAD_LAYER1_CANDIDATE_COUNT = 5

/** Min cosine vs centroid to enter Layer 1 set. */
export const THREAD_LAYER1_MIN_SIMILARITY = 0.1

/** Combined score below this → propose new thread (unless L1 alone is strong). */
export const THREAD_NEW_THREAD_COMBINED_FLOOR = 0.6

/**
 * Below combined floor: strong L1 can still match, but only with a minimum L2
 * vocab signal (see THREAD_LAYER1_MATCH_FLOOR_MIN_LAYER2). Prevents weak
 * semantic-only matches (e.g. L1≈0.5, L2≈0.12) from routing as matched.
 */
export const THREAD_LAYER1_MATCH_FLOOR = 0.65

/** Min Layer 2 required alongside THREAD_LAYER1_MATCH_FLOOR for below-floor match. */
export const THREAD_LAYER1_MATCH_FLOOR_MIN_LAYER2 = 0.10

/** High L1 + low L2 → cross_thread_link. */
export const THREAD_CROSS_LINK_LAYER1_MIN = 0.55
export const THREAD_CROSS_LINK_LAYER2_MAX = 0.25

/** Ambiguous when top two combined scores are this close. */
export const THREAD_AMBIGUOUS_SCORE_GAP = 0.08

export const THREAD_COMBINED_LAYER1_WEIGHT = 0.55
export const THREAD_COMBINED_LAYER2_WEIGHT = 0.45

/** Rolling window K for future drift-proportional baseline (not used in v1 λ). */
export const THREAD_DRIFT_BASELINE_K = 5

/** Activity window for active vs quiet (ms). */
export const THREAD_ACTIVITY_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

/** Max entries in activity brief lists. */
export const THREAD_ACTIVITY_BRIEF_ACTIVE_LIMIT = 8
export const THREAD_ACTIVITY_BRIEF_QUIET_LIMIT = 5

/**
 * Max time the thread-confirm UI / proposal waits for a thinker decision
 * (confirm / skip / gated default-accept). Must be longer than the intent
 * picker (8s) so the thinker can override first.
 * Tagger, Connector, and orchestrate are not gated on this window.
 */
export const THREAD_PIPELINE_HOLD_MS = 12_000

/** Alias used by UI chip / audits — same window as pipeline hold. */
export const THREAD_CONFIRM_HOLD_MS = THREAD_PIPELINE_HOLD_MS

/** Default-accept accuracy gate (P4). */
export const THREAD_DEFAULT_ACCEPT_ACCURACY_GATE = 0.85

/**
 * Silence synthesis (Explorer → capture thread): min cosine between the turn
 * embedding and an active thread's live_question text.
 *
 * Starting value with no calibration corpus yet. Reasoning:
 * - Layer-1 centroid floor for routing is 0.65 (THREAD_LAYER1_MATCH_FLOOR) —
 *   broader "belongs on this arc" signal.
 * - "Materially addresses this live_question" is stricter than topical
 *   membership; text-embedding-3-small same-topic paraphrases often land
 *   ~0.70–0.85, while loose topical adjacency sits lower.
 * - Gate-open users will see proposals — prefer false negatives over
 *   premature proposals until real score logs exist (every check logs the
 *   raw similarity regardless of threshold).
 * - 0.78 sits above casual adjacency and below near-duplicate; revisit from
 *   logged scores the same way other thread thresholds were calibrated.
 */
export const THREAD_SILENCE_LIVE_QUESTION_MIN_SIMILARITY = 0.78

/**
 * Cross-thread closed-posture HNSW pre-check (Explorer prep). Precision over
 * recall — only fire when the message heuristic is closed, then take top 1–3
 * above this cosine. In-thread contradiction stays thread_direction's job.
 */
export const CLOSED_POSTURE_CROSS_THREAD_MIN_SIMILARITY = 0.78
export const CLOSED_POSTURE_CROSS_THREAD_MATCH_COUNT = 3

/**
 * Fork proposal after this many persisted `direction='pivot'` rows on one thread
 * (not necessarily consecutive). Conservative default — revisit once real
 * pivot volume exists (Phase 8 / decisions doc).
 */
export const THREAD_FORK_PIVOT_COUNT_THRESHOLD = 2

/**
 * Research model (Option C): working question + entailed C lane.
 * When 1, post-confirm uses heuristic research-update instead of live_question synthesis.
 */
export const THREADS_RESEARCH_MODEL_ENV = 'THREADS_RESEARCH_MODEL_V1'

/** Sonnet for entailed C / subproblems — off by default; never enable in tests. */
export const THREADS_RESEARCH_LLM_ENV = 'THREADS_RESEARCH_LLM_ENABLED'
