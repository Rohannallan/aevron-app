import type {
  LinguisticProfile,
  ThoughtEvolution,
} from '@/lib/agents/cognitive-map-context'
import type { QuestionTension } from '@/lib/dashboard/pick-dashboard-question'

const FIELD_GATE = 0.5

function firstSentence(text: string): string {
  const t = text.trim()
  const match = t.match(/^[^.?!]+[.?!]?/)
  return match ? match[0].trim() : t
}

function extractVocabularyTerms(profile: LinguisticProfile | null): string[] {
  const field = profile?.vocabulary_signature
  if (!field || field.confidence <= FIELD_GATE) return []
  return field.value.filter(t => t.trim().length > 2).slice(0, 12)
}

function preferThinkerTerms(text: string, terms: string[]): string {
  if (!terms.length) return text
  return text
}

function epistemicStance(profile: LinguisticProfile | null): string | null {
  const field = profile?.epistemic_stance
  if (!field || field.confidence <= FIELD_GATE) return null
  return field.value
}

function selfDirected(evolution: ThoughtEvolution | null): boolean {
  const ratio = evolution?.aevron_influence_ratio
  return ratio != null && ratio < 0.22
}

function phraseContradiction(
  tension: QuestionTension,
  stance: string | null,
  selfDir: boolean
): string {
  const a = firstSentence(tension.premiseA ?? tension.anchorTexts[0] ?? 'one belief')
  const b = firstSentence(tension.premiseB ?? tension.anchorTexts[1] ?? 'another')
  if (selfDir) {
    return stance === 'questioning'
      ? `What would have to be true for both "${a}" and "${b}" to coexist?`
      : `You hold "${a}" and "${b}" — which one wins when both are live?`
  }
  return stance === 'questioning'
    ? `If "${a}" is true, what does "${b}" still assume?`
    : `If ${a}, why does ${b} still hold in your graph?`
}

function phraseImplication(
  tension: QuestionTension,
  _stance: string | null,
  selfDir: boolean
): string {
  const a = firstSentence(tension.premiseA ?? tension.anchorTexts[0] ?? '')
  const b = firstSentence(tension.premiseB ?? tension.anchorTexts[1] ?? '')
  const impl = (tension.implication ?? tension.rawQuestion ?? '').trim()
  if (!impl) return ''
  const kill = tension.wrongIf?.trim()
    ? ` Would be wrong if ${tension.wrongIf.trim().replace(/\.$/, '')}.`
    : ''
  if (a && b) {
    return selfDir
      ? `You wrote "${a}" You wrote "${b}" ${impl}${impl.endsWith('?') ? '' : '.'}${kill} Does that survive?`
      : `You wrote "${a}" You wrote "${b}" That entails: ${impl}${kill} Keep it or kill it?`
  }
  return `${impl}${kill} Keep it or kill it?`
}

function phrasePressure(
  tension: QuestionTension,
  stance: string | null,
  selfDir: boolean
): string {
  const q = (tension.rawQuestion ?? '').trim()
  if (!q) return ''
  if (q.endsWith('?')) return q
  if (selfDir) return `You keep circling this: ${q} — what's your actual answer?`
  return stance === 'declarative' ? `${q}?` : `What if ${q.charAt(0).toLowerCase()}${q.slice(1)}?`
}

function phraseConnection(
  tension: QuestionTension,
  _stance: string | null
): string {
  const a = firstSentence(tension.premiseA ?? tension.anchorTexts[0] ?? '')
  const b = firstSentence(tension.premiseB ?? tension.anchorTexts[1] ?? '')
  if (a && b) {
    return `You wrote "${a}" You wrote "${b}" What follows that you have not written?`
  }
  const claim = tension.implication?.trim()
  return claim ? `What follows from this that you have not written: ${claim}` : ''
}

function phraseShift(tension: QuestionTension, selfDir: boolean): string {
  const shift = tension.rawQuestion ?? ''
  if (selfDir) {
    return `You moved toward ${shift} — does that still hold?`
  }
  return `Last time you shifted toward ${shift} — is that still where you stand?`
}

export function phraseDashboardQuestion(
  tension: QuestionTension,
  linguisticProfile: LinguisticProfile | null,
  thoughtEvolution: ThoughtEvolution | null
): string {
  const stance = epistemicStance(linguisticProfile)
  const selfDir = selfDirected(thoughtEvolution)
  const vocab = extractVocabularyTerms(linguisticProfile)

  let question = ''
  switch (tension.source) {
    case 'contradiction':
      question = phraseContradiction(tension, stance, selfDir)
      break
    case 'implication':
      question = phraseImplication(tension, stance, selfDir)
      break
    case 'pressure_question':
    case 'questions_to_explore':
      question = phrasePressure(tension, stance, selfDir)
      break
    case 'connection_insight':
      question = phraseConnection(tension, stance)
      break
    case 'position_shift':
      question = phraseShift(tension, selfDir)
      break
    case 'cross_theme':
      question =
        tension.rawQuestion ??
        `Three threads in your graph share "${tension.themes[0] ?? 'the same assumption'}" — is that intentional?`
      break
    default:
      question = tension.rawQuestion ?? ''
  }

  return preferThinkerTerms(question.trim(), vocab)
}
