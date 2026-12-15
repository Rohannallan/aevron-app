'use client'

import {
  PREFERRED_LANGUAGE_OPTIONS,
  type PreferredLanguage,
} from '@/lib/language/reply-language'
import { colors } from '@/lib/design-tokens'
import {
  fieldHelp,
  fieldLabel,
  panelSubtitle,
  panelTitle,
  selectBase,
  settingRowLast,
} from '../settings-styles'

type Props = {
  preferredLanguage: PreferredLanguage
  onChange: (value: PreferredLanguage) => void
}

export default function LanguagePanel({ preferredLanguage, onChange }: Props) {
  return (
    <section>
      <h1 style={panelTitle}>Language</h1>
      <p style={panelSubtitle}>
        Aevron writes analysis and replies in this language.
      </p>

      <div className="settings-lang-row" style={{ ...settingRowLast, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 200px', minWidth: 0, paddingRight: 16 }}>
          <p style={{ ...fieldLabel, marginBottom: 2 }}>Preferred language</p>
          <p style={fieldHelp}>
            Auto matches your captures. Pick a fixed language to keep all output there.
          </p>
        </div>
        <select
          value={preferredLanguage}
          onChange={(e) => onChange(e.target.value as PreferredLanguage)}
          style={{ ...selectBase, width: 'min(220px, 100%)', flex: '1 1 180px', marginTop: 8 }}
        >
          {PREFERRED_LANGUAGE_OPTIONS.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              style={{ background: colors.backgroundElevated }}
            >
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </section>
  )
}
