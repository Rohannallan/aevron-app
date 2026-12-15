'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { fetchExecutorOutput } from '@/lib/data/fetch-validator-output'
import { artifactToMarkdown } from '@/app/agents/executor-output'
import type {
  ExecutorOutput,
  GTMArtifact,
  GenericExecutionPlan,
  PitchNarrativeArtifact,
  CampaignBriefArtifact,
  ProductRoadmapArtifact,
  HiringBriefArtifact,
} from '@/app/agents/executor-output'
import {
  applyPillMutedHover,
  pillMuted,
  resetPillMutedHover,
} from '@/lib/ui/pill-button'
import {
  artifactPlanLabel,
  buildArtifactNavTitle,
} from '@/lib/ideas/artifact-page-title'

// ---------------------------------------------------------------------------
// Page shell
// ---------------------------------------------------------------------------

export default function ArtifactPage() {
  const params = useParams()
  const router = useRouter()
  const ideaId = params.ideaId as string

  const [output, setOutput] = useState<ExecutorOutput | null>(null)
  const [createdAt, setCreatedAt] = useState<string | null>(null)
  const [ideaContent, setIdeaContent] = useState('')
  const [ideaThemes, setIdeaThemes] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!ideaId) return
    const supabase = createClient()
    void Promise.all([
      fetchExecutorOutput(supabase, ideaId),
      supabase.from('ideas').select('raw_content, themes').eq('id', ideaId).single(),
    ]).then(([result, ideaRes]) => {
      setOutput(result?.output ?? null)
      setCreatedAt(result?.createdAt ?? null)
      if (ideaRes.data?.raw_content) setIdeaContent(ideaRes.data.raw_content)
      if (Array.isArray(ideaRes.data?.themes)) setIdeaThemes(ideaRes.data.themes)
      setLoading(false)
    })
  }, [ideaId])

  const navTitle = useMemo(() => {
    if (!output) return ''
    return buildArtifactNavTitle({
      themes: ideaThemes,
      rawContent: ideaContent,
      planLabel: artifactPlanLabel(output.artifact_type),
    })
  }, [output, ideaThemes, ideaContent])

  function handleCopy() {
    if (!output) return
    navigator.clipboard.writeText(artifactToMarkdown(output)).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  function handleDownload() {
    if (!output) return
    const blob = new Blob([artifactToMarkdown(output)], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${output.artifact_type.replace(/_/g, '-')}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (loading) return <LoadingState />
  if (!output) return <EmptyState />

  return (
    <div style={{ minHeight: '100vh', background: '#080810' }}>

      <div style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 50,
        height: 52,
        background: 'rgba(8,8,16,0.96)',
        borderBottom: '1px solid rgba(255,255,255,0.06)',
        display: 'flex', alignItems: 'center',
        padding: '0 32px',
        gap: 16,
        backdropFilter: 'blur(12px)',
      }}>
        <button
          type="button"
          className="btn-press"
          onClick={() => router.back()}
          style={{
            ...pillMuted,
            height: 32,
            padding: '0 14px',
            borderRadius: 7,
          }}
          onMouseEnter={e => applyPillMutedHover(e.currentTarget)}
          onMouseLeave={e => resetPillMutedHover(e.currentTarget)}
        >
          Back
        </button>

        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#64748b',
            maxWidth: 400,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {navTitle}
        </div>

        <div style={{ flex: 1 }} />

        <button
          onClick={handleCopy}
          style={{
            height: 32, padding: '0 14px',
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 7, cursor: 'pointer',
            fontFamily: 'Inter, sans-serif', fontSize: 12,
            color: copied ? '#34d399' : '#94a3b8',
            transition: 'all 150ms',
          }}
        >
          {copied ? '✓ Copied' : 'Copy'}
        </button>

        <button
          onClick={handleDownload}
          style={{
            height: 32, padding: '0 14px',
            background: 'rgba(139,92,246,0.1)',
            border: '1px solid rgba(139,92,246,0.25)',
            borderRadius: 7, cursor: 'pointer',
            fontFamily: 'Inter, sans-serif', fontSize: 12,
            color: '#a78bfa', transition: 'all 150ms',
          }}
        >
          Download .md
        </button>
      </div>

      <div style={{ paddingTop: 52 }}>
        {renderArtifact(output, createdAt)}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Artifact render switch
// ---------------------------------------------------------------------------

function renderArtifact(output: ExecutorOutput, createdAt: string | null) {
  switch (output.artifact_type) {
    case 'gtm_outreach_sequence':
      return <GTMArtifactView artifact={output.artifact as GTMArtifact} createdAt={createdAt} />
    case 'pitch_narrative':
      return <PitchNarrativeView artifact={output.artifact as PitchNarrativeArtifact} />
    case 'campaign_brief':
      return <CampaignBriefView artifact={output.artifact as CampaignBriefArtifact} />
    case 'product_roadmap':
      return <ProductRoadmapView artifact={output.artifact as ProductRoadmapArtifact} />
    case 'hiring_brief':
      return <HiringBriefView artifact={output.artifact as HiringBriefArtifact} />
    default:
      return <GenericArtifactView artifact={output.artifact as GenericExecutionPlan} />
  }
}

// ---------------------------------------------------------------------------
// Pitch Narrative View
// ---------------------------------------------------------------------------

function PitchNarrativeView({ artifact }: { artifact: PitchNarrativeArtifact }) {
  return (
    <div style={{ padding: '48px 64px' }}>
      <div style={{ marginBottom: 40 }}>
        <SectionLabel>Pitch Narrative</SectionLabel>
        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 20, fontWeight: 600, color: '#f1f5f9', margin: '0 0 24px', lineHeight: 1.5 }}>
          {artifact.elevator_pitch}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 48, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>

          <section>
            <SectionLabel>Problem</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Statement" value={artifact.problem.statement} />
              <Field label="Who feels it" value={artifact.problem.who_feels_it} />
              <Field label="Why now" value={artifact.problem.why_now} accent="#fb923c" />
              <Field label="Evidence" value={artifact.problem.evidence} />
            </div>
          </section>

          <section>
            <SectionLabel>Solution</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="What it does" value={artifact.solution.what_it_does} />
              <Field label="Key insight" value={artifact.solution.key_insight} accent="#8b5cf6" />
              <Field label="Differentiation" value={artifact.solution.differentiation} />
            </div>
          </section>

          <section>
            <SectionLabel>Traction</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Strongest signal" value={artifact.traction.strongest_signal} accent="#34d399" />
              <Field label="Metric" value={artifact.traction.metric} />
              <Field label="Context" value={artifact.traction.context} />
            </div>
          </section>

          <section>
            <SectionLabel>Ask</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="What" value={artifact.ask.what} />
              {artifact.ask.amount && <Field label="Amount" value={artifact.ask.amount} />}
              <Field label="Use of funds" value={artifact.ask.use_of_funds} />
              <Field label="Milestone" value={artifact.ask.milestone} accent="#34d399" />
            </div>
          </section>

          <div style={{
            padding: '20px 24px',
            background: 'rgba(139,92,246,0.08)',
            border: '1px solid rgba(139,92,246,0.2)',
            borderRadius: 12,
            borderLeft: '4px solid #8b5cf6',
          }}>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '0.08em', marginBottom: 10 }}>
              NARRATIVE ARC
            </div>
            <p style={{ ...bodyStyle, fontSize: 15, fontStyle: 'italic', margin: 0 }}>
              {artifact.narrative_arc}
            </p>
          </div>

          <div style={{
            paddingTop: 24,
            borderTop: '1px solid rgba(255,255,255,0.04)',
            fontFamily: 'Inter, sans-serif', fontSize: 12,
            color: '#2d3748', lineHeight: 1.6, fontStyle: 'italic',
          }}>
            {artifact.graph_grounding}
          </div>
        </div>

        <div style={{ position: 'sticky', top: 72 }}>
          <FirstActionCard value={artifact.first_action} />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Campaign Brief View
// ---------------------------------------------------------------------------

function CampaignBriefView({ artifact }: { artifact: CampaignBriefArtifact }) {
  return (
    <div style={{ padding: '48px 64px' }}>
      <div style={{ marginBottom: 40 }}>
        <SectionLabel>Campaign Brief</SectionLabel>
        <h1 style={{ fontFamily: 'Inter, sans-serif', fontSize: 26, fontWeight: 700, color: '#f1f5f9', margin: 0 }}>
          {artifact.core_message.headline}
        </h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 48, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>

          <section>
            <SectionLabel>Objective</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Goal" value={artifact.objective.goal} />
              <Field label="Metric" value={artifact.objective.metric} />
              <Field label="Target" value={artifact.objective.target} accent="#34d399" />
              <Field label="Timeframe" value={artifact.objective.timeframe} />
            </div>
          </section>

          <section>
            <SectionLabel>Audience</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Primary" value={artifact.audience.primary} />
              <Field label="Insight" value={artifact.audience.insight} accent="#8b5cf6" />
              <Field label="Where to reach" value={artifact.audience.where_to_reach} />
              <Field label="Message that moves them" value={artifact.audience.message_that_moves_them} />
            </div>
          </section>

          <section>
            <SectionLabel>Core Message</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Proof point" value={artifact.core_message.proof_point} />
              <Field label="Call to action" value={artifact.core_message.call_to_action} accent="#fb923c" />
            </div>
          </section>

          <section>
            <SectionLabel>Channels</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {artifact.channels.map((ch, i) => (
                <div key={i} style={{
                  padding: '16px 20px',
                  background: 'rgba(255,255,255,0.02)',
                  border: '1px solid rgba(255,255,255,0.06)',
                  borderRadius: 10,
                }}>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 14, fontWeight: 600, color: '#f1f5f9', marginBottom: 8 }}>
                    {ch.channel}
                  </div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#64748b', marginBottom: 4 }}>
                    Why: {ch.why}
                  </div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#64748b', marginBottom: 4 }}>
                    Format: {ch.format}
                  </div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#8b5cf6' }}>
                    Budget: {ch.budget_allocation}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <SectionLabel>Creative Brief</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Tone" value={artifact.creative_brief.tone} />
              <Field label="What to avoid" value={artifact.creative_brief.what_to_avoid} accent="#ef4444" />
              <Field label="Reference point" value={artifact.creative_brief.reference_point} />
            </div>
          </section>

          <section>
            <SectionLabel>Success Metrics</SectionLabel>
            <div style={{
              background: 'rgba(255,255,255,0.02)',
              border: '1px solid rgba(255,255,255,0.06)',
              borderRadius: 10,
              overflow: 'hidden',
            }}>
              <div style={{
                display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
                padding: '10px 16px',
                borderBottom: '1px solid rgba(255,255,255,0.06)',
              }}>
                {['Metric', 'Baseline', 'Target'].map(h => (
                  <div key={h} style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#475569', letterSpacing: '0.06em' }}>
                    {h}
                  </div>
                ))}
              </div>
              {artifact.success_metrics.map((m, i) => (
                <div key={i} style={{
                  display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
                  padding: '12px 16px',
                  borderBottom: i < artifact.success_metrics.length - 1 ? '1px solid rgba(255,255,255,0.04)' : undefined,
                }}>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#f1f5f9' }}>{m.metric}</div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#64748b' }}>{m.baseline}</div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#34d399' }}>{m.target}</div>
                </div>
              ))}
            </div>
          </section>

          <div style={{
            paddingTop: 24,
            borderTop: '1px solid rgba(255,255,255,0.04)',
            fontFamily: 'Inter, sans-serif', fontSize: 12,
            color: '#2d3748', lineHeight: 1.6, fontStyle: 'italic',
          }}>
            {artifact.graph_grounding}
          </div>
        </div>

        <div style={{ position: 'sticky', top: 72 }}>
          <FirstActionCard value={artifact.first_action} />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Product Roadmap View
// ---------------------------------------------------------------------------

function ProductRoadmapView({ artifact }: { artifact: ProductRoadmapArtifact }) {
  return (
    <div style={{ padding: '48px 64px' }}>
      <div style={{ marginBottom: 40 }}>
        <SectionLabel>Product Roadmap</SectionLabel>
        <h1 style={{ fontFamily: 'Inter, sans-serif', fontSize: 22, fontWeight: 700, color: '#f1f5f9', margin: '0 0 8px' }}>
          {artifact.north_star.outcome}
        </h1>
        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#475569', margin: 0 }}>
          {artifact.north_star.metric} · {artifact.north_star.current_baseline} → {artifact.north_star.target}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 48, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>

          {/* Now / Next / Later columns */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
            {[
              { phase: artifact.now, accentColor: '#34d399', label: 'NOW' },
              { phase: artifact.next, accentColor: '#60a5fa', label: 'NEXT' },
            ].map(({ phase, accentColor, label }) => (
              <div key={label} style={{
                padding: '20px',
                background: 'rgba(255,255,255,0.02)',
                border: `1px solid ${accentColor}33`,
                borderTop: `3px solid ${accentColor}`,
                borderRadius: 10,
              }}>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: accentColor, letterSpacing: '0.08em', marginBottom: 4 }}>
                  {label}
                </div>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 14, fontWeight: 600, color: '#f1f5f9', marginBottom: 4 }}>
                  {phase.label}
                </div>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#475569', marginBottom: 12 }}>
                  {phase.duration}
                </div>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#94a3b8', marginBottom: 16, fontStyle: 'italic' }}>
                  {phase.focus}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {'features' in phase && phase.features.map((f, i) => (
                    <div key={i} style={{
                      padding: '10px 12px',
                      background: 'rgba(0,0,0,0.2)',
                      borderRadius: 8,
                    }}>
                      <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, fontWeight: 600, color: '#e2e8f0', marginBottom: 4 }}>
                        {f.feature}
                      </div>
                      <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#64748b' }}>
                        {'why_now' in f ? f.why_now : `Depends on: ${(f as { depends_on: string }).depends_on}`}
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{
                  marginTop: 16, padding: '10px 12px',
                  background: `${accentColor}0f`,
                  border: `1px solid ${accentColor}33`,
                  borderRadius: 8,
                  fontFamily: 'Inter, sans-serif', fontSize: 11, color: accentColor,
                }}>
                  Gate: {phase.gate}
                </div>
              </div>
            ))}

            <div style={{
              padding: '20px',
              background: 'rgba(255,255,255,0.01)',
              border: '1px solid rgba(255,255,255,0.06)',
              borderTop: '3px solid #475569',
              borderRadius: 10,
            }}>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#475569', letterSpacing: '0.08em', marginBottom: 4 }}>
                LATER
              </div>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 14, fontWeight: 600, color: '#94a3b8', marginBottom: 4 }}>
                {artifact.later.label}
              </div>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#334155', marginBottom: 16, fontStyle: 'italic' }}>
                Unlocks when: {artifact.later.unlock_condition}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {artifact.later.items.map((item, i) => (
                  <div key={i} style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#475569' }}>
                    · {item}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <section>
            <SectionLabel>Sequencing Rationale</SectionLabel>
            <p style={bodyStyle}>{artifact.sequencing_rationale}</p>
          </section>

          <div style={{
            padding: '14px 18px',
            background: 'rgba(239,68,68,0.05)',
            border: '1px solid rgba(239,68,68,0.15)',
            borderRadius: 10,
          }}>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#ef4444', marginBottom: 6 }}>Biggest sequencing risk</div>
            <p style={{ ...bodyStyle, fontSize: 13, margin: 0 }}>{artifact.biggest_sequencing_risk}</p>
          </div>

          <div style={{
            paddingTop: 24,
            borderTop: '1px solid rgba(255,255,255,0.04)',
            fontFamily: 'Inter, sans-serif', fontSize: 12,
            color: '#2d3748', lineHeight: 1.6, fontStyle: 'italic',
          }}>
            {artifact.graph_grounding}
          </div>
        </div>

        <div style={{ position: 'sticky', top: 72 }}>
          <FirstActionCard value={artifact.first_action} />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Hiring Brief View
// ---------------------------------------------------------------------------

function HiringBriefView({ artifact }: { artifact: HiringBriefArtifact }) {
  return (
    <div style={{ padding: '48px 64px' }}>
      <div style={{ marginBottom: 40 }}>
        <SectionLabel>Hiring Brief</SectionLabel>
        <h1 style={{ fontFamily: 'Inter, sans-serif', fontSize: 26, fontWeight: 700, color: '#f1f5f9', margin: '0 0 8px' }}>
          {artifact.role.title}
        </h1>
        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#475569', margin: 0 }}>
          Reports to {artifact.role.reports_to}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 48, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>

          <section>
            <SectionLabel>Role</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Why now" value={artifact.role.why_now} accent="#fb923c" />
              <Field label="Scope" value={artifact.role.scope} />
            </div>
          </section>

          <section>
            <SectionLabel>Success Profile</SectionLabel>
            <div style={{
              padding: '16px 20px',
              background: 'rgba(52,211,153,0.06)',
              border: '1px solid rgba(52,211,153,0.2)',
              borderRadius: 10,
              marginBottom: 16,
            }}>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#34d399', letterSpacing: '0.08em', marginBottom: 8 }}>
                WHAT GREAT LOOKS LIKE IN 90 DAYS
              </div>
              <p style={{ ...bodyStyle, fontSize: 14, margin: 0 }}>{artifact.success_profile.what_great_looks_like}</p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <ListCard label="Must haves" items={artifact.success_profile.must_haves} accent="#f1f5f9" />
              <ListCard label="Nice to haves" items={artifact.success_profile.nice_to_haves} accent="#64748b" />
            </div>
            <div style={{ marginTop: 12 }}>
              <ListCard label="Red flags" items={artifact.success_profile.red_flags} accent="#ef4444" />
            </div>
          </section>

          <section>
            <SectionLabel>Sourcing</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Where to find them" value={artifact.sourcing.where_to_find_them} />
              <Field label="Referral ask" value={artifact.sourcing.referral_ask} accent="#8b5cf6" />
              <Field label="Outreach hook" value={artifact.sourcing.outreach_hook} />
            </div>
          </section>

          <section>
            <SectionLabel>Evaluation</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Screen" value={artifact.evaluation.screen} />
              <Field label="Work sample" value={artifact.evaluation.work_sample} accent="#60a5fa" />
              <Field label="Final signal" value={artifact.evaluation.final_signal} accent="#8b5cf6" />
            </div>
          </section>

          <section>
            <SectionLabel>Compensation</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Range" value={artifact.compensation.range} />
              {artifact.compensation.equity && <Field label="Equity" value={artifact.compensation.equity} />}
              <Field label="Rationale" value={artifact.compensation.rationale} />
            </div>
          </section>

          <div style={{
            paddingTop: 24,
            borderTop: '1px solid rgba(255,255,255,0.04)',
            fontFamily: 'Inter, sans-serif', fontSize: 12,
            color: '#2d3748', lineHeight: 1.6, fontStyle: 'italic',
          }}>
            {artifact.graph_grounding}
          </div>
        </div>

        <div style={{ position: 'sticky', top: 72 }}>
          <FirstActionCard value={artifact.first_action} />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// GTM Artifact View — two column layout
// ---------------------------------------------------------------------------

function GTMArtifactView({
  artifact,
  createdAt,
}: {
  artifact: GTMArtifact
  createdAt: string | null
}) {
  const heroTitle = artifact.leverage_point.label || 'GTM Plan'
  const generatedLabel = createdAt
    ? new Date(createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Recently generated'

  return (
    <div>
      <div style={{
        padding: '48px 48px 32px',
        borderBottom: '1px solid rgba(255,255,255,0.04)',
      }}>
        <div style={{
          fontFamily: 'Inter, sans-serif', fontSize: 11, fontWeight: 600,
          color: '#475569', letterSpacing: '0.1em', textTransform: 'uppercase',
          marginBottom: 12,
        }}>
          GTM Outreach Sequence
        </div>
        <h1 style={{
          fontFamily: 'Inter, sans-serif', fontSize: 28, fontWeight: 700,
          color: '#f1f5f9', margin: 0, lineHeight: 1.3,
        }}>
          {heroTitle}
        </h1>
        <p style={{
          fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#475569',
          marginTop: 8, marginBottom: 0,
        }}>
          {generatedLabel} · grounded in your graph · {artifact.minimum_sequence.length}-step sequence
        </p>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: '1fr 340px',
        gap: 0,
        alignItems: 'start',
        minHeight: 'calc(100vh - 52px - 120px)',
      }}>

        <div style={{
          padding: '40px 48px',
          borderRight: '1px solid rgba(255,255,255,0.04)',
          display: 'flex', flexDirection: 'column', gap: 52,
        }}>

          {/* Channel validation — before copy optimization */}
          <section>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <SectionLabel style={{ marginBottom: 0 }}>Channel</SectionLabel>
              <div style={{
                padding: '2px 10px',
                borderRadius: 20,
                fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700,
                letterSpacing: '0.08em', textTransform: 'uppercase',
                background: artifact.channel.status === 'validated'
                  ? 'rgba(16,185,129,0.12)'
                  : 'rgba(249,115,22,0.12)',
                border: artifact.channel.status === 'validated'
                  ? '1px solid rgba(16,185,129,0.3)'
                  : '1px solid rgba(249,115,22,0.3)',
                color: artifact.channel.status === 'validated' ? '#34d399' : '#fb923c',
              }}>
                {artifact.channel.status === 'validated' ? 'Validated' : 'Unvalidated'}
              </div>
            </div>

            <p style={{ ...bodyStyle, fontSize: 15, fontWeight: 600, color: '#f1f5f9', marginBottom: 8 }}>
              {artifact.channel.primary_channel}
            </p>
            <p style={bodyStyle}>{artifact.channel.audience_channel_fit}</p>

            {artifact.channel.alternatives.length > 0 && (
              <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {artifact.channel.alternatives.map((alt, i) => (
                  <div key={i} style={{
                    padding: '10px 14px',
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    borderRadius: 8,
                  }}>
                    <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, fontWeight: 600, color: '#94a3b8' }}>
                      {alt.channel}
                    </span>
                    <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#64748b' }}>
                      {' — '}{alt.fit}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div style={{
              marginTop: 16,
              padding: '14px 18px',
              background: 'rgba(249,115,22,0.06)',
              border: '1px solid rgba(249,115,22,0.2)',
              borderRadius: 10,
            }}>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#fb923c', letterSpacing: '0.08em', marginBottom: 8 }}>
                VALIDATION TEST
              </div>
              <p style={{ ...bodyStyle, fontSize: 13, margin: 0 }}>{artifact.channel.validation_test}</p>
            </div>
          </section>

          {/* Leverage point — most prominent */}
          <section>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <SectionLabel style={{ marginBottom: 0 }}>{artifact.leverage_point.label}</SectionLabel>
              <div style={{
                padding: '2px 10px',
                background: 'rgba(139,92,246,0.15)',
                border: '1px solid rgba(139,92,246,0.3)',
                borderRadius: 20,
                fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700,
                color: '#8b5cf6', letterSpacing: '0.08em',
              }}>
                THE LEVERAGE POINT
              </div>
            </div>

            <p style={bodyStyle}>{artifact.leverage_point.what_it_is}</p>

            <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{
                borderLeft: '3px solid #34d399',
                padding: '16px 20px',
                background: 'rgba(16,185,129,0.05)',
                borderRadius: '0 10px 10px 0',
              }}>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#34d399', letterSpacing: '0.08em', marginBottom: 10 }}>
                  STRONG
                </div>
                <p style={{ ...bodyStyle, fontSize: 13, fontStyle: 'italic' }}>
                  &ldquo;{artifact.leverage_point.strong_example}&rdquo;
                </p>
              </div>

              <div style={{
                borderLeft: '3px solid #ef4444',
                padding: '16px 20px',
                background: 'rgba(239,68,68,0.05)',
                borderRadius: '0 10px 10px 0',
              }}>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#ef4444', letterSpacing: '0.08em', marginBottom: 10 }}>
                  AVOID
                </div>
                <p style={{ ...bodyStyle, fontSize: 13, color: '#64748b', fontStyle: 'italic' }}>
                  &ldquo;{artifact.leverage_point.weak_example}&rdquo;
                </p>
              </div>

              <div style={{
                borderLeft: '3px solid #8b5cf6',
                padding: '16px 20px',
                background: 'rgba(139,92,246,0.05)',
                borderRadius: '0 10px 10px 0',
              }}>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '0.08em', marginBottom: 10 }}>
                  HOW TO GENERATE IT
                </div>
                <p style={{ ...bodyStyle, fontSize: 13 }}>{artifact.leverage_point.how_to_generate}</p>
              </div>
            </div>
          </section>

          {/* Minimum viable sequence */}
          <section>
            <SectionLabel>Outreach Sequence</SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
              {artifact.minimum_sequence.map((step) => (
                <div key={step.step} style={{
                  border: '1px solid rgba(255,255,255,0.06)',
                  borderRadius: 12, overflow: 'hidden',
                  background: 'rgba(255,255,255,0.02)',
                }}>
                  <div style={{
                    padding: '14px 24px',
                    borderBottom: '1px solid rgba(255,255,255,0.05)',
                    display: 'flex', alignItems: 'center', gap: 16,
                  }}>
                    <span style={{
                      fontFamily: 'Inter, sans-serif', fontSize: 32, fontWeight: 800,
                      color: 'rgba(139,92,246,0.2)', lineHeight: 1,
                      minWidth: 36,
                    }}>
                      {String(step.step).padStart(2, '0')}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 15, fontWeight: 600, color: '#f1f5f9' }}>
                        {step.label}
                      </div>
                    </div>
                  </div>

                  <div style={{ padding: '20px 24px' }}>
                    <p style={{ ...bodyStyle, fontSize: 13, marginBottom: step.message_template ? 16 : 0 }}>
                      {step.action}
                    </p>

                    {step.message_template && (
                      <>
                        <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#475569', marginBottom: 10 }}>
                          Message
                        </div>
                        <div style={{
                          padding: '16px 20px',
                          background: 'rgba(0,0,0,0.4)',
                          border: '1px solid rgba(255,255,255,0.05)',
                          borderRadius: 8,
                          fontFamily: "'SF Mono', 'Fira Code', monospace",
                          fontSize: 13, color: '#e2e8f0', lineHeight: 1.8,
                          whiteSpace: 'pre-wrap',
                        }}>
                          {step.message_template}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div style={{
            paddingTop: 32,
            borderTop: '1px solid rgba(255,255,255,0.04)',
            fontFamily: 'Inter, sans-serif', fontSize: 12,
            color: '#2d3748', lineHeight: 1.6, fontStyle: 'italic',
          }}>
            {artifact.graph_grounding}
          </div>
        </div>

        <div style={{
          padding: '40px 32px',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
          position: 'sticky',
          top: 72,
          alignSelf: 'start',
        }}>

          <div style={{
            padding: '20px 22px',
            background: 'linear-gradient(135deg, rgba(139,92,246,0.12) 0%, rgba(139,92,246,0.06) 100%)',
            border: '1px solid rgba(139,92,246,0.25)',
            borderRadius: 12,
          }}>
            <div style={{
              fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700,
              color: '#8b5cf6', letterSpacing: '0.1em', textTransform: 'uppercase',
              marginBottom: 12,
            }}>
              Do This Today
            </div>
            <p style={{ ...bodyStyle, fontSize: 13, margin: 0, fontWeight: 500 }}>
              {artifact.first_action}
            </p>
          </div>

          <div style={{
            padding: '16px 18px',
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid rgba(255,255,255,0.05)',
            borderRadius: 10,
          }}>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#475569', marginBottom: 8 }}>
              Quality vs throughput
            </div>
            <p style={{ ...bodyStyle, fontSize: 12, color: '#94a3b8', margin: '0 0 10px' }}>
              {artifact.quality_throughput.craft_approach}
            </p>
            <p style={{ ...bodyStyle, fontSize: 12, margin: '0 0 6px' }}>
              <span style={{ color: '#64748b' }}>Time budget:</span> {artifact.quality_throughput.time_budget}
            </p>
            <p style={{ ...bodyStyle, fontSize: 12, margin: '0 0 6px' }}>
              <span style={{ color: '#64748b' }}>Scale ceiling:</span> {artifact.quality_throughput.scale_ceiling}
            </p>
            <p style={{ ...bodyStyle, fontSize: 12, margin: '0 0 6px' }}>
              <span style={{ color: '#64748b' }}>Shift when:</span> {artifact.quality_throughput.when_to_shift}
            </p>
            <p style={{ ...bodyStyle, fontSize: 12, margin: 0 }}>
              <span style={{ color: '#64748b' }}>Scale path:</span> {artifact.quality_throughput.scale_path}
            </p>
          </div>

          <div style={{
            padding: '16px 18px',
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid rgba(255,255,255,0.05)',
            borderRadius: 10,
          }}>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#475569', marginBottom: 8 }}>
              Quality bar
            </div>
            <p style={{ ...bodyStyle, fontSize: 13, margin: 0 }}>
              {artifact.leverage_point.quality_bar}
            </p>
          </div>

          <div>
            <SectionLabel>Success Signal</SectionLabel>
            <div style={{
              padding: '14px 16px',
              background: 'rgba(255,255,255,0.02)',
              border: '1px solid rgba(255,255,255,0.05)',
              borderRadius: 10,
              marginBottom: 10,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, fontWeight: 600, color: '#f1f5f9' }}>
                  {artifact.success_signal.metric}
                </span>
                <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#475569' }}>
                  {artifact.success_signal.timeframe}
                </span>
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#64748b', letterSpacing: '0.06em', marginBottom: 6 }}>
                  VALIDATION FLOOR
                </div>
                <p style={{ ...bodyStyle, fontSize: 12, color: '#94a3b8', margin: 0 }}>
                  {artifact.success_signal.validation_floor}
                </p>
              </div>
              {artifact.success_signal.ambitious_target && (
                <div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '0.06em', marginBottom: 6 }}>
                    AMBITIOUS TARGET
                  </div>
                  <p style={{ ...bodyStyle, fontSize: 12, color: '#c4b5fd', margin: 0 }}>
                    {artifact.success_signal.ambitious_target}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Generic Execution Plan View
// ---------------------------------------------------------------------------

function GenericArtifactView({ artifact }: { artifact: GenericExecutionPlan }) {
  return (
    <div style={{ padding: '48px 64px' }}>
      <div style={{ marginBottom: 40 }}>
        <SectionLabel>Execution Plan</SectionLabel>
        <h1 style={{ fontFamily: 'Inter, sans-serif', fontSize: 26, fontWeight: 700, color: '#f1f5f9', margin: '0 0 12px' }}>
          {artifact.objective}
        </h1>
        <p style={bodyStyle}>{artifact.context}</p>
      </div>

      {artifact.fast_track && (
        <div style={{
          padding: '16px 20px',
          background: 'rgba(139,92,246,0.08)',
          border: '1px solid rgba(139,92,246,0.2)',
          borderRadius: 10,
          marginBottom: 32,
        }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 700,
            color: '#8b5cf6',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 8,
          }}>
            Fast Track — 20 minutes
          </div>
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: '#e2e8f0',
            lineHeight: 1.6,
            margin: 0,
          }}>
            {artifact.fast_track}
          </p>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 48, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
          {artifact.phases.map((phase) => (
            <section key={phase.phase}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 28, fontWeight: 800, color: 'rgba(139,92,246,0.25)' }}>
                  {String(phase.phase).padStart(2, '0')}
                </span>
                <div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 15, fontWeight: 600, color: '#f1f5f9' }}>
                    {phase.label}
                  </div>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#475569' }}>
                    {phase.duration}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                {phase.actions.map((action, i) => (
                  <div key={i} style={{
                    padding: '14px 18px',
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    borderRadius: 10,
                  }}>
                    <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 14, fontWeight: 600, color: '#f1f5f9', marginBottom: 6 }}>
                      {action.action}
                    </div>
                    <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#64748b', marginBottom: 4 }}>
                      Why: {action.why}
                    </div>
                    <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#8b5cf6' }}>
                      Output: {action.output}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#334155' }}>
                ✓ Done when: {phase.success_criteria}
              </div>
            </section>
          ))}

          <div style={{
            padding: '16px 18px',
            background: 'rgba(239,68,68,0.05)',
            border: '1px solid rgba(239,68,68,0.15)',
            borderRadius: 10,
          }}>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#ef4444', marginBottom: 6 }}>Primary risk</div>
            <p style={{ ...bodyStyle, fontSize: 13, margin: '0 0 12px' }}>{artifact.primary_risk}</p>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: '#64748b', marginBottom: 6 }}>Mitigation</div>
            <p style={{ ...bodyStyle, fontSize: 13, margin: 0 }}>{artifact.risk_mitigation}</p>
          </div>
        </div>

        <div style={{ position: 'sticky', top: 72 }}>
          <div style={{
            padding: '20px 22px',
            background: 'linear-gradient(135deg, rgba(139,92,246,0.12) 0%, rgba(139,92,246,0.06) 100%)',
            border: '1px solid rgba(139,92,246,0.25)',
            borderRadius: 12,
          }}>
            <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 12 }}>
              Do This Today
            </div>
            <p style={{ ...bodyStyle, fontSize: 13, margin: 0 }}>{artifact.first_action}</p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------

function FirstActionCard({ value }: { value: string }) {
  return (
    <div style={{
      padding: '20px 22px',
      background: 'linear-gradient(135deg, rgba(139,92,246,0.12) 0%, rgba(139,92,246,0.06) 100%)',
      border: '1px solid rgba(139,92,246,0.25)',
      borderRadius: 12,
    }}>
      <div style={{
        fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700,
        color: '#8b5cf6', letterSpacing: '0.1em', textTransform: 'uppercase',
        marginBottom: 12,
      }}>
        Do This Today
      </div>
      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#e2e8f0', lineHeight: 1.7, margin: 0 }}>
        {value}
      </p>
    </div>
  )
}

function Field({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div style={{
      padding: '12px 16px',
      background: 'rgba(255,255,255,0.02)',
      border: accent ? `1px solid ${accent}22` : '1px solid rgba(255,255,255,0.06)',
      borderLeft: accent ? `3px solid ${accent}` : '1px solid rgba(255,255,255,0.06)',
      borderRadius: accent ? '0 8px 8px 0' : 8,
    }}>
      <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: accent ?? '#475569', letterSpacing: '0.06em', marginBottom: 6 }}>
        {label.toUpperCase()}
      </div>
      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#e2e8f0', lineHeight: 1.6, margin: 0 }}>
        {value}
      </p>
    </div>
  )
}

function ListCard({ label, items, accent }: { label: string; items: string[]; accent: string }) {
  return (
    <div style={{
      padding: '14px 16px',
      background: 'rgba(255,255,255,0.02)',
      border: '1px solid rgba(255,255,255,0.06)',
      borderRadius: 10,
    }}>
      <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: 700, color: '#475569', letterSpacing: '0.06em', marginBottom: 8 }}>
        {label.toUpperCase()}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map((item, i) => (
          <div key={i} style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: accent, lineHeight: 1.5 }}>
            · {item}
          </div>
        ))}
      </div>
    </div>
  )
}

const bodyStyle: React.CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  color: '#e2e8f0',
  lineHeight: 1.7,
  margin: 0,
}

function SectionLabel({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{
      fontFamily: 'Inter, sans-serif', fontSize: 11, fontWeight: 600,
      color: '#475569', letterSpacing: '0.08em', textTransform: 'uppercase',
      marginBottom: 14,
      ...style,
    }}>
      {children}
    </div>
  )
}

function LoadingState() {
  return (
    <div style={{
      minHeight: '100vh', background: '#080810',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <p style={{ color: '#475569', fontFamily: 'Inter, sans-serif', fontSize: 14 }}>
        Loading artifact...
      </p>
    </div>
  )
}

function EmptyState() {
  return (
    <div style={{
      minHeight: '100vh', background: '#080810',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <p style={{ color: '#475569', fontFamily: 'Inter, sans-serif', fontSize: 14 }}>
        No artifact found for this idea.
      </p>
    </div>
  )
}
