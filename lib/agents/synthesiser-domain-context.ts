/**
 * Cluster-aware domain prep for Synthesiser.
 * Ephemeral resolve — never writes ideas.specialist_stance.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { ThinkerProfileContext } from '@/lib/types/thinker-profile'
import {
  prepareAgentDomainContext,
  type PreparedAgentDomainContext,
} from '@/lib/agents/prepare-agent-domain-context'

export type SynthesiserClusterIdea = {
  id: string
  raw_content: string
  themes: string[] | null
  idea_domain?: string | null
  domain_field?: string | null
  specialist_stance?: unknown
}

export type SynthesiserClusterEdge = {
  insight: string | null
  insight_score: number | null
}

function domainHistogram(ideas: SynthesiserClusterIdea[]): string {
  const counts = new Map<string, number>()
  for (const idea of ideas) {
    const stance =
      idea.specialist_stance && typeof idea.specialist_stance === 'object'
        ? (idea.specialist_stance as { specialist_role?: string; domain_label?: string })
        : null
    const label =
      (typeof stance?.domain_label === 'string' && stance.domain_label.trim()) ||
      (typeof stance?.specialist_role === 'string' && stance.specialist_role.trim()) ||
      (typeof idea.domain_field === 'string' && idea.domain_field.trim()) ||
      (typeof idea.idea_domain === 'string' && idea.idea_domain.trim()) ||
      null
    if (!label) continue
    const key = label.toLowerCase()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  if (counts.size === 0) return 'none recorded'
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k}×${n}`)
    .join(', ')
}

/** Build capture blob for cluster homology classification. */
export function buildClusterCaptureContent(
  ideas: SynthesiserClusterIdea[],
  edges: SynthesiserClusterEdge[]
): { captureContent: string; themes: string[] } {
  const themeSet = new Set<string>()
  for (const idea of ideas) {
    for (const t of idea.themes ?? []) {
      const trimmed = t.trim()
      if (trimmed) themeSet.add(trimmed)
    }
  }

  const ideaLines = ideas
    .slice(0, 15)
    .map((idea, i) => {
      const domains = [idea.idea_domain?.trim(), idea.domain_field?.trim()].filter(Boolean)
      const domainBit = domains.length ? ` domain=[${domains.join(' / ')}]` : ''
      return `${i + 1}. "${idea.raw_content.slice(0, 220)}" [themes: ${(idea.themes ?? ['untagged']).join(', ')}]${domainBit}`
    })
    .join('\n')

  const insightLines = edges
    .filter((e) => e.insight && (e.insight_score ?? 0) >= 0.55)
    .sort((a, b) => (b.insight_score ?? 0) - (a.insight_score ?? 0))
    .slice(0, 8)
    .map((e) => `- ${e.insight}`)
    .join('\n')

  const captureContent = `CLUSTER (${ideas.length} connected ideas)
DOMAIN HISTOGRAM: ${domainHistogram(ideas)}
THEMES UNION: ${[...themeSet].join(', ') || 'none'}

IDEAS:
${ideaLines}

EDGE INSIGHTS:
${insightLines || 'None'}`

  return { captureContent, themes: [...themeSet] }
}

export async function prepareSynthesiserClusterDomainContext(params: {
  supabase: SupabaseClient
  bridgeIdeaId: string | null
  ideas: SynthesiserClusterIdea[]
  edges: SynthesiserClusterEdge[]
  thinkerProfile: ThinkerProfileContext
}): Promise<PreparedAgentDomainContext> {
  const { captureContent, themes } = buildClusterCaptureContent(params.ideas, params.edges)

  return prepareAgentDomainContext({
    supabase: params.supabase,
    ideaId: params.bridgeIdeaId,
    captureContent,
    pipelineAgent: 'synthesiser',
    thinkerProfile: params.thinkerProfile,
    themes,
    ephemeral: true,
  })
}
