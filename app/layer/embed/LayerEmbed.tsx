'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import { LAYER_PATHS, pluginNotice, readPluginCommand } from '@/lib/layer/plugin'
import { isLayerTokenShape } from '@/lib/layer/token'
import type { LayerCapture, LayerConnection, LayerRead } from '@/lib/layer/types'

function tellParent(notice: ReturnType<typeof pluginNotice>) {
  if (window.parent === window) return
  window.parent.postMessage(pluginNotice(notice), '*')
}

async function readWithKey(path: string, token: string): Promise<LayerRead> {
  const response = await fetch(path, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const body = (await response.json().catch(() => null)) as { error?: string } | LayerRead | null
  if (!response.ok) {
    throw new Error(body && 'error' in body && body.error ? body.error : 'Could not read Aevron.')
  }
  return body as LayerRead
}

export default function LayerEmbed() {
  const [token, setToken] = useState<string | null>(null)
  const [draftKey, setDraftKey] = useState('')
  const [query, setQuery] = useState('')
  const [read, setRead] = useState<LayerRead | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [savedId, setSavedId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const framed = useRef(false)
  const rootRef = useRef<HTMLDivElement>(null)

  const search = useCallback(async (nextToken: string, nextQuery: string) => {
    setPending(true)
    setError(null)
    try {
      const body = await readWithKey(`${LAYER_PATHS.search}?q=${encodeURIComponent(nextQuery)}`, nextToken)
      setRead(body)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not read Aevron.'
      setError(message)
      tellParent(pluginNotice({ type: 'aevron:error', message }))
    } finally {
      setPending(false)
    }
  }, [])

  const save = useCallback(async (nextToken: string, text: string) => {
    setPending(true)
    setError(null)
    try {
      const response = await fetch(LAYER_PATHS.save, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${nextToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
      })
      const body = (await response.json().catch(() => null)) as { error?: string; id?: string } | null
      if (!response.ok || !body?.id) {
        throw new Error(body?.error || 'Could not save the capture.')
      }
      setSavedId(body.id)
      setNote('')
      tellParent(pluginNotice({ type: 'aevron:saved', id: body.id }))
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save the capture.'
      setError(message)
      tellParent(pluginNotice({ type: 'aevron:error', message }))
    } finally {
      setPending(false)
    }
  }, [])

  useEffect(() => {
    framed.current = window.parent !== window
    tellParent(pluginNotice({ type: 'aevron:ready' }))
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return
      const command = readPluginCommand(event.data)
      if (!command) return
      if (command.type === 'connect') {
        setToken(command.token)
        setError(null)
        tellParent(pluginNotice({ type: 'aevron:connected' }))
        return
      }
      if (command.type === 'save') {
        setToken((current) => {
          if (current) void save(current, command.text)
          else {
            setError('Connect an access key before saving.')
            tellParent(pluginNotice({ type: 'aevron:error', message: 'Connect an access key before saving.' }))
          }
          return current
        })
        return
      }
      setQuery(command.query)
      setToken((current) => {
        if (current) void search(current, command.query)
        else {
          setError('Connect an access key before searching.')
          tellParent(pluginNotice({ type: 'aevron:error', message: 'Connect an access key before searching.' }))
        }
        return current
      })
    }
    window.addEventListener('message', onMessage)
    const node = rootRef.current
    const observer = node
      ? new ResizeObserver(() => {
          tellParent(pluginNotice({ type: 'aevron:resize', height: Math.ceil(node.scrollHeight) }))
        })
      : null
    if (node && observer) observer.observe(node)
    return () => {
      window.removeEventListener('message', onMessage)
      observer?.disconnect()
    }
  }, [search, save])

  function connectDraft() {
    const next = draftKey.trim()
    if (!isLayerTokenShape(next)) {
      setError('That is not an Aevron access key.')
      return
    }
    setToken(next)
    setError(null)
  }

  return (
    <div
      ref={rootRef}
      style={{
        minHeight: '100vh',
        background: colors.background,
        color: colors.foreground,
        padding: 20,
        fontFamily: 'Inter, sans-serif',
      }}
    >
      <p style={{ margin: '0 0 4px', fontSize: 13, letterSpacing: '0.04em', color: colors.slateMuted }}>
        Aevron
      </p>
      <h1 style={{ margin: '0 0 16px', fontSize: 20, fontWeight: 600 }}>Your context</h1>

      {token ? null : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            connectDraft()
          }}
          style={{ display: framed.current ? 'none' : 'block', marginBottom: 16 }}
        >
          <label htmlFor="aevron-key" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
            Access key
          </label>
          <input
            id="aevron-key"
            value={draftKey}
            onChange={(event) => setDraftKey(event.target.value)}
            autoComplete="off"
            style={fieldStyle}
          />
          <button type="submit" style={buttonStyle}>
            Connect
          </button>
          <p style={helpStyle}>Inside another app, the host sends this key to the frame. It is not put in the address.</p>
        </form>
      )}

      {token && framed.current ? (
        <p style={{ ...helpStyle, marginBottom: 12 }}>Connected</p>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!token) {
            setError('Connect an access key before searching.')
            return
          }
          void search(token, query)
        }}
        style={{ display: 'flex', gap: 8, marginBottom: 16 }}
      >
        <input
          aria-label="Search your captures"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search captures"
          style={{ ...fieldStyle, flex: 1 }}
        />
        <button type="submit" style={buttonStyle} disabled={pending}>
          Search
        </button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!token) {
            setError('Connect an access key before saving.')
            return
          }
          void save(token, note)
        }}
        style={{ display: 'grid', gap: 8, marginBottom: 16, maxWidth: 640 }}
      >
        <label htmlFor="aevron-note" style={{ fontSize: 13 }}>
          Save a note
        </label>
        <textarea
          id="aevron-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          style={{ ...fieldStyle, height: 88, padding: 10 }}
        />
        <button type="submit" style={{ ...buttonStyle, justifySelf: 'start' }} disabled={pending}>
          Save
        </button>
      </form>

      {savedId ? <p style={helpStyle}>Saved. Aevron will connect it.</p> : null}
      {error ? <p style={{ color: colors.danger, fontSize: 13 }}>{error}</p> : null}
      {read ? <ReadView read={read} /> : null}
    </div>
  )
}

function ReadView({ read }: { read: LayerRead }) {
  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section>
        <h2 style={sectionStyle}>Captures</h2>
        {read.captures.length === 0 ? <p style={helpStyle}>No captures for that search.</p> : null}
        {read.captures.map((capture) => (
          <Capture key={capture.id} capture={capture} connections={read.connections} />
        ))}
      </section>
      <section>
        <h2 style={sectionStyle}>How you think</h2>
        <p style={helpStyle}>{read.model_note}</p>
        <pre style={preStyle}>{JSON.stringify({ thinker_model: read.thinker_model, linguistic_pattern: read.linguistic_pattern }, null, 2)}</pre>
      </section>
    </div>
  )
}

function Capture({ capture, connections }: { capture: LayerCapture; connections: LayerConnection[] }) {
  const links = connections.filter((connection) => connection.from_id === capture.id || connection.to_id === capture.id)
  return (
    <article style={{ padding: '12px 0', borderTop: `1px solid ${colors.border}` }}>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{capture.text}</p>
      {links.map((connection) => (
        <p key={connection.id} style={{ ...helpStyle, marginTop: 6 }}>
          {connection.relationship}
          {connection.insight ? ` — ${connection.insight}` : ''}
        </p>
      ))}
    </article>
  )
}

const fieldStyle = {
  width: '100%',
  maxWidth: 480,
  height: 36,
  padding: '0 10px',
  borderRadius: 6,
  border: `1px solid ${colors.borderStrong}`,
  background: colors.backgroundElevated,
  color: colors.foreground,
  fontSize: 14,
} as const

const buttonStyle = {
  height: 36,
  padding: '0 14px',
  borderRadius: 6,
  border: `1px solid ${colors.borderStrong}`,
  background: colors.backgroundElevated,
  color: colors.foreground,
  fontSize: 13,
  cursor: 'pointer',
} as const

const helpStyle = {
  margin: '8px 0 0',
  fontSize: 12,
  lineHeight: 1.45,
  color: colors.slateMuted,
} as const

const sectionStyle = {
  margin: '0 0 8px',
  fontSize: 14,
  fontWeight: 600,
} as const

const preStyle = {
  margin: '8px 0 0',
  padding: 12,
  borderRadius: 8,
  background: colors.backgroundElevated,
  color: colors.body,
  fontSize: 12,
  lineHeight: 1.45,
  overflow: 'auto',
  whiteSpace: 'pre-wrap' as const,
}
