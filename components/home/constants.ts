/** Marketing home page (aevron.co) — shared content + tokens. */

import type { CSSProperties } from 'react'
import { colors } from '@/lib/design-tokens'

/**
 * Font family stacks. The actual faces are loaded via next/font in
 * app/page.tsx and exposed as CSS variables on the page wrapper.
 */
export const FONT = {
  /** Body, UI, nav */
  inter: 'var(--font-inter), Inter, system-ui, sans-serif',
  /** Eyebrows, labels, timestamps, system-feel text */
  mono: 'var(--font-jetbrains-mono), "JetBrains Mono", ui-monospace, monospace',
  /** Emphasis words + standalone payoff lines. Used sparingly, never paragraphs. */
  serif: 'var(--font-fraunces), Fraunces, Georgia, serif',
} as const

/** Shared eyebrow label styling — Hero, section intros, Privacy, etc. */
export const SECTION_EYEBROW_STYLE: CSSProperties = {
  fontFamily: FONT.mono,
  fontSize: 13,
  fontWeight: 500,
  letterSpacing: '0.2em',
  textTransform: 'uppercase',
  color: colors.accentLight,
}

/**
 * The product knowledge-graph theme palette, ported verbatim from
 * app/(main)/graph/_components/KnowledgeGraph.tsx so the home graph colors
 * match the real product exactly.
 */
export const THEME_PALETTE = [
  '#8b5cf6', // purple  — bridge
  '#0d9488', // teal    — cluster
  '#f59e0b', // amber   — peripheral
  '#3b82f6', // blue
  '#10b981', // emerald
  '#ec4899', // pink
  '#6366f1', // indigo
  '#f97316', // orange
] as const

/** Maps a node theme to its product palette color. */
export const THEME_COLORS: Record<string, string> = {
  avoidance: '#8b5cf6',
  metrics: '#0d9488',
  learning: '#f59e0b',
  research: '#3b82f6',
  product: '#10b981',
  competition: '#ec4899',
  meta: '#6366f1',
}

export type Thought = {
  text: string
  /** Part of the "delay cluster" that connects during the synthesis demo. */
  cluster?: boolean
  /** Theme drives node color and cross-domain edge detection (same as product). */
  theme: keyof typeof THEME_COLORS
}

/**
 * The 17 locked thoughts that populate the synthesis canvas. Themes are
 * assigned deliberately by register so colors distribute across the product
 * palette; the four avoidance thoughts share the bridge/purple theme and are
 * the cluster that connects on screen.
 */
export const THOUGHTS: Thought[] = [
  { text: 'team only moves fast right before a deadline', cluster: true, theme: 'avoidance' },
  { text: 'CAC has been climbing for three months, nobody caught it', theme: 'metrics' },
  { text: 'want to actually understand Bayesian inference properly, not just the formula', theme: 'learning' },
  { text: "control group in the study wasn't neutral, environment changed too", theme: 'research' },
  { text: 'keep pushing the project start to next Monday', cluster: true, theme: 'avoidance' },
  { text: 'brand search might be inflating our acquisition numbers', theme: 'metrics' },
  { text: 'look into how spaced repetition actually works for long term memory', theme: 'learning' },
  { text: "didn't want to be the one explaining the roadmap if it slipped", cluster: true, theme: 'avoidance' },
  { text: 'good onboarding removes a decision instead of explaining one', theme: 'product' },
  { text: 'bookmarked another strategy framework, never go back to these', theme: 'learning' },
  { text: 'retention drop lines up with support response time, check this', theme: 'metrics' },
  { text: 'the outlier in our data might be the actual story', theme: 'research' },
  { text: 'price increases lose fewer customers than expected, look into churn data', theme: 'metrics' },
  { text: 'read about second-order thinking, want to apply it to planning', theme: 'learning' },
  { text: 'strategy priorities I keep putting off until things calm down', cluster: true, theme: 'avoidance' },
  { text: 'competitor won by naming the problem first, not by building first', theme: 'competition' },
  { text: 'is this decision actually data driven or just confident-looking', theme: 'meta' },
]

/** Content Block 1 — "what Aevron is" pipeline, revealed as a scroll sequence. */
export const WHAT_IS_DEFINITION_LEAD = 'Autonomous cognitive infrastructure.'
export const WHAT_IS_DEFINITION_REST =
  'A system that captures, develops, and compounds human thinking over time.'

export const CAPABILITIES: { verb: string; rest: string }[] = [
  { verb: 'Captures', rest: 'raw thoughts instantly' },
  { verb: 'Connects', rest: 'typed structure on a corpus map — or stays silent' },
  { verb: 'Detects', rest: 'patterns, themes, and contradictions' },
  { verb: 'Develops', rest: 'concepts autonomously in the background' },
  { verb: 'Compounds', rest: 'human thinking over time' },
]

/** Content Block 2 — "what it is building toward" (vision teaser). */
export const BUILDING_TOWARD_LEAD = 'Aevron is building toward a persistent model of how you think.'
export const BUILDING_TOWARD_ELEMENTS = [
  'Reasoning patterns',
  'Intellectual interests',
  'Conceptual relationships',
  'Expression style',
  'Evolving beliefs',
  'Hidden cognitive structures',
] as const

/** Building Toward label focus. Conceptual relationships tracks typed map structure + C. */
export const BUILDING_TOWARD_EXPLANATIONS: Record<
  (typeof BUILDING_TOWARD_ELEMENTS)[number],
  string
> = {
  'Reasoning patterns':
    "Not what you think, but how you get there. Aevron learns whether you reason from evidence outward or from a conclusion backward, so it can meet your thinking the way you actually think, not the way a generic assistant assumes.",
  'Intellectual interests':
    "The themes you keep returning to, even across unrelated captures. Aevron notices what you're actually curious about over time, not just what you happened to type once.",
  'Conceptual relationships':
    "Typed structure on your corpus map — supports, tests, contradicts. That is what agents reason over when they advise or decide. A new thought is what two of your captures entail, shown to keep or kill — not a caption on the line.",
  'Expression style':
    'Your sentence rhythm, your vocabulary, the way you build an argument. Development that sounds like you — whether that is an essay, a decision memo, a strategy, or a research note.',
  'Evolving beliefs':
    'What you believed in January and what you believe now, on the same subject. Most thinking changes quietly. Aevron is the only place that record actually exists.',
  'Hidden cognitive structures':
    "The assumptions underneath your reasoning that you would never think to say out loud, because you didn't know they were there. This is the part no notes app can ever see.",
}

/** Non-focused label/node opacity when one dimension is selected. */
export const BUILDING_TOWARD_DIM_OPACITY = 0.25

/** The thought the capture bar is prefilled with. */
export const CAPTURE_PREFILL =
  'Finally shipped the side project right after I stopped updating anyone on it.'

/** Insight shown the first time the delay cluster connects. */
export const INSIGHT_INITIAL =
  "Across these, the delay isn't about time or energy. It happens specifically at the point where the work would become attributable to you. You're not avoiding the task. You're avoiding the moment it gets your name on it before you know if it works."

/** Insight after the capture is submitted and the new node joins the cluster. */
export const INSIGHT_REVISED =
  'It was never about responsibility. It was about being watched while it might fail.'

/** Hero "since you were last here" banner lines (typed in sequence). */
export const HERO_BANNER = {
  summary: 'Aevron worked on 12 ideas \u00b7 2 thoughts to keep or kill',
  development:
    'Latest: your note on pricing tolerance grew into a full argument about churn while you were away.',
  timestamp: "2 days ago. You hadn't opened the app.",
} as const
