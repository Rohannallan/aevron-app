'use client'

import { motion } from 'framer-motion'
import { accentAlpha, colors, exploration } from '@/lib/design-tokens'

const FLOW_EASE = [0.22, 1, 0.36, 1] as const

type Props = {
  size?: number
  label?: string
  sublabel?: string
  compact?: boolean
}

/** Flowing neural-node motif for empty state and thinking */
export default function NeuralPulse({ size = 56, label, sublabel, compact }: Props) {
  const nodes = [
    { x: 50, y: 22, delay: 0, r: 4 },
    { x: 78, y: 42, delay: 0.2, r: 3 },
    { x: 68, y: 72, delay: 0.35, r: 3.5 },
    { x: 32, y: 68, delay: 0.5, r: 3 },
    { x: 22, y: 38, delay: 0.65, r: 2.5 },
    { x: 50, y: 50, delay: 0.15, r: 5 },
  ]

  const edges: [number, number, number, number][] = [
    [50, 22, 78, 42],
    [78, 42, 68, 72],
    [68, 72, 32, 68],
    [32, 68, 22, 38],
    [22, 38, 50, 22],
    [50, 22, 50, 50],
    [78, 42, 50, 50],
    [32, 68, 50, 50],
    [22, 38, 50, 50],
  ]

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5, ease: FLOW_EASE }}
      style={{
        display: 'flex',
        flexDirection: compact ? 'row' : 'column',
        alignItems: compact ? 'center' : 'center',
        gap: compact ? 12 : sublabel ? 14 : 10,
      }}
    >
      <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
        <motion.div
          animate={{
            scale: [1, 1.12, 1],
            opacity: [0.25, 0.5, 0.25],
          }}
          transition={{ duration: 3.5, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            position: 'absolute',
            inset: -size * 0.15,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${accentAlpha(0.3)} 0%, ${accentAlpha(0.06)} 55%, transparent 72%)`,
          }}
        />
        <svg
          width={size}
          height={size}
          viewBox="0 0 100 100"
          aria-hidden
          style={{ position: 'relative', zIndex: 1, overflow: 'visible' }}
        >
          {edges.map(([x1, y1, x2, y2], i) => (
            <motion.line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="rgba(167,139,250,0.4)"
              strokeWidth="0.6"
              initial={{ opacity: 0.15 }}
              animate={{ opacity: [0.15, 0.5, 0.15] }}
              transition={{
                duration: 2.8,
                repeat: Infinity,
                delay: i * 0.1,
                ease: 'easeInOut',
              }}
            />
          ))}
          {nodes.map((n, i) => (
            <motion.circle
              key={i}
              cx={n.x}
              cy={n.y}
              r={n.r}
              fill={i === 5 ? colors.accentMuted : colors.accent}
              animate={{
                opacity: [0.4, 1, 0.4],
                scale: [1, 1.2, 1],
              }}
              transition={{
                duration: 2,
                repeat: Infinity,
                delay: n.delay,
                ease: 'easeInOut',
              }}
            />
          ))}
        </svg>
      </div>
      {label && (
        <p
          style={{
            margin: 0,
            fontFamily: exploration.fontFamily,
            fontSize: compact ? 12 : 11,
            fontWeight: 500,
            color: colors.accentLight,
            letterSpacing: '0.02em',
          }}
        >
          {label}
        </p>
      )}
      {sublabel && (
        <p
          style={{
            margin: 0,
            fontFamily: exploration.fontFamily,
            fontSize: 13,
            color: colors.slate,
            lineHeight: 1.6,
            textAlign: 'center',
            maxWidth: 320,
          }}
        >
          {sublabel}
        </p>
      )}
    </motion.div>
  )
}
