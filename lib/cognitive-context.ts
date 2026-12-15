import type { SupabaseClient } from '@supabase/supabase-js'
import type { CognitiveMap, LinguisticProfile, ThoughtEvolution } from '@/lib/agents/cognitive-map-context'
import { buildThoughtEvolutionInjection } from '@/lib/agents/cognitive-map-context'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'

const MIN_IDEAS_FOR_CONTEXT = 5
const MAX_CONTEXT_WORDS = 500

function truncateToWordLimit(text: string, maxWords: number): string {
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length <= maxWords) return text.trim()
  return `${words.slice(0, maxWords).join(' ')}…`
}

function pushSection(sections: string[], label: string, lines: string[]): void {
  const body = lines.filter(Boolean).join('\n')
  if (body.trim()) {
    sections.push(`${label}:\n${body}`)
  }
}

export async function assembleCognitiveContext(
  userId: string,
  supabase: SupabaseClient
): Promise<string | null> {
  const { count: ideaCount, error: countError } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id', { count: 'exact', head: true }).eq('user_id', userId)
  )

  if (countError || (ideaCount ?? 0) < MIN_IDEAS_FOR_CONTEXT) {
    return null
  }

  const [
    profileResult,
    recentIdeasResult,
    challengeTagsResult,
    contradictionEdgesResult,
    synthesesResult,
  ] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('cognitive_map, linguistic_profile, style_fingerprint, thought_evolution')
      .eq('user_id', userId)
      .maybeSingle(),
    excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('themes')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(10)
    ),
    supabase
      .from('session_challenge_tags')
      .select('challenge_type, reaction_type')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('knowledge_graph_edges')
      .select('insight, source_idea_id, target_idea_id')
      .eq('user_id', userId)
      .eq('contradiction', true)
      .is('archived_at', null)
      .order('strength_score', { ascending: false })
      .limit(5),
    supabase
      .from('syntheses')
      .select('title')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(5),
  ])

  const sections: string[] = []

  const cognitiveMap =
    profileResult.data?.cognitive_map != null &&
    typeof profileResult.data.cognitive_map === 'object'
      ? (profileResult.data.cognitive_map as CognitiveMap)
      : null

  if (cognitiveMap) {
    const mapLines: string[] = []
    if (cognitiveMap.thinking_style?.value) {
      mapLines.push(`Thinking style: ${cognitiveMap.thinking_style.value}`)
    }
    if (cognitiveMap.reasoning_direction?.value) {
      mapLines.push(`Reasoning direction: ${cognitiveMap.reasoning_direction.value}`)
    }
    if (cognitiveMap.epistemic_stance?.value) {
      mapLines.push(`Epistemic stance: ${cognitiveMap.epistemic_stance.value}`)
    }
    if (cognitiveMap.active_frontier?.themes?.length) {
      mapLines.push(`Active frontiers: ${cognitiveMap.active_frontier.themes.join(', ')}`)
    }
    if (cognitiveMap.core_resistances?.patterns?.length) {
      mapLines.push(`Core resistances: ${cognitiveMap.core_resistances.patterns.join(', ')}`)
    }
    if (cognitiveMap.generative_triggers?.patterns?.length) {
      mapLines.push(
        `Generative triggers: ${cognitiveMap.generative_triggers.patterns.join(', ')}`
      )
    }
    pushSection(sections, 'Cognitive map', mapLines)
  }

  const themeCounts = new Map<string, number>()
  for (const row of recentIdeasResult.data ?? []) {
    for (const theme of row.themes ?? []) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
    }
  }
  const recentThemes = [...themeCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([theme]) => theme)
  if (recentThemes.length) {
    pushSection(sections, 'Recent themes', [recentThemes.join(', ')])
  }

  const challengeTags = challengeTagsResult.data ?? []
  if (challengeTags.length) {
    const challengeCounts = new Map<string, number>()
    const reactionCounts = new Map<string, number>()
    for (const tag of challengeTags) {
      if (tag.challenge_type) {
        challengeCounts.set(
          tag.challenge_type,
          (challengeCounts.get(tag.challenge_type) ?? 0) + 1
        )
      }
      if (tag.reaction_type) {
        reactionCounts.set(tag.reaction_type, (reactionCounts.get(tag.reaction_type) ?? 0) + 1)
      }
    }
    const challengeLine = [...challengeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([type, count]) => `${type} (${count})`)
      .join(', ')
    const reactionLine = [...reactionCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([type, count]) => `${type} (${count})`)
      .join(', ')
    pushSection(sections, 'Challenge patterns', [
      challengeLine ? `Common challenges: ${challengeLine}` : '',
      reactionLine ? `Typical reactions: ${reactionLine}` : '',
    ])
  }

  const contradictions = (contradictionEdgesResult.data ?? [])
    .map((edge) => edge.insight?.trim())
    .filter(Boolean) as string[]
  if (contradictions.length) {
    pushSection(
      sections,
      'Active contradictions',
      contradictions.slice(0, 3).map((line) => `- ${line}`)
    )
  }

  const theses = (synthesesResult.data ?? [])
    .map((row) => row.title?.trim())
    .filter(Boolean) as string[]
  if (theses.length) {
    pushSection(
      sections,
      'Recent synthesis theses',
      theses.map((title) => `- ${title}`)
    )
  }

  const linguisticProfile =
    profileResult.data?.linguistic_profile != null &&
    typeof profileResult.data.linguistic_profile === 'object'
      ? (profileResult.data.linguistic_profile as LinguisticProfile)
      : null

  if (linguisticProfile) {
    const linguisticLines: string[] = []
    if (linguisticProfile.reasoning_pattern?.value) {
      linguisticLines.push(`Reasoning pattern: ${linguisticProfile.reasoning_pattern.value}`)
    }
    if (linguisticProfile.argument_structure?.value) {
      linguisticLines.push(`Argument structure: ${linguisticProfile.argument_structure.value}`)
    }
    if (linguisticProfile.vocabulary_signature?.value?.length) {
      linguisticLines.push(
        `Vocabulary signature: ${linguisticProfile.vocabulary_signature.value.slice(0, 8).join(', ')}`
      )
    }
    if (linguisticProfile.metaphor_domains?.value?.length) {
      linguisticLines.push(
        `Metaphor domains: ${linguisticProfile.metaphor_domains.value.slice(0, 5).join(', ')}`
      )
    }
    pushSection(sections, 'Linguistic profile', linguisticLines)
  }

  const styleFingerprint =
    profileResult.data?.style_fingerprint != null &&
    typeof profileResult.data.style_fingerprint === 'object'
      ? (profileResult.data.style_fingerprint as Record<string, string>)
      : null

  if (styleFingerprint) {
    const fingerprintLines = Object.entries(styleFingerprint)
      .slice(0, 6)
      .map(([key, value]) => `${key}: ${value}`)
    pushSection(sections, 'Style fingerprint', fingerprintLines)
  }

  const thoughtEvolution =
    profileResult.data?.thought_evolution != null &&
    typeof profileResult.data.thought_evolution === 'object'
      ? (profileResult.data.thought_evolution as ThoughtEvolution)
      : null
  const thoughtEvolutionInjection = buildThoughtEvolutionInjection(thoughtEvolution, 'agent')
  if (thoughtEvolutionInjection) {
    sections.push(thoughtEvolutionInjection)
  }

  if (sections.length === 0) {
    return null
  }

  const contextString = truncateToWordLimit(sections.join('\n\n'), MAX_CONTEXT_WORDS)
  return contextString || null
}
