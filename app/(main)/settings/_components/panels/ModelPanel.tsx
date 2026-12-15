'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { deletePersonalModelAction, describePersonalModelAction } from '@/app/actions/personal-model'
import { accentAlpha, colors, radii } from '@/lib/design-tokens'
import {
  PERSONAL_MODEL_DELETE_CONFIRMATION,
  PERSONAL_MODEL_SCOPES,
  anyScopeStored,
  scopeIsStored,
  type PersonalModelScope,
  type PersonalModelSummary,
} from '@/lib/privacy/personal-model'
import { accentButton, fieldHelp, panelSubtitle, panelTitle, sectionLabel } from '../settings-styles'

type ScopeChoice = PersonalModelScope | 'all'

const SCOPE_COPY: Record<
  PersonalModelScope,
  { title: string; body: string; confirm: string }
> = {
  thinker_model: {
    title: 'Thinker model',
    body: 'The cognitive map, how your thinking shifts in conversation, and earlier versions of that map. Open Explorer sessions drop the saved copy.',
    confirm: 'This deletes the thinker model. Aevron will learn it again from later captures.',
  },
  linguistic: {
    title: 'Linguistic patterns',
    body: 'How you phrase things, the style fingerprint, and the voice samples they were built from.',
    confirm: 'This deletes linguistic patterns and the voice samples they were built from.',
  },
  learned_signals: {
    title: 'Learned signals',
    body: 'Keep and kill, link ratings, development ratings, and the record of what you opened. Captures and threads stay. A killed thought can be proposed again.',
    confirm:
      'This deletes learned signals. Captures and threads stay. A killed thought can be proposed again.',
  },
}

const dangerButton: CSSProperties = {
  height: 32,
  padding: '0 12px',
  background: 'transparent',
  border: '1px solid rgba(239, 68, 68, 0.45)',
  borderRadius: radii.sm,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  fontWeight: 500,
  color: colors.danger,
  cursor: 'pointer',
}

const quietButton: CSSProperties = {
  ...accentButton,
  height: 32,
  padding: '0 12px',
}

function scopeDetail(summary: PersonalModelSummary, scope: PersonalModelScope): string {
  if (!scopeIsStored(summary, scope)) return 'Nothing stored yet.'
  if (scope === 'thinker_model') {
    const row = summary.thinker_model
    const parts: string[] = []
    if (row.map) parts.push('current map')
    if (row.evolution) parts.push('thought evolution')
    if (row.history_count > 0) {
      parts.push(`${row.history_count} earlier version${row.history_count === 1 ? '' : 's'}`)
    }
    return parts.join(' · ')
  }
  if (scope === 'linguistic') {
    const row = summary.linguistic
    const parts: string[] = []
    if (row.profile) parts.push('linguistic profile')
    if (row.fingerprint) parts.push('style fingerprint')
    if (row.sample_count > 0) {
      parts.push(`${row.sample_count} voice sample${row.sample_count === 1 ? '' : 's'}`)
    }
    return parts.join(' · ')
  }
  const row = summary.learned_signals
  const count =
    row.agency_count +
    row.behavior_count +
    row.output_feedback_count +
    row.development_feedback_count +
    row.connection_feedback_count +
    row.synthesis_verdict_count +
    row.session_outcome_count +
    row.correction_count
  const parts: string[] = []
  if (row.priors || row.calibrated) parts.push('keep and kill memory')
  if (row.implication_verdicts) parts.push('implication verdicts')
  if (count > 0) parts.push(`${count} recorded signal${count === 1 ? '' : 's'}`)
  return parts.join(' · ') || 'Stored'
}

async function downloadScopes(scopes: PersonalModelScope[]) {
  const response = await fetch(`/api/account/personal-model?scopes=${scopes.join(',')}`, {
    method: 'GET',
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error || 'Could not export your model.')
  }
  const blob = await response.blob()
  const header = response.headers.get('Content-Disposition') ?? ''
  const match = header.match(/filename="([^"]+)"/)
  const filename = match?.[1] || 'aevron-personal-model.json'
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

type Props = {
  onLinguisticCleared: () => void
}

export default function ModelPanel({ onLinguisticCleared }: Props) {
  const router = useRouter()
  const [summary, setSummary] = useState<PersonalModelSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState<ScopeChoice | null>(null)
  const [confirming, setConfirming] = useState<ScopeChoice | null>(null)
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const applySummary = useCallback((result: Awaited<ReturnType<typeof describePersonalModelAction>>) => {
    if (!result.ok) {
      setSummary(null)
      setError(result.error)
    } else {
      setError(null)
      setSummary(result.summary)
    }
    setLoading(false)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    applySummary(await describePersonalModelAction())
  }, [applySummary])

  useEffect(() => {
    let cancelled = false
    describePersonalModelAction().then((result) => {
      if (!cancelled) applySummary(result)
    })
    return () => {
      cancelled = true
    }
  }, [applySummary])

  function scopesFor(choice: ScopeChoice): PersonalModelScope[] {
    return choice === 'all' ? [...PERSONAL_MODEL_SCOPES] : [choice]
  }

  async function onExport(choice: ScopeChoice) {
    setPending(choice)
    setError(null)
    setStatus(null)
    try {
      await downloadScopes(scopesFor(choice))
      setStatus('Export downloaded.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export your model.')
    } finally {
      setPending(null)
    }
  }

  async function onDelete(choice: ScopeChoice) {
    if (confirmation !== PERSONAL_MODEL_DELETE_CONFIRMATION) {
      setError('Type DELETE to confirm.')
      return
    }
    const scopes = scopesFor(choice)
    setPending(choice)
    setError(null)
    setStatus(null)
    const result = await deletePersonalModelAction(scopes, confirmation)
    setPending(null)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (scopes.includes('linguistic')) onLinguisticCleared()
    setConfirming(null)
    setConfirmation('')
    setStatus('Deleted. Your captures, threads, and map are still here.')
    router.refresh()
    await load()
  }

  const busy = pending != null || loading

  return (
    <section>
      <h1 style={panelTitle}>Your model</h1>
      <p style={panelSubtitle}>
        Download or delete the private model of how you think. Your captures, threads, and map stay.
      </p>

      {loading ? (
        <p style={{ ...fieldHelp, marginTop: 0 }}>Checking what is stored…</p>
      ) : null}

      {PERSONAL_MODEL_SCOPES.map((scope) => {
        const copy = SCOPE_COPY[scope]
        const stored = summary ? scopeIsStored(summary, scope) : false
        return (
          <div
            key={scope}
            style={{
              padding: '16px 0',
              borderBottom: `1px solid ${accentAlpha(0.08)}`,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
                alignItems: 'flex-start',
              }}
            >
              <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                <p style={sectionLabel}>{copy.title}</p>
                <p style={fieldHelp}>{copy.body}</p>
                {summary ? (
                  <p style={{ ...fieldHelp, color: colors.foregroundSubtle }}>{scopeDetail(summary, scope)}</p>
                ) : null}
              </div>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button
                  type="button"
                  aria-label={`Export ${copy.title}`}
                  style={{ ...quietButton, opacity: busy ? 0.55 : 1 }}
                  disabled={busy}
                  onClick={() => void onExport(scope)}
                >
                  {pending === scope && confirming !== scope ? 'Exporting…' : 'Export'}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${copy.title}`}
                  style={{
                    ...dangerButton,
                    opacity: busy || !stored ? 0.45 : 1,
                    cursor: busy || !stored ? 'default' : 'pointer',
                  }}
                  disabled={busy || !stored}
                  onClick={() => {
                    setConfirming(scope)
                    setConfirmation('')
                    setError(null)
                    setStatus(null)
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
            {confirming === scope ? (
              <ConfirmDelete
                message={copy.confirm}
                confirmation={confirmation}
                pending={pending === scope}
                onConfirmation={setConfirmation}
                onCancel={() => {
                  setConfirming(null)
                  setConfirmation('')
                }}
                onConfirm={() => void onDelete(scope)}
              />
            ) : null}
          </div>
        )
      })}

      <div style={{ paddingTop: 20 }}>
        <p style={sectionLabel}>All of it</p>
        <p style={fieldHelp}>
          Export or delete the thinker model, linguistic patterns, and learned signals together.
        </p>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            style={{ ...quietButton, opacity: busy ? 0.55 : 1 }}
            disabled={busy}
            onClick={() => void onExport('all')}
          >
            {pending === 'all' && confirming !== 'all' ? 'Exporting…' : 'Export all'}
          </button>
          <button
            type="button"
            style={{
              ...dangerButton,
              opacity: busy || !summary || !anyScopeStored(summary) ? 0.45 : 1,
              cursor: busy || !summary || !anyScopeStored(summary) ? 'default' : 'pointer',
            }}
            disabled={busy || !summary || !anyScopeStored(summary)}
            onClick={() => {
              setConfirming('all')
              setConfirmation('')
              setError(null)
              setStatus(null)
            }}
          >
            Delete all
          </button>
        </div>
        {confirming === 'all' ? (
          <ConfirmDelete
            message="This deletes the thinker model, linguistic patterns, and learned signals. Captures, threads, and the map stay. A killed thought can be proposed again."
            confirmation={confirmation}
            pending={pending === 'all'}
            onConfirmation={setConfirmation}
            onCancel={() => {
              setConfirming(null)
              setConfirmation('')
            }}
            onConfirm={() => void onDelete('all')}
          />
        ) : null}
      </div>

      {status ? (
        <p role="status" style={{ ...fieldHelp, color: colors.accentLight, marginTop: 16 }}>
          {status}
        </p>
      ) : null}
      {error ? (
        <p role="alert" style={{ ...fieldHelp, color: colors.danger, marginTop: 16 }}>
          {error}
        </p>
      ) : null}
      {!loading && !summary ? (
        <button type="button" style={{ ...quietButton, marginTop: 12 }} onClick={() => void load()}>
          Try again
        </button>
      ) : null}
    </section>
  )
}

function ConfirmDelete({
  message,
  confirmation,
  pending,
  onConfirmation,
  onCancel,
  onConfirm,
}: {
  message: string
  confirmation: string
  pending: boolean
  onConfirmation: (value: string) => void
  onCancel: () => void
  onConfirm: () => void
}) {
  const ready = confirmation === PERSONAL_MODEL_DELETE_CONFIRMATION
  return (
    <form
      style={{ marginTop: 14 }}
      onSubmit={(event) => {
        event.preventDefault()
        onConfirm()
      }}
    >
      <p style={{ ...fieldHelp, marginTop: 0 }}>{message}</p>
      <label style={{ ...fieldHelp, display: 'block', marginTop: 10 }} htmlFor="personal-model-confirm">
        Type DELETE to confirm
      </label>
      <input
        id="personal-model-confirm"
        value={confirmation}
        autoComplete="off"
        onChange={(event) => onConfirmation(event.target.value)}
        style={{
          marginTop: 6,
          width: '100%',
          maxWidth: 220,
          height: 36,
          padding: '0 10px',
          boxSizing: 'border-box',
          background: 'rgba(255,255,255,0.04)',
          border: `1px solid ${colors.border}`,
          borderRadius: radii.sm,
          color: colors.foreground,
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
        }}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button
          type="submit"
          disabled={!ready || pending}
          style={{
            ...dangerButton,
            opacity: !ready || pending ? 0.45 : 1,
            cursor: !ready || pending ? 'default' : 'pointer',
          }}
        >
          {pending ? 'Deleting…' : 'Delete permanently'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          style={{ ...quietButton, background: 'transparent' }}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
