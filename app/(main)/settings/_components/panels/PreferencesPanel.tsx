'use client'

import { accentAlpha, colors } from '@/lib/design-tokens'
import {
  blurDefaultBorder,
  fieldHelp,
  fieldLabel,
  focusAccentBorder,
  inputBase,
  panelSubtitle,
  panelTitle,
  PILL_ACTIVE,
  PILL_INACTIVE,
} from '../settings-styles'

function PrefBlock({
  label,
  help,
  options,
  values,
  onChange,
}: {
  label: string
  help?: string
  options: { label: string; value: string }[]
  values: string[]
  onChange: (v: string[]) => void
}) {
  function toggle(value: string) {
    onChange(values.includes(value) ? values.filter((v) => v !== value) : [...values, value])
  }

  return (
    <div
      style={{
        padding: '18px 0',
        borderBottom: `1px solid ${accentAlpha(0.08)}`,
      }}
    >
      <p style={{ ...fieldLabel, marginBottom: help ? 2 : 10 }}>{label}</p>
      {help ? <p style={{ ...fieldHelp, marginBottom: 12 }}>{help}</p> : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {options.map((opt) => {
          const selected = values.includes(opt.value)
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => toggle(opt.value)}
              style={selected ? PILL_ACTIVE : PILL_INACTIVE}
              onMouseEnter={(e) => {
                if (!selected) {
                  e.currentTarget.style.borderColor = accentAlpha(0.25)
                  e.currentTarget.style.color = colors.slate
                }
              }}
              onMouseLeave={(e) => {
                if (!selected) {
                  e.currentTarget.style.borderColor = colors.border
                  e.currentTarget.style.color = colors.slateMuted
                }
              }}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

type Props = {
  persona: string[]
  primaryDomain: string
  outputType: string[]
  thinkingPhase: string[]
  depthPreference: string[]
  evidencePreference: string[]
  onPersonaChange: (v: string[]) => void
  onPrimaryDomainChange: (v: string) => void
  onOutputTypeChange: (v: string[]) => void
  onThinkingPhaseChange: (v: string[]) => void
  onDepthPreferenceChange: (v: string[]) => void
  onEvidencePreferenceChange: (v: string[]) => void
}

export default function PreferencesPanel({
  persona,
  primaryDomain,
  outputType,
  thinkingPhase,
  depthPreference,
  evidencePreference,
  onPersonaChange,
  onPrimaryDomainChange,
  onOutputTypeChange,
  onThinkingPhaseChange,
  onDepthPreferenceChange,
  onEvidencePreferenceChange,
}: Props) {
  return (
    <section>
      <h1 style={panelTitle}>Preferences</h1>
      <p style={panelSubtitle}>Shapes what Aevron produces. Select everything that applies.</p>

      <PrefBlock
        label="Role"
        help="What do you do?"
        options={[
          { label: 'Founder', value: 'founder' },
          { label: 'Researcher', value: 'researcher' },
          { label: 'Marketer', value: 'marketer' },
          { label: 'Student', value: 'student' },
          { label: 'Designer', value: 'designer' },
          { label: 'Strategist', value: 'strategist' },
          { label: 'Engineer', value: 'engineer' },
          { label: 'Educator', value: 'educator' },
          { label: 'Other', value: 'other' },
        ]}
        values={persona}
        onChange={onPersonaChange}
      />

      <div
        style={{
          padding: '18px 0',
          borderBottom: `1px solid ${accentAlpha(0.08)}`,
        }}
      >
        <p style={{ ...fieldLabel, marginBottom: 2 }}>Field</p>
        <p style={{ ...fieldHelp, marginBottom: 12 }}>Your primary domain or industry</p>
        <input
          type="text"
          value={primaryDomain}
          onChange={(e) => onPrimaryDomainChange(e.target.value)}
          placeholder="e.g. SaaS, neuroscience, architecture…"
          style={inputBase}
          onFocus={(e) => focusAccentBorder(e.currentTarget)}
          onBlur={(e) => blurDefaultBorder(e.currentTarget)}
        />
      </div>

      <PrefBlock
        label="Working toward"
        options={[
          { label: 'Decisions', value: 'decisions' },
          { label: 'Written pieces', value: 'written_pieces' },
          { label: 'Strategies', value: 'strategies' },
          { label: 'Research', value: 'research' },
          { label: 'Designs', value: 'designs' },
          { label: 'Plans', value: 'plans' },
          { label: 'Knowledge', value: 'knowledge' },
          { label: 'Other', value: 'other' },
        ]}
        values={outputType}
        onChange={onOutputTypeChange}
      />

      <PrefBlock
        label="Current phase"
        options={[
          { label: 'Exploring', value: 'exploring' },
          { label: 'Stress testing', value: 'stress_testing' },
          { label: 'Executing', value: 'executing' },
          { label: 'Reflecting', value: 'reflecting' },
        ]}
        values={thinkingPhase}
        onChange={onThinkingPhaseChange}
      />

      <PrefBlock
        label="Depth"
        options={[
          { label: 'Fast and focused', value: 'surface' },
          { label: 'Balanced', value: 'medium' },
          { label: 'Go deep', value: 'deep' },
        ]}
        values={depthPreference}
        onChange={onDepthPreferenceChange}
      />

      <PrefBlock
        label="Evidence style"
        options={[
          { label: 'Data and evidence', value: 'data' },
          { label: 'Stories and examples', value: 'stories' },
          { label: 'Frameworks and structure', value: 'frameworks' },
          { label: 'Concrete examples', value: 'examples' },
          { label: 'Mix of everything', value: 'mixed' },
        ]}
        values={evidencePreference}
        onChange={onEvidencePreferenceChange}
      />
    </section>
  )
}
