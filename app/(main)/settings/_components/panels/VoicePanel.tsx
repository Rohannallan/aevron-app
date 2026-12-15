'use client'

import WritingSamplesUpload from '@/app/components/WritingSamplesUpload'
import { accentAlpha, colors } from '@/lib/design-tokens'
import {
  blurDefaultBorder,
  fieldHelp,
  fieldLabel,
  focusAccentBorder,
  panelSubtitle,
  panelTitle,
  textareaBase,
} from '../settings-styles'

type Props = {
  writingSamples: string
  uploadedTexts: string[]
  uploadResetKey: number
  onWritingSamplesChange: (value: string) => void
  onUploadedTextsChange: (texts: string[]) => void
  onClearSamples: () => void
}

export default function VoicePanel({
  writingSamples,
  uploadedTexts,
  uploadResetKey,
  onWritingSamplesChange,
  onUploadedTextsChange,
  onClearSamples,
}: Props) {
  return (
    <section>
      <h1 style={panelTitle}>Voice</h1>
      <p style={panelSubtitle}>
        Samples of how you think — so Aevron develops ideas in your voice, not a generic one.
      </p>

      <label style={fieldLabel}>Thinking samples</label>
      <textarea
        className="writing-textarea"
        value={writingSamples}
        onChange={(e) => onWritingSamplesChange(e.target.value)}
        placeholder="Paste samples — notes, memos, essays, emails, threads…"
        rows={10}
        style={textareaBase}
        onFocus={(e) => focusAccentBorder(e.currentTarget)}
        onBlur={(e) => blurDefaultBorder(e.currentTarget)}
      />
      <p style={fieldHelp}>Paste text directly, or upload files below. Changes apply when you save.</p>

      <div style={{ borderTop: `1px solid ${accentAlpha(0.08)}`, margin: '24px 0 16px' }} />

      <p style={{ ...fieldLabel, marginBottom: 10 }}>Upload files</p>
      <WritingSamplesUpload onExtracted={onUploadedTextsChange} resetKey={uploadResetKey} />

      {uploadedTexts.length > 0 && (
        <p style={{ ...fieldHelp, color: colors.accentLight, marginTop: 10 }}>
          {uploadedTexts.length} file{uploadedTexts.length === 1 ? '' : 's'} ready — save to send
          them to Aevron.
        </p>
      )}

      <div
        style={{
          marginTop: 32,
          paddingTop: 20,
          borderTop: `1px solid ${accentAlpha(0.08)}`,
        }}
      >
        <p style={{ ...fieldLabel, color: colors.danger, marginBottom: 4 }}>Clear all samples</p>
        <p style={{ ...fieldHelp, marginBottom: 12 }}>
          Deletes thinking samples and resets your style fingerprint.
        </p>
        <button
          type="button"
          onClick={onClearSamples}
          style={{
            height: 32,
            padding: '0 12px',
            background: 'transparent',
            border: `1px solid rgba(239,68,68,0.3)`,
            borderRadius: 8,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            fontWeight: 500,
            color: colors.danger,
            cursor: 'pointer',
          }}
        >
          Clear samples
        </button>
      </div>
    </section>
  )
}
