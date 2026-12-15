import type { ExtractionOutput, SessionState } from '@/app/agents/explorer-types'
import {
  getContentPlatformLabel,
  type ContentPlatform,
} from '@/lib/exploration/content-platforms'
import { detectExplorerIntents } from '@/lib/exploration/universal-context/intent'
import { THREAD_IDLE_PAUSED_MS } from '@/lib/exploration/threads'

export type WorkItemStatus = 'in_progress' | 'paused' | 'ready'

export type ExplorationWorkItem = {
  id: string
  sessionId: string
  title: string
  preview: string | null
  platform: string | null
  platformLabel: string | null
  kind: 'draft' | 'exploration'
  status: WorkItemStatus
  exchangeCount: number
  lastActivityAt: string
  ideaId: string | null
  entryAngle: string
  hasArtifact: boolean
}

export type ExplorationWorkSections = {
  inProgress: ExplorationWorkItem[]
  paused: ExplorationWorkItem[]
  ready: ExplorationWorkItem[]
}

export type WorkItemSessionSource = {
  id: string
  entry_angle: string
  idea_id: string | null
  turn_count: number
  status: string
  started_at: string
  updated_at: string
  ended_at: string | null
  session_summary: string | null
  last_message_preview: string | null
  state: SessionState | null
  extraction_output: ExtractionOutput | null
  last_user_message?: string | null
  last_activity_at?: string | null
}

export type WorkItemArtifactSource = {
  session_id: string | null
  platform: string | null
  title: string | null
  content: string
  artifact_type: string
  created_at: string
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  const slice = trimmed.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const base = lastSpace > max * 0.55 ? slice.slice(0, lastSpace) : slice
  return `${base}…`
}

function activityAt(session: WorkItemSessionSource): string {
  return session.last_activity_at ?? session.updated_at ?? session.started_at
}

/** Meta recall / navigation prompts — not real work titles. */
export function isMetaSessionPrompt(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true

  const intents = detectExplorerIntents(trimmed)
  if (intents.includes('recall_artifact') || intents.includes('recall_session')) {
    return true
  }

  return /^(what was|what were|where is|where's|where were|remind me|bring (up|back)|pull up|show me|find|look up)\b/i.test(
    trimmed
  )
}

function isSubstantiveWork(
  session: WorkItemSessionSource,
  hasArtifact: boolean
): boolean {
  if (hasArtifact) return true
  if (session.turn_count >= 2) return true
  if (session.session_summary?.trim()) return true
  if (session.extraction_output?.session_thesis?.trim()) return true

  // Single-exchange active session with a real entry angle still counts
  if (
    session.status === 'active' &&
    session.turn_count >= 1 &&
    !isMetaSessionPrompt(session.entry_angle)
  ) {
    return true
  }

  return false
}

function deriveTitle(
  session: WorkItemSessionSource,
  artifact: WorkItemArtifactSource | null
): string {
  const artifactTitle = artifact?.title?.trim()
  if (artifactTitle) return truncate(artifactTitle, 120)

  if (artifact?.content?.trim()) {
    const firstLine = artifact.content
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 8)
    if (firstLine) return truncate(firstLine.replace(/^#+\s*/, ''), 120)
  }

  const thesis = session.extraction_output?.session_thesis?.trim()
  if (thesis) return truncate(thesis, 120)

  const summary = session.session_summary?.trim()
  if (summary) return truncate(summary, 120)

  const lastUser = session.last_user_message?.trim()
  if (lastUser && !isMetaSessionPrompt(lastUser)) {
    return truncate(lastUser, 120)
  }

  const preview = session.last_message_preview?.trim()
  if (preview && !isMetaSessionPrompt(preview)) {
    return truncate(preview, 120)
  }

  const angle = session.entry_angle.trim()
  if (angle && !isMetaSessionPrompt(angle)) {
    return truncate(angle, 120)
  }

  if (artifact?.platform) {
    const label = getContentPlatformLabel(artifact.platform as ContentPlatform)
    return `${label} draft`
  }

  return 'Exploration'
}

function derivePreview(
  session: WorkItemSessionSource,
  artifact: WorkItemArtifactSource | null,
  title: string
): string | null {
  const candidates = [
    session.state?.last_explorer_question?.trim() ?? null,
    session.last_user_message?.trim() ?? null,
    session.last_message_preview?.trim() ?? null,
    session.session_summary?.trim() ?? null,
    artifact?.content?.trim()
      ? truncate(artifact.content.replace(/\s+/g, ' '), 160)
      : null,
  ]

  for (const candidate of candidates) {
    if (!candidate) continue
    if (isMetaSessionPrompt(candidate)) continue
    const cleaned = truncate(candidate, 160)
    if (cleaned === title) continue
    return cleaned
  }

  return null
}

function deriveStatus(
  session: WorkItemSessionSource,
  nowMs: number
): WorkItemStatus {
  if (session.status === 'active' || session.status === 'ending') {
    const idleMs = nowMs - new Date(activityAt(session)).getTime()
    return idleMs > THREAD_IDLE_PAUSED_MS ? 'paused' : 'in_progress'
  }
  return 'ready'
}

function platformLabelFor(platform: string | null): string | null {
  if (!platform) return null
  try {
    return getContentPlatformLabel(platform as ContentPlatform)
  } catch {
    return platform
  }
}

/** Build work items from sessions + latest artifact per session. */
export function buildExplorationWorkItems(
  sessions: WorkItemSessionSource[],
  artifacts: WorkItemArtifactSource[],
  nowMs: number = Date.now()
): ExplorationWorkItem[] {
  const latestArtifactBySession = new Map<string, WorkItemArtifactSource>()
  for (const artifact of artifacts) {
    if (!artifact.session_id) continue
    const existing = latestArtifactBySession.get(artifact.session_id)
    if (
      !existing ||
      new Date(artifact.created_at).getTime() > new Date(existing.created_at).getTime()
    ) {
      latestArtifactBySession.set(artifact.session_id, artifact)
    }
  }

  const items: ExplorationWorkItem[] = []

  for (const session of sessions) {
    if (
      session.status !== 'active' &&
      session.status !== 'ending' &&
      session.status !== 'completed' &&
      session.status !== 'abandoned'
    ) {
      continue
    }

    const artifact = latestArtifactBySession.get(session.id) ?? null
    const hasArtifact = Boolean(artifact)
    if (!isSubstantiveWork(session, hasArtifact)) continue

    // Don't promote one-exchange meta recall shells into primary work
    if (
      isMetaSessionPrompt(session.entry_angle) &&
      session.turn_count <= 1 &&
      !hasArtifact
    ) {
      continue
    }

    const title = deriveTitle(session, artifact)
    const platform = artifact?.platform ?? null

    items.push({
      id: session.id,
      sessionId: session.id,
      title,
      preview: derivePreview(session, artifact, title),
      platform,
      platformLabel: platformLabelFor(platform),
      kind: hasArtifact ? 'draft' : 'exploration',
      status: deriveStatus(session, nowMs),
      exchangeCount: session.turn_count,
      lastActivityAt: activityAt(session),
      ideaId: session.idea_id,
      entryAngle: session.entry_angle,
      hasArtifact,
    })
  }

  items.sort(
    (a, b) =>
      new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime()
  )

  return items
}

export function partitionExplorationWorkItems(
  items: ExplorationWorkItem[]
): ExplorationWorkSections {
  return {
    inProgress: items.filter((item) => item.status === 'in_progress'),
    paused: items.filter((item) => item.status === 'paused'),
    ready: items.filter((item) => item.status === 'ready'),
  }
}
