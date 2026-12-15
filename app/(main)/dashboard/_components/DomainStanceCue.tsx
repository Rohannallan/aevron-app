'use client'

import {
  domainStanceVerb,
  formatDomainStanceCue,
  type DomainStanceMeta,
} from '@/lib/agents/domain-stance-meta'

/**
 * Thin audit cue: which specialist stance + capability modules ran.
 */
export default function DomainStanceCue({
  agentType,
  meta,
}: {
  agentType: string
  meta: DomainStanceMeta | null | undefined
}) {
  if (!meta) return null

  const verb = domainStanceVerb(agentType)
  const cue = formatDomainStanceCue(meta)

  return (
    <p
      style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 11,
        color: '#94a3b8',
        lineHeight: 1.45,
        marginTop: -8,
        marginBottom: 16,
      }}
      title={
        [
          meta.specialist_role,
          meta.pack_id ? `pack=${meta.pack_id}` : null,
          meta.pack_source ? `source=${meta.pack_source}` : null,
          meta.taxonomy_action ? `taxonomy=${meta.taxonomy_action}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      }
    >
      <span style={{ color: '#64748b' }}>{verb}:</span>{' '}
      <span style={{ color: '#cbd5e1' }}>{cue}</span>
    </p>
  )
}
