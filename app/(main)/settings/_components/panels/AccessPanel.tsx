'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import {
  createLayerTokenAction,
  listLayerTokensAction,
  revokeLayerTokenAction,
  type LayerTokenSummary,
} from '@/app/actions/layer-access'
import { colors, radii } from '@/lib/design-tokens'
import { LAYER_PATHS } from '@/lib/layer/plugin'
import { accentButton, fieldHelp, fieldLabel, inputBase, panelSubtitle, panelTitle } from '../settings-styles'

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

function when(value: string | null): string {
  if (!value) return 'Never used'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Never used'
  return date.toLocaleString()
}

function snippetStyle(): CSSProperties {
  return {
    ...inputBase,
    minHeight: 88,
    maxWidth: 640,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    lineHeight: 1.45,
  }
}

export default function AccessPanel() {
  const [tokens, setTokens] = useState<LayerTokenSummary[]>([])
  const [label, setLabel] = useState('')
  const [freshToken, setFreshToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [origin, setOrigin] = useState('')

  const load = useCallback(async () => {
    const result = await listLayerTokensAction()
    if (!result.ok) {
      setError(result.error)
      setLoading(false)
      return
    }
    setTokens(result.tokens)
    setError(null)
    setLoading(false)
  }, [])

  useEffect(() => {
    setOrigin(window.location.origin)
    void load()
  }, [load])

  const key = freshToken ?? 'YOUR_ACCESS_KEY'
  const base = origin || ''
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        aevron: {
          url: `${base}${LAYER_PATHS.mcp}`,
          headers: { Authorization: `Bearer ${key}` },
        },
      },
    },
    null,
    2
  )
  const connector = `curl ${base}${LAYER_PATHS.search}?q=hello \\\n  -H 'Authorization: Bearer ${key}'\n\ncurl -X POST ${base}${LAYER_PATHS.save} \\\n  -H 'Authorization: Bearer ${key}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"text":"A note from anywhere"}'`
  const plugin = `<iframe id="aevron" src="${base}${LAYER_PATHS.plugin}" style="width:100%;height:640px;border:0"></iframe>
<script>
  const frame = document.getElementById('aevron')
  const origin = ${JSON.stringify(base)}
  window.addEventListener('message', (event) => {
    if (event.origin !== origin || event.data?.type !== 'aevron:ready') return
    frame.contentWindow.postMessage({ type: 'aevron:connect', token: ${JSON.stringify(key)} }, origin)
  })
</script>`

  async function createToken() {
    setPending(true)
    setError(null)
    const result = await createLayerTokenAction(label)
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setFreshToken(result.token)
    setLabel(result.label)
    await load()
  }

  async function revoke(id: string) {
    setPending(true)
    setError(null)
    const result = await revokeLayerTokenAction(id)
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    await load()
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      setError('Could not copy.')
    }
  }

  return (
    <div>
      <h1 style={panelTitle}>Access keys</h1>
      <p style={panelSubtitle}>
        One key opens the same read and write for any host: the MCP server, the connector API, and the plugin.
        A host can read captures, connections, the thinker model, and linguistic patterns, and it can save a
        note. Saving starts the normal connection work. The key cannot open Explorer or synthesis, and it
        cannot change the thinker model.
      </p>

      <label style={fieldLabel} htmlFor="layer-token-label">
        Name this key
      </label>
      <input
        id="layer-token-label"
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        placeholder="Claude, Cursor, your app"
        style={{ ...inputBase, maxWidth: 360 }}
        maxLength={80}
      />
      <div style={{ marginTop: 12 }}>
        <button type="button" style={accentButton} disabled={pending} onClick={() => void createToken()}>
          Create key
        </button>
      </div>

      {freshToken ? (
        <div style={{ marginTop: 20 }}>
          <p style={fieldLabel}>Copy this key now</p>
          <p style={{ ...fieldHelp, marginBottom: 8 }}>Aevron stores only a hash and will not show the key again.</p>
          <textarea readOnly value={freshToken} style={{ ...inputBase, minHeight: 72, maxWidth: 520 }} />
          <div style={{ marginTop: 8 }}>
            <button type="button" style={{ ...accentButton, height: 32 }} onClick={() => void copy(freshToken)}>
              Copy key
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p style={{ ...fieldHelp, color: colors.danger, marginTop: 16 }}>{error}</p> : null}

      <Surface title="MCP" body="Any MCP client. Send the key on every request." value={mcpConfig} onCopy={() => void copy(mcpConfig)} />
      <Surface
        title="Connector"
        body={`HTTP read API. Spec: ${base}${LAYER_PATHS.openapi}`}
        value={connector}
        onCopy={() => void copy(connector)}
      />
      <Surface
        title="Plugin"
        body="Frame this page in another app and hand it the same key. The frame does not send captures back to the host page."
        value={plugin}
        onCopy={() => void copy(plugin)}
      />

      <div style={{ marginTop: 28 }}>
        {loading ? <p style={fieldHelp}>Loading keys.</p> : null}
        {!loading && tokens.length === 0 ? <p style={fieldHelp}>No keys yet.</p> : null}
        {tokens.map((token) => (
          <div
            key={token.id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 16,
              padding: '12px 0',
              borderTop: `1px solid ${colors.border}`,
            }}
          >
            <div>
              <p style={{ ...fieldLabel, marginBottom: 2 }}>{token.label}</p>
              <p style={fieldHelp}>
                {token.revoked_at ? `Revoked ${when(token.revoked_at)}` : `Last used ${when(token.last_used_at)}`}
              </p>
            </div>
            {token.revoked_at ? null : (
              <button type="button" style={dangerButton} disabled={pending} onClick={() => void revoke(token.id)}>
                Revoke
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function Surface({
  title,
  body,
  value,
  onCopy,
}: {
  title: string
  body: string
  value: string
  onCopy: () => void
}) {
  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ ...fieldLabel, fontSize: 14 }}>{title}</h2>
      <p style={{ ...fieldHelp, marginBottom: 8 }}>{body}</p>
      <textarea readOnly value={value} style={snippetStyle()} />
      <div style={{ marginTop: 8 }}>
        <button type="button" style={{ ...accentButton, height: 32 }} onClick={onCopy}>
          Copy
        </button>
      </div>
    </section>
  )
}
