/**
 * @ is a capture-time signal to link an entity explicitly.
 * It must not remain as literal text in stored / displayed thoughts.
 */

const AT_MENTION_RE = /(^|[\s([{<"'])@([A-Za-z][A-Za-z0-9][A-Za-z0-9_\-.]{0,48})/g

/** Remove @ markers; keep the bare name. */
export function stripAtMarkersFromContent(text: string): string {
  return text.replace(AT_MENTION_RE, '$1$2')
}

/** Names typed with @ in draft (for linking), before strip. */
export function extractAtMentionNames(text: string): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  const re = new RegExp(AT_MENTION_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const name = (m[2] ?? '').trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

/** True if content still references this entity (with or without @). */
export function contentReferencesEntity(content: string, entityName: string): boolean {
  const name = entityName.trim()
  if (!name) return false
  const lower = content.toLowerCase()
  const n = name.toLowerCase()
  if (lower.includes(`@${n}`)) return true
  // Word-ish boundary so "Ro" does not match "Rohan"
  const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:[^a-z0-9_]|$)`, 'i').test(content)
}
