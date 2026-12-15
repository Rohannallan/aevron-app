/** Parsed domain-expertise metadata from idea_progressions.input_context */

export type DomainStanceMeta = {
  domain_label: string
  specialist_role: string
  capability_modules_applied: string[]
  pack_id: string | null
  pack_source: string | null
  taxonomy_action: string | null
}

export function parseDomainStanceMeta(inputContext: unknown): DomainStanceMeta | null {
  if (!inputContext || typeof inputContext !== 'object') return null
  const ctx = inputContext as Record<string, unknown>
  if (ctx.domain_expertise_enabled === false) return null

  const domain_label =
    typeof ctx.domain_label === 'string' && ctx.domain_label.trim()
      ? ctx.domain_label.trim()
      : null
  const specialist_role =
    typeof ctx.specialist_role === 'string' && ctx.specialist_role.trim()
      ? ctx.specialist_role.trim()
      : null

  if (!domain_label && !specialist_role) return null

  const modules = Array.isArray(ctx.capability_modules_applied)
    ? ctx.capability_modules_applied.map(String).filter(Boolean)
    : []

  return {
    domain_label: domain_label ?? specialist_role ?? 'General',
    specialist_role: specialist_role ?? 'general',
    capability_modules_applied: modules,
    pack_id: typeof ctx.pack_id === 'string' ? ctx.pack_id : null,
    pack_source: typeof ctx.pack_source === 'string' ? ctx.pack_source : null,
    taxonomy_action: typeof ctx.taxonomy_action === 'string' ? ctx.taxonomy_action : null,
  }
}

/** e.g. "Finance & investing · shared, finance" */
export function formatDomainStanceCue(meta: DomainStanceMeta): string {
  const modules =
    meta.capability_modules_applied.length > 0
      ? meta.capability_modules_applied.join(', ')
      : null
  return modules ? `${meta.domain_label} · ${modules}` : meta.domain_label
}

export function domainStanceVerb(agentType: string): string {
  switch (agentType) {
    case 'analyst':
      return 'Analysed as'
    case 'validator':
      return 'Validated as'
    case 'advisor':
      return 'Advised as'
    case 'executor':
      return 'Executed as'
    case 'explainer':
      return 'Explained as'
    case 'developer':
      return 'Developed as'
    case 'signal':
      return 'Signalled as'
    case 'synthesiser':
      return 'Synthesised as'
    default:
      return 'Interpreted as'
  }
}
