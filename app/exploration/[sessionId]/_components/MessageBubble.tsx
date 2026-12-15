'use client'

import { memo, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { Components } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { normalizeMathDelimiters } from '@/lib/exploration/math-markdown'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { colors, mind, radii } from '@/lib/design-tokens'
import { explorerCopy } from '@/lib/exploration/explorer-vocabulary'
import {
  copyButtonLabel,
  extractCopyableArtifact,
  looksLikeCopyableArtifact,
  markdownTableToTsv,
} from '@/lib/exploration/copy-artifact'
import { formatMessageTimestamp } from '@/lib/exploration/session-outline'
import type { MessageFeedback } from '@/lib/exploration/session-chat-types'
import type { ReformatPlatform } from '@/lib/exploration/content-platforms'
import { parseQuotedMessageContent } from '@/lib/exploration/quoted-reply'
import MessageActions from './MessageActions'
import TurnDetails from './TurnDetails'
import { isExplorerTurnDetailsEnabled } from '@/lib/exploration/explorer-flags'
import { useMindWorkspace } from '@/lib/mind-workspace-context'

import type { RetrievedIdeaRef } from '@/lib/exploration/retrieved-ideas'
import { normalizeProseNumberedSteps } from '@/lib/exploration/normalize-prose-lists'
import type { AttachmentReceipt } from '@/lib/exploration/session-attachments'
import MessageAttachmentChips from '@/app/exploration/_components/MessageAttachmentChips'

/** Spacious reasoning prose — deep thinking should breathe */
const REASONING_FONT_SIZE = 15
const REASONING_LINE_HEIGHT = 2.05
const REASONING_PARAGRAPH_GAP = 24

const reasoningParagraphStyle = {
  fontFamily: 'Inter, sans-serif',
  fontSize: REASONING_FONT_SIZE,
  lineHeight: REASONING_LINE_HEIGHT,
  color: colors.hero,
  margin: `0 0 ${REASONING_PARAGRAPH_GAP}px 0`,
  userSelect: 'text' as const,
  WebkitUserSelect: 'text' as const,
} as const

const chromeStyle = {
  userSelect: 'none' as const,
  WebkitUserSelect: 'none' as const,
} as const

/** Only mounts while streaming so idle bubbles never subscribe to glow context. */
function StreamingGlowWash({ active }: { active: boolean }) {
  const { thoughtLight } = useMindWorkspace()
  if (!active) return null
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: radii.sheet,
        background: `radial-gradient(ellipse at 50% 0%, ${mind.glow(0.04 + thoughtLight * 0.04)} 0%, transparent 55%)`,
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  )
}

const streamingTextStyle = {
  fontFamily: 'Inter, sans-serif',
  fontSize: REASONING_FONT_SIZE,
  lineHeight: REASONING_LINE_HEIGHT,
  color: colors.hero,
  whiteSpace: 'pre-wrap' as const,
  wordBreak: 'break-word' as const,
  margin: 0,
}

function StreamingReasoningContent({ content }: { content: string }) {
  const hasParagraphBreaks = /\n\s*\n/.test(content)

  if (!hasParagraphBreaks) {
    return (
      <div style={streamingTextStyle}>
        {content}
        <StreamingCursor />
      </div>
    )
  }

  const paragraphs = content.split(/\n{2,}/)

  return (
    <div>
      {paragraphs.map((paragraph, index) => (
        <p
          key={index}
          style={{
            ...reasoningParagraphStyle,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            marginBottom: index < paragraphs.length - 1 ? REASONING_PARAGRAPH_GAP : 0,
          }}
        >
          {paragraph}
        </p>
      ))}
      <StreamingCursor />
    </div>
  )
}

interface MessageBubbleProps {
  role: 'user' | 'assistant'
  content: string
  isStreaming?: boolean
  retrievedIdeas?: RetrievedIdeaRef[]
  messageIndex?: number
  onMessageIdeasHover?: (ideas: RetrievedIdeaRef[] | null, activeIdeaId?: string | null) => void
  onRegisterIdeaAnchor?: (ideaId: string, anchorId: string) => void
  showInlineIdeaTooltip?: boolean
  responseLabel?: string
  emergingThemes?: string[]
  copyReady?: boolean
  createdAt?: string
  pinned?: boolean
  feedback?: MessageFeedback
  isNewSinceVisit?: boolean
  isLastUser?: boolean
  isLastAssistant?: boolean
  onPin?: () => void
  onFeedback?: (value: MessageFeedback) => void
  onEdit?: () => void
  onRegenerate?: () => void
  onContinue?: () => void
  onSaveToGraph?: () => void
  onReformat?: (platform: ReformatPlatform) => void
  /** Completed-session transcript: use full reading width (not chat bubble %). */
  readingLayout?: boolean
  /** Set together for completed assistant turns — enables Response details. */
  sessionId?: string
  messageId?: string
  attachments?: AttachmentReceipt[]
}

function HoverableParagraph({
  children,
  index,
  retrievedIdeas,
  messageIndex,
  onRegisterIdeaAnchor,
}: {
  children: React.ReactNode
  index: number
  retrievedIdeas?: RetrievedIdeaRef[]
  messageIndex: number
  onRegisterIdeaAnchor?: (ideaId: string, anchorId: string) => void
}) {
  const idea = retrievedIdeas?.[index % (retrievedIdeas?.length || 1)]
  const hasIdea = Boolean(idea)
  const anchorId = idea ? `retrieval-${messageIndex}-${idea.id}` : undefined

  useEffect(() => {
    if (!idea || !anchorId || !onRegisterIdeaAnchor) return
    onRegisterIdeaAnchor(idea.id, anchorId)
  }, [idea, anchorId, onRegisterIdeaAnchor])

  return (
    <p
      id={anchorId}
      className={hasIdea ? 'explorer-idea-paragraph' : undefined}
      style={{
        ...reasoningParagraphStyle,
        scrollMarginTop: 80,
        scrollMarginBottom: 120,
        paddingLeft: 10,
        borderLeft: '2px solid transparent',
        boxSizing: 'border-box',
      }}
    >
      {children}
    </p>
  )
}

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  const codeString = typeof children === 'string' ? children : ''

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeString)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // silently fail
    }
  }

  return (
    <div
      style={{
        position: 'relative',
        margin: '12px 0',
        borderRadius: 8,
        border: '0.5px solid rgba(255,255,255,0.1)',
        background: 'rgba(255,255,255,0.04)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          padding: '6px 10px',
          borderBottom: '0.5px solid rgba(255,255,255,0.08)',
          ...chromeStyle,
        }}
      >
        <button
          onClick={handleCopy}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '2px 8px',
            borderRadius: 4,
            border: '0.5px solid rgba(255,255,255,0.12)',
            background: 'transparent',
            color: copied ? 'rgba(134,239,172,0.9)' : 'rgba(255,255,255,0.4)',
            fontSize: 10,
            fontFamily: 'Inter, sans-serif',
            cursor: 'pointer',
            transition: 'color 0.15s ease',
          }}
        >
          {copied ? (
            <>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Copy
            </>
          )}
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          padding: '12px 16px',
          overflowX: 'auto',
          fontSize: 12,
          lineHeight: 1.7,
          fontFamily: 'monospace',
          color: 'rgba(255,255,255,0.85)',
        }}
      >
        <code>{children}</code>
      </pre>
    </div>
  )
}

function CopyableTable({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  const tableRef = useRef<HTMLDivElement>(null)

  const handleCopy = async () => {
    try {
      const raw = tableRef.current?.innerText ?? ''
      const tsv = markdownTableToTsv(raw)
      await navigator.clipboard.writeText(tsv ?? raw)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // silently fail
    }
  }

  return (
    <div style={{ margin: '14px 0 20px 0' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          marginBottom: 4,
          ...chromeStyle,
        }}
      >
        <button
          onClick={handleCopy}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '3px 9px',
            borderRadius: 5,
            border: '0.5px solid rgba(255,255,255,0.12)',
            background: 'rgba(255,255,255,0.05)',
            color: copied ? 'rgba(134,239,172,0.9)' : 'rgba(255,255,255,0.4)',
            fontSize: 10,
            fontFamily: 'Inter, sans-serif',
            cursor: 'pointer',
            transition: 'color 0.15s ease',
          }}
        >
          {copied ? (
            <>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Copy
            </>
          )}
        </button>
      </div>
      <div
        ref={tableRef}
        style={{
          overflowX: 'auto',
          borderRadius: 8,
          border: '0.5px solid rgba(255,255,255,0.1)',
          overflow: 'hidden',
        }}
      >
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: 14,
          }}
        >
          {children}
        </table>
      </div>
    </div>
  )
}

const markdownComponents: Components = {
  p: ({ children }) => (
    <p style={reasoningParagraphStyle}>
      {children}
    </p>
  ),
  h2: ({ children }) => (
    <h2
      style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 18,
        fontWeight: 700,
        color: colors.hero,
        margin: '28px 0 14px 0',
        paddingBottom: 6,
        borderBottom: '0.5px solid rgba(255,255,255,0.1)',
        letterSpacing: 'normal',
      }}
    >
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3
      style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 16,
        fontWeight: 600,
        color: 'rgba(255,255,255,0.9)',
        margin: '22px 0 12px 0',
        letterSpacing: '-0.01em',
      }}
    >
      {children}
    </h3>
  ),
  strong: ({ children }) => (
    <strong style={{ fontWeight: 600, color: colors.hero }}>{children}</strong>
  ),
  em: ({ children }) => (
    <em style={{ color: 'rgba(255,255,255,0.6)', fontStyle: 'italic' }}>{children}</em>
  ),
  blockquote: ({ children }) => (
    <blockquote
      style={{
        display: 'block',
        borderLeft: '2px solid rgba(139,92,246,0.6)',
        paddingLeft: 16,
        margin: '20px 0',
        color: 'rgba(255,255,255,0.65)',
        fontStyle: 'italic',
        fontSize: 15,
        lineHeight: 1.8,
      }}
    >
      {children}
    </blockquote>
  ),
  ul: ({ children }) => (
    <ul style={{ margin: '12px 0 22px 0', paddingLeft: 22, listStyleType: 'disc' }}>{children}</ul>
  ),
  ol: ({ children }) => (
    <ol
      style={{
        margin: '12px 0 22px 0',
        paddingLeft: 28,
        listStyleType: 'decimal',
        listStylePosition: 'outside',
      }}
    >
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li
      style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: REASONING_FONT_SIZE,
        lineHeight: REASONING_LINE_HEIGHT,
        color: colors.foreground,
        marginBottom: 14,
        paddingLeft: 6,
      }}
    >
      {children}
    </li>
  ),
  code: ({ children, className }) => {
    const isBlock = className?.startsWith('language-')
    if (isBlock) {
      return <CodeBlock>{children}</CodeBlock>
    }
    return (
      <code
        style={{
          fontFamily: 'monospace',
          fontSize: 12,
          background: 'rgba(255,255,255,0.07)',
          padding: '2px 6px',
          borderRadius: 4,
          color: 'rgba(255,255,255,0.85)',
        }}
      >
        {children}
      </code>
    )
  },
  pre: ({ children }) => <>{children}</>,
  hr: () => (
    <hr
      style={{
        border: 'none',
        borderTop: '0.5px solid rgba(255,255,255,0.1)',
        margin: '24px 0',
      }}
    />
  ),
  table: ({ children }) => <CopyableTable>{children}</CopyableTable>,
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => (
    <th
      style={{
        padding: '10px 16px',
        textAlign: 'left',
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: 'rgba(255,255,255,0.7)',
        borderBottom: '1px solid rgba(255,255,255,0.2)',
        background: 'rgba(255,255,255,0.06)',
      }}
    >
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td
      style={{
        padding: '11px 16px',
        fontSize: 14,
        lineHeight: 1.65,
        color: colors.foreground,
        borderBottom: '0.5px solid rgba(255,255,255,0.08)',
        verticalAlign: 'top',
      }}
    >
      {children}
    </td>
  ),
}

function StreamingCursor() {
  return (
    <motion.span
      aria-hidden
      animate={{ opacity: [0.35, 1, 0.35] }}
      transition={{ duration: 0.85, repeat: Infinity, ease: 'easeInOut' }}
      style={{
        display: 'inline-block',
        width: 2,
        height: '0.95em',
        marginLeft: 3,
        verticalAlign: 'text-bottom',
        background: mind.glow(0.75),
        borderRadius: 1,
      }}
    />
  )
}

export default memo(function MessageBubble({
  role,
  content,
  isStreaming = false,
  retrievedIdeas,
  messageIndex = 0,
  onMessageIdeasHover,
  onRegisterIdeaAnchor,
  showInlineIdeaTooltip = true,
  responseLabel = explorerCopy.reasoningPath,
  emergingThemes = [],
  copyReady = false,
  createdAt,
  pinned = false,
  feedback = null,
  isNewSinceVisit = false,
  isLastUser = false,
  isLastAssistant = false,
  onPin,
  onFeedback,
  onEdit,
  onRegenerate,
  onContinue,
  onSaveToGraph,
  onReformat,
  readingLayout = false,
  sessionId,
  messageId,
  attachments = [],
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false)
  const [tooltipIdea, setTooltipIdea] = useState<RetrievedIdeaRef | null>(null)
  const preferTsv = markdownTableToTsv(content) != null
  const isCopyReady =
    copyReady || (role === 'assistant' && looksLikeCopyableArtifact(content))
  const timestampLabel = formatMessageTimestamp(createdAt)

  const handleCopy = async () => {
    try {
      const text = extractCopyableArtifact(content, preferTsv)
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // silently fail
    }
  }

  const messageCopyLabel = isCopyReady || preferTsv
    ? copyButtonLabel(content)
    : 'Copy'

  const isMobileStyle = {
    fontSize: 'clamp(13px, 3.5vw, 15px)',
    lineHeight: 1.65,
  } as const

  if (role === 'user') {
    const { quoteLines, body } = parseQuotedMessageContent(content)
    const hasQuote = quoteLines.length > 0
    const bodyText = hasQuote ? body : content

    return (
      <div
        data-message-index={messageIndex}
        data-message-role="user"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          width: '100%',
        }}
      >
        {timestampLabel && (
          <span style={{ fontSize: 10, color: mind.grey, marginBottom: 4, fontFamily: 'Inter, sans-serif' }}>
            {timestampLabel}
          </span>
        )}
        {attachments.length > 0 && (
          <MessageAttachmentChips items={attachments} align="end" />
        )}
        <div
          data-message-body="true"
          className="explorer-message-body"
          style={{
            maxWidth: readingLayout
              ? '100%'
              : 'min(72%, calc(100vw - 24px))',
            padding: '12px 18px',
            borderTopRightRadius: 4,
            ...mind.chatBubbleUser,
            userSelect: 'text',
            WebkitUserSelect: 'text',
          }}
        >
          {hasQuote && (
            <p
              style={{
                margin: bodyText ? '0 0 10px' : 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 'clamp(12px, 3.2vw, 13px)',
                lineHeight: 1.55,
                color: colors.foregroundMuted,
                borderLeft: `2px solid rgba(${colors.accentRgb}, 0.35)`,
                paddingLeft: 10,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                userSelect: 'text',
                WebkitUserSelect: 'text',
              }}
            >
              {quoteLines.join('\n')}
            </p>
          )}
          {bodyText ? (
            <p
              style={{
                margin: 0,
                fontFamily: 'Inter, sans-serif',
                ...isMobileStyle,
                color: colors.hero,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                userSelect: 'text',
                WebkitUserSelect: 'text',
              }}
            >
              {bodyText}
            </p>
          ) : null}
        </div>
        <div style={chromeStyle}>
          <MessageActions
            role="user"
            content={content}
            pinned={pinned}
            feedback={feedback}
            isLastUser={isLastUser}
            onPin={onPin}
            onFeedback={onFeedback}
            onEdit={onEdit}
            onSaveToGraph={onSaveToGraph}
          />
        </div>
      </div>
    )
  }

  let paragraphIndex = 0
  const dynamicComponents: Components = {
    ...markdownComponents,
    p: ({ children }) => {
      const idx = paragraphIndex++
      return (
        <HoverableParagraph
          index={idx}
          messageIndex={messageIndex}
          retrievedIdeas={retrievedIdeas}
          onRegisterIdeaAnchor={onRegisterIdeaAnchor}
        >
          {children}
        </HoverableParagraph>
      )
    },
  }

  return (
    <div
      className="explorer-assistant-bubble"
      data-message-index={messageIndex}
      data-message-role="assistant"
      style={{
        maxWidth: readingLayout
          ? '100%'
          : 'min(92%, calc(100vw - 24px))',
        padding: readingLayout ? '22px 28px' : '18px 22px',
        ...mind.chatBubbleAssistant,
        position: 'relative',
        flexShrink: 0,
        width: '100%',
        marginTop: 6,
        marginBottom: 10,
        transform: 'translateY(-2px)',
        transition: 'box-shadow 0.85s ease',
        ...(isNewSinceVisit
          ? { boxShadow: `0 0 0 1px rgba(${colors.accentRgb}, 0.22)` }
          : {}),
        ...(pinned ? { boxShadow: `0 0 0 1px rgba(${colors.accentRgb}, 0.35)` } : {}),
      }}
    >
      <StreamingGlowWash active={Boolean(isStreaming)} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 14px', position: 'relative', zIndex: 1, flexWrap: 'wrap', ...chromeStyle }}>
        <p style={{ ...mind.label, margin: 0, color: mind.glow(0.75) }}>
          AEVRON
        </p>
        <span style={{ ...mind.label, fontSize: 9, color: mind.grey }}>
          · {responseLabel}
        </span>
        {timestampLabel && (
          <span style={{ ...mind.label, fontSize: 9, color: mind.grey, marginLeft: 'auto' }}>
            {timestampLabel}
          </span>
        )}
        {isStreaming && emergingThemes.length > 0 && (
          <div style={{ display: 'flex', gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
            {emergingThemes.map((theme) => (
              <span
                key={theme}
                style={{
                  ...mind.label,
                  fontSize: 8,
                  color: mind.blueGlow(0.8),
                  padding: '3px 8px',
                  borderRadius: 999,
                  border: `1px solid ${mind.blueGlow(0.25)}`,
                  background: 'rgba(99, 102, 241, 0.08)',
                }}
              >
                {theme}
              </span>
            ))}
          </div>
        )}
      </div>
      {!isStreaming && sessionId && messageId && isExplorerTurnDetailsEnabled() && (
        <div style={chromeStyle}>
          <TurnDetails key={messageId} sessionId={sessionId} messageId={messageId} />
        </div>
      )}
      <div
        data-message-body="true"
        className="explorer-message-body"
        style={{
          position: 'relative',
          zIndex: 1,
          userSelect: 'text',
          WebkitUserSelect: 'text',
        }}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
          rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: 'ignore', trust: false }]]}
          components={retrievedIdeas?.length ? dynamicComponents : markdownComponents}
        >
          {normalizeMathDelimiters(normalizeProseNumberedSteps(content))}
        </ReactMarkdown>
        {isStreaming && <StreamingCursor />}
        <AnimatePresence>
          {tooltipIdea && !isStreaming && showInlineIdeaTooltip && !onMessageIdeasHover && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.2 }}
              style={{
                position: 'absolute',
                right: 0,
                bottom: '100%',
                marginBottom: 8,
                maxWidth: 260,
                padding: '12px 14px',
                ...mind.memoryGlass,
                zIndex: 10,
                pointerEvents: 'none',
                ...chromeStyle,
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  fontWeight: 500,
                  color: mind.pinkGlow(0.7),
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  marginBottom: 6,
                }}
              >
                {explorerCopy.memoryTooltip}
              </p>
              <p
                style={{
                  margin: 0,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: colors.foreground,
                  lineHeight: 1.55,
                }}
              >
                &ldquo;{tooltipIdea.content.slice(0, 100)}{tooltipIdea.content.length > 100 ? '...' : ''}&rdquo;
              </p>
              {tooltipIdea.insight && (
                <p
                  style={{
                    margin: '6px 0 0',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    color: colors.accentLight,
                    lineHeight: 1.5,
                    borderLeft: `2px solid rgba(${colors.accentRgb}, 0.35)`,
                    paddingLeft: 8,
                  }}
                >
                  {tooltipIdea.insight}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div
        className="explorer-copy-btn-wrap"
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          marginTop: 10,
          ...chromeStyle,
        }}
      >
        <button
          onClick={handleCopy}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: '4px 10px',
            borderRadius: 6,
            border: '0.5px solid rgba(255,255,255,0.12)',
            background: 'rgba(255,255,255,0.05)',
            color: copied ? 'rgba(134,239,172,0.9)' : 'rgba(255,255,255,0.4)',
            fontSize: 11,
            fontFamily: 'Inter, sans-serif',
            cursor: 'pointer',
            transition: 'color 0.15s ease',
          }}
        >
          {copied ? (
            <>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              {messageCopyLabel}
            </>
          )}
        </button>
      </div>
      <div style={chromeStyle}>
        <MessageActions
          role="assistant"
          content={content}
          pinned={pinned}
          feedback={feedback}
          isStreaming={isStreaming}
          isLastAssistant={isLastAssistant}
          onPin={onPin}
          onFeedback={onFeedback}
          onRegenerate={onRegenerate}
          onContinue={onContinue}
          onSaveToGraph={onSaveToGraph}
          onReformat={onReformat}
        />
      </div>
    </div>
  )
})
