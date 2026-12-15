/** Turn-only evidence and pinned mentions. Never mint ideas from these. */

export const ATTACHED_SOURCE_WORKING_LINE = 'Work with the attached source.'
export const ATTACHMENT_TEXT_CAP = 12_000
export const MAX_TURN_ATTACHMENTS = 5

export const SESSION_ATTACHMENT_KINDS = [
  'transcript',
  'document',
  'url',
  'audio_transcript',
] as const
export type SessionAttachmentKind = (typeof SESSION_ATTACHMENT_KINDS)[number]

export type SessionAttachment = {
  kind: SessionAttachmentKind
  name: string
  text: string
  mime_type?: string
  /** Client-only image preview. Never sent to the turn API. */
  previewUrl?: string
  /** Downscaled JPEG/PNG for Explorer vision. Stripped from receipts. */
  image_base64?: string
}

export type AttachmentReceipt = {
  kind: SessionAttachmentKind
  name: string
  mime_type?: string
  previewUrl?: string
}

export const SESSION_MENTION_KINDS = ['idea', 'entity', 'thread', 'session'] as const
export type SessionMentionKind = (typeof SESSION_MENTION_KINDS)[number]

export type SessionMention = {
  kind: SessionMentionKind
  id: string
  name?: string
}

const KIND_SET = new Set<string>(SESSION_ATTACHMENT_KINDS)
const IMAGE_MIME_SET = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])
const MAX_IMAGE_BASE64_CHARS = 1_200_000
const MAX_VISION_IMAGES = 3
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/

function parseImageBase64(
  row: Record<string, unknown>,
  mime: string | undefined
): string | undefined {
  if (!mime || !IMAGE_MIME_SET.has(mime)) return undefined
  const raw = typeof row.image_base64 === 'string' ? row.image_base64.replace(/\s/g, '') : ''
  if (raw.length < 32 || raw.length > MAX_IMAGE_BASE64_CHARS) return undefined
  if (!BASE64_RE.test(raw)) return undefined
  return raw
}
const MENTION_SET = new Set<string>(SESSION_MENTION_KINDS)
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

export function parseSessionAttachments(raw: unknown): SessionAttachment[] {
  if (!Array.isArray(raw)) return []
  const out: SessionAttachment[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const kind = typeof row.kind === 'string' && KIND_SET.has(row.kind)
      ? (row.kind as SessionAttachmentKind)
      : null
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    const text = typeof row.text === 'string' ? row.text.trim() : ''
    if (!kind || !name || !text) continue
    const mime =
      typeof row.mime_type === 'string' && row.mime_type.trim()
        ? row.mime_type.trim()
        : undefined
    const imageBase64 = parseImageBase64(row, mime)
    out.push({
      kind,
      name: name.slice(0, 200),
      text: text.slice(0, ATTACHMENT_TEXT_CAP),
      mime_type: mime,
      ...(imageBase64 ? { image_base64: imageBase64 } : {}),
    })
    if (out.length >= MAX_TURN_ATTACHMENTS) break
  }
  return out
}

export function parseSessionMentions(raw: unknown): SessionMention[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SessionMention[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const kind = typeof row.kind === 'string' && MENTION_SET.has(row.kind)
      ? (row.kind as SessionMentionKind)
      : null
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    if (!kind || !isUuid(id)) continue
    const key = `${kind}:${id}`
    if (seen.has(key)) continue
    seen.add(key)
    const name = typeof row.name === 'string' ? row.name.trim().slice(0, 200) : undefined
    out.push(name ? { kind, id, name } : { kind, id })
    if (out.length >= 12) break
  }
  return out
}

export function attachmentsHaveText(attachments: SessionAttachment[]): boolean {
  return attachments.some((item) => item.text.trim().length > 0)
}

export function resolveTurnContent(
  content: string | null | undefined,
  attachments: SessionAttachment[]
): string | null {
  const trimmed = content?.trim() ?? ''
  if (trimmed) return trimmed
  if (attachmentsHaveText(attachments)) return ATTACHED_SOURCE_WORKING_LINE
  return null
}

export function attachmentKindFromFileName(fileName: string): SessionAttachmentKind {
  const ext = fileName.split('.').pop()?.toLowerCase()
  if (ext === 'vtt' || ext === 'srt') return 'transcript'
  if (ext === 'mp3' || ext === 'm4a' || ext === 'wav' || ext === 'webm' || ext === 'mp4') {
    return 'audio_transcript'
  }
  return 'document'
}

const IMAGE_NAME_RE = /\.(jpe?g|png|gif|webp)$/i

export function isImageAttachment(item: { name: string; mime_type?: string }): boolean {
  if (item.mime_type?.startsWith('image/')) return true
  return IMAGE_NAME_RE.test(item.name)
}

export function previewUrlForFile(file: File): string | undefined {
  if (typeof URL === 'undefined' || !URL.createObjectURL) return undefined
  if (file.type.startsWith('image/') || IMAGE_NAME_RE.test(file.name)) {
    return URL.createObjectURL(file)
  }
  return undefined
}

/** Blob URL, data URL, or JPEG rebuilt from the vision payload. */
export function attachmentPreviewSrc(item: {
  previewUrl?: string
  mime_type?: string
  image_base64?: string
}): string | undefined {
  if (item.previewUrl?.startsWith('blob:') || item.previewUrl?.startsWith('data:image/')) {
    return item.previewUrl
  }
  if (item.image_base64 && item.mime_type && IMAGE_MIME_SET.has(item.mime_type)) {
    return `data:${item.mime_type};base64,${item.image_base64}`
  }
  return undefined
}

export function toAttachmentReceipts(attachments: SessionAttachment[]): AttachmentReceipt[] {
  return attachments.map((item) => ({
    kind: item.kind,
    name: item.name,
    mime_type: item.mime_type,
    previewUrl: attachmentPreviewSrc(item),
  }))
}

export function mergeUserAttachmentReceipts<T extends { role: string; turnNumber?: number; attachments?: AttachmentReceipt[] }>(
  previous: T[],
  incoming: T[]
): T[] {
  const byTurn = new Map<number, AttachmentReceipt[]>()
  for (const message of previous) {
    if (message.role !== 'user' || message.turnNumber == null || !message.attachments?.length) continue
    byTurn.set(message.turnNumber, message.attachments)
  }
  if (!byTurn.size) return incoming
  return incoming.map((message) => {
    if (message.role !== 'user' || message.turnNumber == null) return message
    const previousReceipts = byTurn.get(message.turnNumber)
    if (!previousReceipts?.length) return message
    if (!message.attachments?.length) return { ...message, attachments: previousReceipts }
    return {
      ...message,
      attachments: message.attachments.map((item, index) => ({
        ...item,
        previewUrl: item.previewUrl || previousReceipts[index]?.previewUrl,
      })),
    }
  })
}

export function buildAttachmentInstruction(attachments: SessionAttachment[]): string {
  if (!attachmentsHaveText(attachments)) return ''
  const blocks = attachments.map((item, index) => {
    const body = item.text.trim().slice(0, ATTACHMENT_TEXT_CAP)
    return `${index + 1}. ${item.kind} — ${item.name}\n"""\n${body}\n"""`
  })
  const hasVision = attachments.some((item) => Boolean(item.image_base64))
  const visionLine = hasVision
    ? 'The original image(s) are attached to this turn as vision. Look at them. The notes below are a backup visual reading, not a substitute for seeing the file.\n\n'
    : ''
  return `ATTACHED EVIDENCE (this turn only, not graph memory):
${visionLine}The thinker attached the following source material to this message. Treat it as quoted evidence. Do not treat guest or unlabelled speech as the thinker's beliefs. Cite it when you use it. Do not mint graph ideas from it.

${blocks.join('\n\n')}`.trim()
}

export type ExplorerUserContentPart =
  | { type: 'text'; text: string }
  | {
      type: 'image'
      source: {
        type: 'base64'
        media_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'
        data: string
      }
    }

export function buildExplorerUserContent(
  text: string,
  attachments: SessionAttachment[]
): string | ExplorerUserContentPart[] {
  const images = attachments
    .filter(
      (item) =>
        item.image_base64 &&
        item.mime_type &&
        IMAGE_MIME_SET.has(item.mime_type)
    )
    .slice(0, MAX_VISION_IMAGES)
  const body = text.trim() || ATTACHED_SOURCE_WORKING_LINE
  if (!images.length) return body
  return [
    ...images.map((item) => ({
      type: 'image' as const,
      source: {
        type: 'base64' as const,
        media_type: item.mime_type as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
        data: item.image_base64 as string,
      },
    })),
    { type: 'text' as const, text: body },
  ]
}
