'use client'

import type { CSSProperties } from 'react'
import type { AdvisorOutput } from '@/app/agents/advisor'
import type { AnalystOutput } from '@/app/agents/analyst'
import type { ExplainerOutput } from '@/app/agents/explainer'
import type { ArtifactType, ExecutorOutput } from '@/app/agents/executor-output'
import type { SignalOutput } from '@/app/agents/signal'
import type { ValidatorOutput } from '@/app/agents/validator'
import { hasLatestDevelopment } from '@/lib/ideas/agent-output-status'
import type { IdeaData } from './types'

const AGENT_BADGE_LABELS: Record<string, string> = {
  developer: 'Developer · Developed',
  explainer: 'Explainer · Explained',
  validator_pursue: 'Validator · Pursue',
  validator_pivot: 'Validator · Pivot',
  validator_kill: 'Validator · Kill',
  validator_wait: 'Validator · Wait',
  advisor_yes: 'Advisor · Yes',
  advisor_no: 'Advisor · No',
  advisor_not_yet: 'Advisor · Not yet',
  advisor_reframe: 'Advisor · Reframe',
  analyst_above: 'Analyst · Above prior',
  analyst_below: 'Analyst · Below prior',
  analyst_at: 'Analyst · In line with prior',
  analyst_unclear: 'Analyst · No prior to compare',
  executor_gtm: 'Executor · GTM Plan',
  executor_generic: 'Executor · Plan',
  executor_pitch: 'Executor · Pitch',
  executor_campaign: 'Executor · Campaign',
  executor_roadmap: 'Executor · Roadmap',
  executor_hiring: 'Executor · Hiring Brief',
  executor_study: 'Executor · Study Plan',
  executor_research: 'Executor · Research Plan',
  signal_confirms: 'Signal · Confirms',
  signal_contradicts: 'Signal · Contradicts',
  signal_reframes: 'Signal · Reframes',
  signal_extends: 'Signal · Extends',
}

const badgeStyle = (bg: string, border: string, color: string): CSSProperties => ({
  display: 'inline-block',
  alignSelf: 'flex-start',
  padding: '2px 8px',
  borderRadius: 6,
  fontFamily: 'Inter, sans-serif',
  fontSize: 10,
  fontWeight: 600,
  letterSpacing: '0.02em',
  background: bg,
  border: `1px solid ${border}`,
  color,
})

const previewTextStyle: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  color: 'rgba(226, 232, 240, 0.85)',
  lineHeight: 1.55,
  margin: 0,
  display: '-webkit-box',
  WebkitLineClamp: 3,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
}

function truncate(text: string, maxLen: number): string {
  const t = text.trim()
  if (t.length <= maxLen) return t
  return `${t.slice(0, maxLen).trim()}…`
}

function firstSentence(text: string): string {
  const t = text.trim()
  if (!t) return ''
  const match = t.match(/^[^.!?]+[.!?]/)
  return match ? match[0].trim() : truncate(t, 220)
}

function badgeLabel(key: string): string {
  return AGENT_BADGE_LABELS[key] ?? key
}

function PreviewBlock({
  badgeKey,
  colors,
  preview,
}: {
  badgeKey: string
  colors: { bg: string; border: string; color: string }
  preview: string
}) {
  if (!preview.trim()) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={badgeStyle(colors.bg, colors.border, colors.color)}>
        {badgeLabel(badgeKey)}
      </span>
      <p style={previewTextStyle}>{preview}</p>
    </div>
  )
}

type Props = {
  idea: IdeaData
}

export default function DevelopedIdeaCardPreview({ idea }: Props) {
  const agent = idea.latest_agent_type
  const output = idea.latest_progression_output
  const activeDev = idea.developments[0] ?? null

  if (agent === 'validator' && output) {
    const v = output as unknown as ValidatorOutput
    const badgeKey = `validator_${v.verdict}`
    const verdictColors: Record<string, { bg: string; border: string; color: string }> = {
      pursue: { bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.3)', color: '#34d399' },
      pivot: { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.3)', color: '#fbbf24' },
      kill: { bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.3)', color: '#f87171' },
      wait: { bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.3)', color: '#94a3b8' },
    }
    const colors = verdictColors[v.verdict] ?? verdictColors.wait
    return (
      <PreviewBlock
        badgeKey={badgeKey}
        colors={colors}
        preview={truncate(firstSentence(v.verdict_reasoning), 220)}
      />
    )
  }

  if (agent === 'advisor' && output) {
    const a = output as unknown as AdvisorOutput
    return (
      <PreviewBlock
        badgeKey={`advisor_${a.recommendation}`}
        colors={{ bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.3)', color: '#fbbf24' }}
        preview={truncate(firstSentence(a.recommendation_reasoning), 220)}
      />
    )
  }

  if (agent === 'analyst' && output) {
    const a = output as unknown as AnalystOutput
    const signal = a.how_you_compare?.signal ?? 'unclear'
    return (
      <PreviewBlock
        badgeKey={`analyst_${signal}`}
        colors={{ bg: 'rgba(20,184,166,0.12)', border: 'rgba(20,184,166,0.3)', color: '#2dd4bf' }}
        preview={truncate(a.hidden_signal, 220)}
      />
    )
  }

  if (agent === 'executor' && output) {
    const e = output as unknown as ExecutorOutput
    const badgeKeyMap: Partial<Record<ArtifactType, string>> = {
      gtm_outreach_sequence: 'executor_gtm',
      pitch_narrative: 'executor_pitch',
      campaign_brief: 'executor_campaign',
      product_roadmap: 'executor_roadmap',
      hiring_brief: 'executor_hiring',
      study_plan: 'executor_study',
      research_plan: 'executor_research',
      generic_execution_plan: 'executor_generic',
    }
    const badgeKey = badgeKeyMap[e.artifact_type] ?? 'executor_generic'
    const firstAction =
      e.artifact && 'first_action' in e.artifact
        ? String(e.artifact.first_action ?? '')
        : ''
    return (
      <PreviewBlock
        badgeKey={badgeKey}
        colors={{ bg: 'rgba(249,115,22,0.12)', border: 'rgba(249,115,22,0.3)', color: '#fb923c' }}
        preview={truncate(firstAction, 220)}
      />
    )
  }

  if (agent === 'explainer' && output) {
    const e = output as unknown as ExplainerOutput
    return (
      <PreviewBlock
        badgeKey="explainer"
        colors={{ bg: 'rgba(59,130,246,0.12)', border: 'rgba(59,130,246,0.3)', color: '#60a5fa' }}
        preview={truncate(e.understanding_gap, 220)}
      />
    )
  }

  if (agent === 'signal' && output) {
    const s = output as unknown as SignalOutput
    const badgeKey = `signal_${s.signal_type}`
    return (
      <PreviewBlock
        badgeKey={badgeKey}
        colors={{ bg: 'rgba(234,179,8,0.12)', border: 'rgba(234,179,8,0.3)', color: '#fde047' }}
        preview={truncate(s.pattern, 220)}
      />
    )
  }

  const angles =
    activeDev?.development_mode === 'analytical' || activeDev?.development_mode === 'conceptual'
      ? activeDev.mode_output?.pressure_question
        ? [activeDev.mode_output.pressure_question]
        : []
      : activeDev?.suggested_angles
        ? activeDev.suggested_angles.split('\n\n').filter(Boolean).slice(0, 3)
        : []

  if (hasLatestDevelopment(idea) && activeDev?.opening_paragraph) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span
          style={badgeStyle(
            'rgba(139, 92, 246, 0.15)',
            'rgba(139, 92, 246, 0.35)',
            '#a78bfa'
          )}
        >
          {badgeLabel('developer')}
        </span>
        <p style={{ ...previewTextStyle, WebkitLineClamp: 2 }}>{activeDev.opening_paragraph}</p>
        {angles.length > 0 && (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {angles.map((angle, i) => (
              <li
                key={i}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  fontStyle: 'italic',
                  color: 'rgba(167, 139, 250, 0.75)',
                  lineHeight: 1.6,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                • {angle}
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  return null
}
