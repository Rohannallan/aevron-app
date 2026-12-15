import type { ExplorerIntent } from '@/lib/exploration/universal-context/types'
import { extractRecallSignals } from '@/lib/exploration/universal-context/recall-signals'

export { extractRecallSignals } from '@/lib/exploration/universal-context/recall-signals'
export type { RecallSignals } from '@/lib/exploration/universal-context/recall-signals'

export function detectExplorerIntents(message: string): ExplorerIntent[] {
  const text = message.trim()
  if (!text) return ['live_explore']

  const intents = new Set<ExplorerIntent>()

  const recallSession =
    /\b(bring (up|back)|find|show me|pull up|recall|where is|look up|open|get)\b/i.test(text) &&
    /\b(session|thread|conversation|exploration|that|my|the)\b/i.test(text)

  const recallArtifact =
    (/\b(bring (up|back)|find|show me|pull up|that|my|the)\b/i.test(text) &&
      /\b(reddit|linkedin|twitter|substack|newsletter|post|draft|write-?up|article|thread|copy|script|instagram|tiktok|youtube)\b/i.test(
        text
      )) ||
    /\b(the reddit post|that post|my post|linkedin post|that draft|my draft)\b/i.test(text) ||
    (/\b(last|latest|most recent|previous)\b/i.test(text) &&
      /\b(reddit|linkedin|twitter|substack|newsletter|post|draft|write-?up|article|thread|instagram|tiktok|youtube)\b/i.test(
        text
      )) ||
    (/\b(what was|what were|where is|where's|where were|remind me)\b/i.test(text) &&
      /\b(post|draft|write-?up|article|thread|copy|script|writing)\b/i.test(text)) ||
    /\b(you were|i was|we were)\s+(writing|working on|drafting)\b/i.test(text)

  const recency =
    /\b(recent|latest|last|most recent|newest|just captured|just logged)\b/i.test(text) &&
    /\b(idea|capture|thought|thing i)\b/i.test(text)

  const sinceLastVisit =
    /\b(since i (last )?(visited|logged in|was here)|while i was away|what('s| is) new|since last time)\b/i.test(
      text
    )

  const graphLookup =
    /\b(connection|connected|contradiction|contradictions|graph|impact|relate|relationship|how does .* connect|what connects)\b/i.test(
      text
    ) ||
    (/\b(ideas|captures)\b/i.test(text) &&
      /\b(connect|impact|affect|influence|tension)\b/i.test(text))

  const namedPlan =
    /\b(my plan|plan for|roadmap for|strategy for|gtm|go-to-market)\b/i.test(text) ||
    (/\bhow does\b/i.test(text) &&
      /\b(market|competition|competitor|economy|landscape|affect|impact)\b/i.test(text) &&
      /\b(plan|strategy|roadmap|idea|product|aevron)\b/i.test(text))

  const market =
    /\b(market|competitor|competition|industry trend|current landscape|what('s| is) happening in|macro|funding climate)\b/i.test(
      text
    )

  const agentOutput =
    /\b(what did|what does|validator|advisor|analyst|executor|explainer|developer|agent)\b/i.test(
      text
    ) &&
    /\b(say|said|recommend|find|verdict|output|think|conclude)\b/i.test(text)

  const crossFeature =
    /\b(development|developed|synthesis|syntheses|synthesi[sz]ed|what we built|what did we build|the plan we|roadmap we|go-to-market|gtm plan|analysis on|analyst report|advisor said|validator said|executor plan|developer output)\b/i.test(
      text
    ) ||
    (/\b(my|the|our)\b/i.test(text) &&
      /\b(development|synthesis|plan|roadmap|analysis|report|strategy)\b/i.test(text))

  if (recallSession) intents.add('recall_session')
  if (recallArtifact) intents.add('recall_artifact')
  if (recency) intents.add('recency')
  if (sinceLastVisit) intents.add('since_last_visit')
  if (graphLookup) intents.add('graph_lookup')
  if (namedPlan) intents.add('named_plan')
  if (market) intents.add('market_synthesis')
  if (agentOutput) intents.add('agent_output')
  if (crossFeature) intents.add('cross_feature')

  if (intents.size === 0) intents.add('live_explore')

  return [...intents]
}

/** @deprecated Prefer extractRecallSignals for artifact/session recall. */
export function extractSearchTerms(message: string): string {
  const { searchTerms } = extractRecallSignals(message)
  return searchTerms
}
