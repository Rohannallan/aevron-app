'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Html, OrbitControls, PerspectiveCamera } from '@react-three/drei'
import * as THREE from 'three'
import { colors, glass } from '@/lib/design-tokens'
import type { EdgeProp, IdeaProp } from './graph-types'

type Props = {
  ideas: IdeaProp[]
  edges: EdgeProp[]
}

type CognitiveNode = {
  id: string
  label: string
  theme: string
  network: CognitiveNetwork
  networkScore: number
  classification: NetworkClassification
  layer: ThoughtLayer
  radius: number
  base: THREE.Vector3
  direction: THREE.Vector3
  connectionCount: number
  contradiction: boolean
}

type CognitiveEdge = {
  id: string
  source: string
  target: string
  contradiction: boolean
  strength: number
}

type CognitiveSceneData = {
  nodes: CognitiveNode[]
  edges: CognitiveEdge[]
  territories: ThemeTerritory[]
  memoryPulses: MemoryPulse[]
  nodeById: Map<string, CognitiveNode>
  connectedById: Map<string, Set<string>>
  shellLines: Float32Array
  fieldPoints: Float32Array
  fieldConnections: Float32Array
  haloPoints: Float32Array
}

type ThemeTerritory = {
  theme: string
  center: THREE.Vector3
  radius: number
  color: string
  count: number
}

type MemoryPulse = {
  id: string
  source: string
  target: string
  color: string
  delay: number
  speed: number
  size: number
  contradiction: boolean
}

type ThoughtLayer = 'active' | 'cluster' | 'dormant' | 'tension'
type InsightMode =
  | 'none'
  | 'contradictions'
  | 'strongest'
  | 'bridges'
  | 'dormant'
  | 'salience'
  | 'executive'
  | 'defaultMode'
type FunctionalNetwork = 'executive' | 'defaultMode' | 'salience'
type CognitiveNetwork = FunctionalNetwork | 'unresolved'
type CameraPreset = 'orbit' | 'inside' | 'whole' | 'top' | 'executive' | 'switching' | 'defaultMode'
type ExperienceMode = 'outside' | 'inside'
type GuidedTour = 'matters' | 'bridges' | 'avoiding' | 'synthesis'

type NetworkScores = Record<FunctionalNetwork, number>

type NetworkEvidence = {
  source: 'pipeline' | 'theme' | 'content' | 'graph' | 'embedding'
  label: string
  network: FunctionalNetwork
  weight: number
}

type NetworkClassification = {
  network: CognitiveNetwork
  score: number
  scores: NetworkScores
  reason: string
  evidence: NetworkEvidence[]
  missingSignals: string[]
}

const LAYER_META: Record<ThoughtLayer, { label: string; color: string; radius: number; opacity: number }> = {
  active: { label: 'Active thoughts', color: '#f8f7ff', radius: 0.48, opacity: 0.9 },
  cluster: { label: 'Connected clusters', color: '#a78bfa', radius: 0.72, opacity: 0.72 },
  dormant: { label: 'Dormant memory', color: '#7c6dff', radius: 1.02, opacity: 0.42 },
  tension: { label: 'Outer tensions', color: '#fb7185', radius: 1.16, opacity: 0.86 },
}

const BRAIN_SCALE = { x: 1.62, y: 0.82, z: 1.12 }
const BRAIN_RADIUS = 480
const FIELD_COUNT = 360
const HALO_COUNT = 120
const SHELL_LAT = 13
const SHELL_LON = 24
const FIELD_CONNECT_RADIUS = 118
const MAX_FIELD_NEIGHBORS = 4
const STRONGEST_IDEA_LIMIT = 12
const SALIENT_IDEA_LIMIT = 18

const CAMERA_PRESETS: Record<Exclude<CameraPreset, 'orbit'>, { label: string; position: THREE.Vector3; target: THREE.Vector3 }> = {
  inside: {
    label: 'Inside neural',
    position: new THREE.Vector3(0, 36, 138),
    target: new THREE.Vector3(0, 0, -160),
  },
  whole: {
    label: 'Whole brain',
    position: new THREE.Vector3(0, 0, 1080),
    target: new THREE.Vector3(0, 0, 0),
  },
  top: {
    label: 'Top map',
    position: new THREE.Vector3(0, 980, 90),
    target: new THREE.Vector3(0, 0, 0),
  },
  executive: {
    label: 'Executive',
    position: new THREE.Vector3(0, 140, 980),
    target: new THREE.Vector3(0, 0, 300),
  },
  switching: {
    label: 'Switching',
    position: new THREE.Vector3(0, 70, 760),
    target: new THREE.Vector3(0, 0, 0),
  },
  defaultMode: {
    label: 'Default mode',
    position: new THREE.Vector3(0, 120, -980),
    target: new THREE.Vector3(0, 0, -310),
  },
}

const GUIDED_TOURS: Record<GuidedTour, { label: string; mode: InsightMode; camera: CameraPreset; experience: ExperienceMode }> = {
  matters: {
    label: 'What matters',
    mode: 'salience',
    camera: 'whole',
    experience: 'outside',
  },
  bridges: {
    label: 'Hidden bridges',
    mode: 'bridges',
    camera: 'switching',
    experience: 'outside',
  },
  avoiding: {
    label: 'What is quiet',
    mode: 'dormant',
    camera: 'whole',
    experience: 'outside',
  },
  synthesis: {
    label: 'Wants synthesis',
    mode: 'salience',
    camera: 'inside',
    experience: 'inside',
  },
}

const EXECUTIVE_NETWORK_TERMS = [
  'analysis',
  'analytics',
  'business',
  'code',
  'data',
  'decision',
  'execution',
  'framework',
  'logic',
  'market',
  'metric',
  'operations',
  'planning',
  'process',
  'product',
  'research',
  'roadmap',
  'strategy',
  'system',
  'technical',
  'ux',
]

const DEFAULT_NETWORK_TERMS = [
  'aesthetic',
  'brand',
  'creativity',
  'culture',
  'emotion',
  'feeling',
  'identity',
  'imagination',
  'intuition',
  'meaning',
  'narrative',
  'philosophy',
  'psychology',
  'story',
  'synthesis',
  'taste',
  'vision',
  'wonder',
]

const SALIENCE_NETWORK_TERMS = [
  'attention',
  'contradiction',
  'critical',
  'decision',
  'focus',
  'important',
  'risk',
  'signal',
  'switch',
  'tension',
  'urgent',
]

const NETWORK_LABELS: Record<CognitiveNetwork, string> = {
  executive: 'Executive control',
  salience: 'Salience switching',
  defaultMode: 'Default mode',
  unresolved: 'Unresolved',
}

const NEURAL = {
  background: '#060711',
  center: '#f8f7ff',
  node: '#c4b5fd',
  nodeMedium: '#a78bfa',
  nodeDim: '#8b78ff',
  filament: '#a898ff',
  shell: '#7868d8',
  focus: '#fbbf24',
  contradiction: '#fb7185',
  bridge: '#2dd4bf',
  dormant: '#818cf8',
  salience: '#fb923c',
  executive: '#60a5fa',
  defaultMode: '#f0abfc',
  unresolved: '#9ca3af',
  networkCenter: '#f8f7ff',
}

const TERRITORY_COLORS = [
  '#a78bfa',
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#818cf8',
  '#2dd4bf',
  '#f0abfc',
]

function hashString(value: string): number {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function rand01(seed: string): number {
  return hashString(seed) / 0xffffffff
}

function territoryColor(theme: string): string {
  return TERRITORY_COLORS[hashString(theme || 'untagged') % TERRITORY_COLORS.length]
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function scaleBrainPoint(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(
    x * BRAIN_SCALE.x * BRAIN_RADIUS,
    y * BRAIN_SCALE.y * BRAIN_RADIUS,
    z * BRAIN_SCALE.z * BRAIN_RADIUS
  )
}

function onBrainShell(theta: number, phi: number, radius: number): THREE.Vector3 {
  const sinP = Math.sin(phi)
  return scaleBrainPoint(
    radius * sinP * Math.cos(theta),
    radius * Math.cos(phi),
    radius * sinP * Math.sin(theta)
  )
}

function vectorOnSphere(index: number, total: number, seed: string): THREE.Vector3 {
  const golden = Math.PI * (3 - Math.sqrt(5))
  const y = 1 - (2 * (index + 0.5)) / Math.max(1, total)
  const r = Math.sqrt(Math.max(0, 1 - y * y))
  const theta = golden * index + rand01(seed) * Math.PI * 2
  return new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r).normalize()
}

function tangentBasis(direction: THREE.Vector3): { a: THREE.Vector3; b: THREE.Vector3 } {
  const up = Math.abs(direction.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
  const a = new THREE.Vector3().crossVectors(direction, up).normalize()
  const b = new THREE.Vector3().crossVectors(direction, a).normalize()
  return { a, b }
}

function truncateWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/)
  if (words.length <= maxWords) return words.join(' ')
  return `${words.slice(0, maxWords).join(' ')}...`
}

function daysSince(value: string | null | undefined, nowMs: number): number | null {
  if (!value) return null
  const time = new Date(value).getTime()
  if (!Number.isFinite(time)) return null
  return (nowMs - time) / 86400000
}

function thoughtLayer(idea: IdeaProp, connectionCount: number, nowMs: number): ThoughtLayer {
  if (idea.contradiction_flag) return 'tension'
  const activeDays = daysSince(idea.created_at, nowMs)
  if (activeDays !== null && activeDays <= 14) return 'active'
  const lastRunDays = daysSince(idea.last_agent_run, nowMs)
  if ((lastRunDays !== null && lastRunDays > 30) || connectionCount === 0) return 'dormant'
  return 'cluster'
}

function matchingTerms(text: string, terms: string[]): string[] {
  return terms.filter(term => text.includes(term))
}

function addEvidence(
  scores: NetworkScores,
  evidence: NetworkEvidence[],
  item: NetworkEvidence
) {
  scores[item.network] += item.weight
  evidence.push(item)
}

function describeEvidence(item: NetworkEvidence): string {
  const prefix =
    item.source === 'pipeline'
      ? 'Pipeline'
      : item.source === 'theme'
        ? 'Theme'
        : item.source === 'content'
          ? 'Content'
          : item.source === 'embedding'
            ? 'Embedding'
            : 'Graph'
  return `${prefix}: ${item.label}`
}

function thoughtNetwork(idea: IdeaProp, connectionCount: number): NetworkClassification {
  const scores: NetworkScores = { executive: 0, salience: 0, defaultMode: 0 }
  const evidence: NetworkEvidence[] = []
  const missingSignals: string[] = []
  const themes = idea.themes ?? []
  const themeText = themes.join(' ').toLowerCase()
  const contentText = idea.raw_content.toLowerCase()

  if (idea.idea_intent === 'observational') {
    addEvidence(scores, evidence, {
      source: 'pipeline',
      label: 'idea_intent is observational, so it is treated as noticing / attention capture',
      network: 'salience',
      weight: 3,
    })
  } else if (idea.idea_intent === 'generative') {
    addEvidence(scores, evidence, {
      source: 'pipeline',
      label: 'idea_intent is generative, so it is treated as associative / imaginative processing',
      network: 'defaultMode',
      weight: 3,
    })
  } else if (idea.idea_intent === 'reflective') {
    addEvidence(scores, evidence, {
      source: 'pipeline',
      label: 'idea_intent is reflective, so it is treated as self-modeling / meaning work',
      network: 'defaultMode',
      weight: 2,
    })
  } else {
    missingSignals.push('idea_intent')
  }

  if (idea.posture === 'closed') {
    addEvidence(scores, evidence, {
      source: 'pipeline',
      label: 'posture is closed, so it is treated as a judgment / decision stance',
      network: 'executive',
      weight: 3,
    })
  } else if (idea.posture === 'seeking') {
    addEvidence(scores, evidence, {
      source: 'pipeline',
      label: 'posture is seeking, so it is treated as attention switching toward an unresolved signal',
      network: 'salience',
      weight: 2,
    })
  } else if (idea.posture === 'open') {
    addEvidence(scores, evidence, {
      source: 'pipeline',
      label: 'posture is open, so it is treated as exploratory association',
      network: 'defaultMode',
      weight: 2,
    })
  } else {
    missingSignals.push('posture')
  }

  const themeExecutive = matchingTerms(themeText, EXECUTIVE_NETWORK_TERMS)
  const themeDefault = matchingTerms(themeText, DEFAULT_NETWORK_TERMS)
  const themeSalience = matchingTerms(themeText, SALIENCE_NETWORK_TERMS)
  if (themeExecutive.length) {
    addEvidence(scores, evidence, {
      source: 'theme',
      label: `matched ${themeExecutive.slice(0, 3).join(', ')}`,
      network: 'executive',
      weight: themeExecutive.length,
    })
  }
  if (themeDefault.length) {
    addEvidence(scores, evidence, {
      source: 'theme',
      label: `matched ${themeDefault.slice(0, 3).join(', ')}`,
      network: 'defaultMode',
      weight: themeDefault.length,
    })
  }
  if (themeSalience.length) {
    addEvidence(scores, evidence, {
      source: 'theme',
      label: `matched ${themeSalience.slice(0, 3).join(', ')}`,
      network: 'salience',
      weight: themeSalience.length,
    })
  }

  const contentExecutive = matchingTerms(contentText, EXECUTIVE_NETWORK_TERMS)
  const contentDefault = matchingTerms(contentText, DEFAULT_NETWORK_TERMS)
  const contentSalience = matchingTerms(contentText, SALIENCE_NETWORK_TERMS)
  if (contentExecutive.length) {
    addEvidence(scores, evidence, {
      source: 'content',
      label: `matched ${contentExecutive.slice(0, 3).join(', ')}`,
      network: 'executive',
      weight: Math.min(3, contentExecutive.length),
    })
  }
  if (contentDefault.length) {
    addEvidence(scores, evidence, {
      source: 'content',
      label: `matched ${contentDefault.slice(0, 3).join(', ')}`,
      network: 'defaultMode',
      weight: Math.min(3, contentDefault.length),
    })
  }
  if (contentSalience.length) {
    addEvidence(scores, evidence, {
      source: 'content',
      label: `matched ${contentSalience.slice(0, 3).join(', ')}`,
      network: 'salience',
      weight: Math.min(3, contentSalience.length),
    })
  }

  if (idea.contradiction_flag) {
    addEvidence(scores, evidence, {
      source: 'graph',
      label: 'contradiction_flag is true',
      network: 'salience',
      weight: 4,
    })
  }
  if (connectionCount >= 12) {
    addEvidence(scores, evidence, {
      source: 'graph',
      label: `${connectionCount} graph connections makes this an attention hub`,
      network: 'salience',
      weight: 1,
    })
  }

  missingSignals.push('embedding projection')

  const ordered = (Object.entries(scores) as [FunctionalNetwork, number][])
    .sort((a, b) => b[1] - a[1])
  const [topNetwork, winningScore] = ordered[0]
  const runnerUp = ordered[1]
  const margin = winningScore - (runnerUp?.[1] ?? 0)
  let network: CognitiveNetwork = topNetwork
  let confidenceScore = winningScore
  if (winningScore < 2 || margin < 2) {
    network = 'unresolved'
    confidenceScore = 0
  }

  if (winningScore === 0) {
    network = 'unresolved'
    confidenceScore = 0
    addEvidence(scores, evidence, {
      source: 'graph',
      label: 'no decisive classifier signal',
      network: 'defaultMode',
      weight: 0,
    })
  }

  const total = Math.max(1, scores.executive + scores.salience + scores.defaultMode)
  const reason =
    network === 'unresolved'
      ? winningScore === 0
        ? 'Unresolved because no loaded signal produced a meaningful network score.'
        : `Unresolved because ${NETWORK_LABELS[topNetwork]} scored ${winningScore} and ${runnerUp?.[0] ? NETWORK_LABELS[runnerUp[0]] : 'the next network'} scored ${runnerUp?.[1] ?? 0}; the margin is too small to classify.`
      : winningScore === 0
        ? `Placed in ${NETWORK_LABELS[network]} because no loaded pipeline signal decisively beats it.`
        : `Classified as ${NETWORK_LABELS[network]} because ${network} evidence scored ${winningScore}, ahead of ${runnerUp?.[0] ? NETWORK_LABELS[runnerUp[0]] : 'the next network'} at ${runnerUp?.[1] ?? 0}.`

  return {
    network,
    score: confidenceScore / total,
    scores,
    reason,
    evidence: evidence.sort((a, b) => b.weight - a.weight),
    missingSignals,
  }
}

function buildTerritories(nodes: CognitiveNode[]): ThemeTerritory[] {
  const groups = new Map<string, CognitiveNode[]>()
  for (const node of nodes) {
    const bucket = groups.get(node.theme)
    if (bucket) bucket.push(node)
    else groups.set(node.theme, [node])
  }

  return [...groups.entries()]
    .filter(([, group]) => group.length >= 8)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 4)
    .map(([theme, group]) => {
      const center = new THREE.Vector3()
      for (const node of group) center.add(node.base)
      center.multiplyScalar(1 / group.length)

      let radius = 0
      for (const node of group) {
        radius = Math.max(radius, center.distanceTo(node.base) + node.radius * 5)
      }

      return {
        theme,
        center,
        radius: Math.max(78, Math.min(240, radius * 0.46)),
        color: territoryColor(theme),
        count: group.length,
      }
    })
}

function buildMemoryPulses(edges: CognitiveEdge[], nodeById: Map<string, CognitiveNode>): MemoryPulse[] {
  return edges
    .filter(edge => nodeById.has(edge.source) && nodeById.has(edge.target))
    .sort((a, b) => {
      if (a.contradiction !== b.contradiction) return a.contradiction ? -1 : 1
      return b.strength - a.strength
    })
    .slice(0, 86)
    .map((edge, index) => {
      const strength = THREE.MathUtils.clamp(edge.strength ?? 0, 0, 1)
      return {
        id: `${edge.id}:${index}`,
        source: edge.source,
        target: edge.target,
        color: edge.contradiction ? NEURAL.contradiction : index % 5 === 0 ? '#38bdf8' : NEURAL.node,
        delay: rand01(`${edge.id}:pulse`) * 8,
        speed: 0.13 + strength * 0.2 + rand01(`${edge.id}:speed`) * 0.08,
        size: edge.contradiction ? 4.8 : 3.2 + strength * 1.6,
        contradiction: edge.contradiction,
      }
    })
}

function buildShellLines(): Float32Array {
  const segments: number[] = []
  const radius = 1

  for (let lat = 1; lat < SHELL_LAT; lat++) {
    const phi = (lat / SHELL_LAT) * Math.PI
    for (let lon = 0; lon < SHELL_LON; lon++) {
      const theta = (lon / SHELL_LON) * Math.PI * 2
      const theta2 = ((lon + 1) / SHELL_LON) * Math.PI * 2
      segments.push(...onBrainShell(theta, phi, radius).toArray(), ...onBrainShell(theta2, phi, radius).toArray())
    }
  }

  for (let lon = 0; lon < SHELL_LON; lon++) {
    const theta = (lon / SHELL_LON) * Math.PI * 2
    for (let lat = 1; lat < SHELL_LAT - 1; lat++) {
      const phi = (lat / SHELL_LAT) * Math.PI
      const phi2 = ((lat + 1) / SHELL_LAT) * Math.PI
      segments.push(...onBrainShell(theta, phi, radius).toArray(), ...onBrainShell(theta, phi2, radius).toArray())
    }
  }

  return new Float32Array(segments)
}

function buildFieldPoints(count: number, seed: number, shell = false): Float32Array {
  const rng = mulberry32(seed)
  const pts = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const theta = rng() * Math.PI * 2
    const phi = Math.acos(2 * rng() - 1)
    const radius = shell ? 1.02 + rng() * 0.18 : Math.cbrt(rng()) * 0.9
    const p = onBrainShell(theta, phi, radius)
    pts[i * 3] = p.x
    pts[i * 3 + 1] = p.y
    pts[i * 3 + 2] = p.z
  }
  return pts
}

function buildFieldConnections(points: Float32Array): Float32Array {
  const count = points.length / 3
  const segments: number[] = []
  for (let i = 0; i < count; i++) {
    const ax = points[i * 3]
    const ay = points[i * 3 + 1]
    const az = points[i * 3 + 2]
    const neighbors: { j: number; d: number }[] = []
    for (let j = i + 1; j < count; j++) {
      const bx = points[j * 3]
      const by = points[j * 3 + 1]
      const bz = points[j * 3 + 2]
      const d = Math.hypot(ax - bx, ay - by, az - bz)
      if (d < FIELD_CONNECT_RADIUS) neighbors.push({ j, d })
    }
    neighbors.sort((a, b) => a.d - b.d)
    for (let k = 0; k < Math.min(MAX_FIELD_NEIGHBORS, neighbors.length); k++) {
      const j = neighbors[k].j
      segments.push(ax, ay, az, points[j * 3], points[j * 3 + 1], points[j * 3 + 2])
    }
  }
  return new Float32Array(segments)
}

function nodePosition(node: CognitiveNode, offsets: Map<string, number>): THREE.Vector3 {
  return node.base.clone().add(node.direction.clone().multiplyScalar(offsets.get(node.id) ?? 0))
}

function buildSceneData(ideas: IdeaProp[], edgeProps: EdgeProp[], nowMs: number): CognitiveSceneData {
  const ideaIds = new Set(ideas.map(idea => idea.id))
  const connectionCounts = new Map<string, number>()
  const connectedById = new Map<string, Set<string>>()
  const usableEdges: CognitiveEdge[] = []

  for (const edge of edgeProps) {
    if (!ideaIds.has(edge.source_idea_id) || !ideaIds.has(edge.target_idea_id)) continue
    usableEdges.push({
      id: edge.id,
      source: edge.source_idea_id,
      target: edge.target_idea_id,
      contradiction: edge.contradiction ?? false,
      strength: edge.strength_score ?? 0,
    })
    connectionCounts.set(edge.source_idea_id, (connectionCounts.get(edge.source_idea_id) ?? 0) + 1)
    connectionCounts.set(edge.target_idea_id, (connectionCounts.get(edge.target_idea_id) ?? 0) + 1)
    if (!connectedById.has(edge.source_idea_id)) connectedById.set(edge.source_idea_id, new Set())
    if (!connectedById.has(edge.target_idea_id)) connectedById.set(edge.target_idea_id, new Set())
    connectedById.get(edge.source_idea_id)!.add(edge.target_idea_id)
    connectedById.get(edge.target_idea_id)!.add(edge.source_idea_id)
  }

  const themes = [...new Set(ideas.map(idea => idea.themes?.[0]?.trim() || 'untagged'))]
  const themeDirections = new Map<string, THREE.Vector3>()
  themes.forEach((theme, index) => {
    themeDirections.set(theme, vectorOnSphere(index, themes.length, theme))
  })

  const maxConnections = Math.max(1, ...ideas.map(idea => connectionCounts.get(idea.id) ?? 0))
  const themeSeen = new Map<string, number>()
  const nodes = ideas.map(idea => {
    const theme = idea.themes?.[0]?.trim() || 'untagged'
    const themeIndex = themeSeen.get(theme) ?? 0
    themeSeen.set(theme, themeIndex + 1)
    const direction = (themeDirections.get(theme) ?? new THREE.Vector3(0, 0, 1)).clone().normalize()
    const { a, b } = tangentBasis(direction)
    const count = connectionCounts.get(idea.id) ?? 0
    const importance = Math.sqrt(count / maxConnections)
    const layer = thoughtLayer(idea, count, nowMs)
    const classification = thoughtNetwork(idea, count)
    const layerMeta = LAYER_META[layer]
    const radial =
      layerMeta.radius +
      (1 - importance) * (layer === 'active' ? 0.1 : layer === 'cluster' ? 0.16 : 0.08) +
      (rand01(`${idea.id}:r`) - 0.5) * 0.12
    const spin = rand01(`${idea.id}:spin`) * Math.PI * 2 + themeIndex * 0.42
    const spread =
      (layer === 'active' ? 0.1 : layer === 'cluster' ? 0.2 : 0.3) +
      rand01(`${idea.id}:spread`) * (layer === 'tension' ? 0.18 : 0.32)
    const local = direction
      .clone()
      .multiplyScalar(radial)
      .add(a.multiplyScalar(Math.cos(spin) * spread))
      .add(b.multiplyScalar(Math.sin(spin) * spread))
    const networkPull =
      classification.network === 'executive'
        ? 0.62
        : classification.network === 'defaultMode'
          ? -0.62
          : 0
    local.x *= classification.network === 'salience' ? 0.28 : 0.58
    local.y *= 0.9 + importance * 0.08
    local.z = local.z * 0.34 + networkPull
    const base = scaleBrainPoint(local.x, local.y, local.z)
    const normalizedBase = base.clone().normalize()

    return {
      id: idea.id,
      label: idea.raw_content,
      theme,
      network: classification.network,
      networkScore: classification.score,
      classification,
      layer,
      radius: 3.7 + Math.pow(count / maxConnections, 0.72) * 9.5,
      base,
      direction: normalizedBase,
      connectionCount: count,
      contradiction: idea.contradiction_flag ?? false,
    }
  })

  const fieldPoints = buildFieldPoints(FIELD_COUNT, 187)
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  return {
    nodes,
    edges: usableEdges,
    territories: buildTerritories(nodes),
    memoryPulses: buildMemoryPulses(usableEdges, nodeById),
    nodeById,
    connectedById,
    shellLines: buildShellLines(),
    fieldPoints,
    fieldConnections: buildFieldConnections(fieldPoints),
    haloPoints: buildFieldPoints(HALO_COUNT, 311, true),
  }
}

function edgePositions(
  edges: CognitiveEdge[],
  nodeById: Map<string, CognitiveNode>,
  offsets: Map<string, number>,
  predicate: (edge: CognitiveEdge) => boolean
): Float32Array {
  const points: number[] = []
  for (const edge of edges) {
    if (!predicate(edge)) continue
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (!source || !target) continue
    const a = nodePosition(source, offsets)
    const b = nodePosition(target, offsets)
    const midpoint = a.clone().lerp(b, 0.5).multiplyScalar(0.92)
    points.push(a.x, a.y, a.z, midpoint.x, midpoint.y, midpoint.z, midpoint.x, midpoint.y, midpoint.z, b.x, b.y, b.z)
  }
  return new Float32Array(points)
}

function pointOnEdge(source: CognitiveNode, target: CognitiveNode, offsets: Map<string, number>, t: number): THREE.Vector3 {
  const a = nodePosition(source, offsets)
  const b = nodePosition(target, offsets)
  const midpoint = a.clone().lerp(b, 0.5).multiplyScalar(0.92)
  const inv = 1 - t
  return a
    .multiplyScalar(inv * inv)
    .add(midpoint.multiplyScalar(2 * inv * t))
    .add(b.multiplyScalar(t * t))
}

function buildBridgeNodeIds(edges: CognitiveEdge[], nodeById: Map<string, CognitiveNode>): Set<string> {
  const ids = new Set<string>()
  for (const edge of edges) {
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (!source || !target || source.theme === target.theme) continue
    ids.add(source.id)
    ids.add(target.id)
  }
  return ids
}

function salienceScore(node: CognitiveNode): number {
  return (
    node.connectionCount * 1.2 +
    (node.contradiction ? 12 : 0) +
    (node.layer === 'active' ? 7 : 0) +
    (node.layer === 'tension' ? 8 : 0) +
    (node.network === 'salience' ? 3 : 0)
  )
}

function buildSalientNodeIds(nodes: CognitiveNode[]): Set<string> {
  return new Set(
    [...nodes]
      .sort((a, b) => salienceScore(b) - salienceScore(a))
      .slice(0, SALIENT_IDEA_LIMIT)
      .map(node => node.id)
  )
}

function insightNetwork(mode: InsightMode): FunctionalNetwork | null {
  if (mode === 'executive') return 'executive'
  if (mode === 'defaultMode') return 'defaultMode'
  if (mode === 'salience') return 'salience'
  return null
}

function networkInsightColor(mode: InsightMode): string {
  if (mode === 'executive') return NEURAL.executive
  if (mode === 'defaultMode') return NEURAL.defaultMode
  if (mode === 'salience') return NEURAL.salience
  return NEURAL.focus
}

function networkBalanceSignal(counts: { executive: number; salience: number; defaultMode: number }): string {
  const total = Math.max(1, counts.executive + counts.salience + counts.defaultMode)
  const executiveShare = counts.executive / total
  const defaultShare = counts.defaultMode / total
  const salienceShare = counts.salience / total

  if (salienceShare >= 0.42) return 'Attention-switching dominant'
  if (executiveShare - defaultShare >= 0.18) return 'Executive-control dominant'
  if (defaultShare - executiveShare >= 0.18) return 'Default-mode dominant'
  return 'Balanced network posture'
}

function graphActivitySignal(nodes: CognitiveNode[], contradictionCount: number): { label: string; detail: string; level: number } {
  const total = Math.max(1, nodes.length)
  const active = nodes.filter(node => node.layer === 'active').length
  const highDegree = nodes.filter(node => node.connectionCount >= 12).length
  const score = THREE.MathUtils.clamp((active * 1.1 + highDegree * 1.4 + contradictionCount * 1.8) / total, 0, 1)
  const detail = `${active} recent · ${highDegree} hubs · ${contradictionCount} tensions`

  if (score > 0.58) return { label: 'High graph activity', detail, level: score }
  if (score > 0.32) return { label: 'Moderate graph activity', detail, level: score }
  return { label: 'Low graph activity', detail, level: score }
}

function BufferLineLayer({
  positions,
  color,
  opacity,
}: {
  positions: Float32Array
  color: string
  opacity: number
}) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    return g
  }, [positions])

  return (
    <lineSegments geometry={geometry} frustumCulled={false}>
      <lineBasicMaterial
        color={color}
        transparent
        opacity={opacity}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </lineSegments>
  )
}

function NeuralPoints({
  positions,
  color,
  size,
  opacity,
}: {
  positions: Float32Array
  color: string
  size: number
  opacity: number
}) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    return g
  }, [positions])

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        color={color}
        size={size}
        transparent
        opacity={opacity}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
      />
    </points>
  )
}

function TerritoryCloud({
  territory,
  active,
  selected,
}: {
  territory: ThemeTerritory
  active: boolean
  selected: boolean
}) {
  const opacity = selected ? (active ? 0.07 : 0.006) : 0.026
  const scale = selected ? (active ? 1.04 : 0.9) : 1

  return (
    <group position={territory.center} scale={scale}>
      <mesh>
        <sphereGeometry args={[territory.radius, 36, 18]} />
        <meshBasicMaterial
          color={territory.color}
          transparent
          opacity={opacity}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh scale={[1.12, 0.74, 1.04]}>
        <sphereGeometry args={[territory.radius, 28, 14]} />
        <meshBasicMaterial
          color={territory.color}
          transparent
          opacity={opacity * 0.46}
          wireframe
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {active && (
        <Html center distanceFactor={12} zIndexRange={[8, 0]}>
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              color: 'rgba(255,255,255,0.68)',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              textShadow: '0 2px 14px rgba(0,0,0,0.9)',
              pointerEvents: 'none',
            }}
          >
            {territory.theme}
          </div>
        </Html>
      )}
    </group>
  )
}

function MemorySignal({
  pulse,
  nodeById,
  offsets,
  selectedId,
  insightMode,
  strongestNodeIds,
  bridgeNodeIds,
  dormantNodeIds,
  salientNodeIds,
}: {
  pulse: MemoryPulse
  nodeById: Map<string, CognitiveNode>
  offsets: Map<string, number>
  selectedId: string | null
  insightMode: InsightMode
  strongestNodeIds: Set<string>
  bridgeNodeIds: Set<string>
  dormantNodeIds: Set<string>
  salientNodeIds: Set<string>
}) {
  const meshRef = useRef<THREE.Mesh>(null)
  const source = nodeById.get(pulse.source)
  const target = nodeById.get(pulse.target)
  const guided = insightMode !== 'none'
  const strongestPulse = strongestNodeIds.has(pulse.source) || strongestNodeIds.has(pulse.target)
  const bridgePulse = bridgeNodeIds.has(pulse.source) && bridgeNodeIds.has(pulse.target)
  const dormantPulse = dormantNodeIds.has(pulse.source) || dormantNodeIds.has(pulse.target)
  const salientPulse = salientNodeIds.has(pulse.source) || salientNodeIds.has(pulse.target)
  const executivePulse = source?.network === 'executive' || target?.network === 'executive'
  const defaultPulse = source?.network === 'defaultMode' || target?.network === 'defaultMode'
  const signalColor =
    insightMode === 'strongest' && strongestPulse
      ? NEURAL.focus
      : insightMode === 'bridges' && bridgePulse
        ? NEURAL.bridge
        : insightMode === 'dormant' && dormantPulse
          ? NEURAL.dormant
          : insightMode === 'salience' && salientPulse
            ? NEURAL.salience
            : insightMode === 'executive' && executivePulse
              ? NEURAL.executive
              : insightMode === 'defaultMode' && defaultPulse
                ? NEURAL.defaultMode
        : pulse.color
  const active =
    insightMode === 'contradictions'
      ? pulse.contradiction
      : insightMode === 'strongest'
        ? strongestPulse
        : insightMode === 'bridges'
          ? bridgePulse
          : insightMode === 'dormant'
            ? dormantPulse
            : insightMode === 'salience'
              ? salientPulse
              : insightMode === 'executive'
                ? executivePulse
                : insightMode === 'defaultMode'
                  ? defaultPulse
          : !selectedId || pulse.source === selectedId || pulse.target === selectedId

  useFrame(({ clock }) => {
    const mesh = meshRef.current
    if (!mesh || !source || !target) return

    const elapsed = clock.elapsedTime * pulse.speed + pulse.delay
    const t = elapsed - Math.floor(elapsed)
    const position = pointOnEdge(source, target, offsets, t)
    mesh.position.copy(position)
    const fade = Math.sin(t * Math.PI)
    mesh.scale.setScalar((active ? (guided ? 1.2 : 1) : 0.22) * (0.45 + fade * 0.72))

    const material = mesh.material as THREE.MeshBasicMaterial
    material.opacity = active ? 0.18 + fade * (pulse.contradiction ? 0.62 : 0.38) : 0.018
  })

  if (!source || !target) return null

  return (
    <mesh ref={meshRef} frustumCulled={false}>
      <sphereGeometry args={[pulse.size, 14, 10]} />
      <meshBasicMaterial
        color={signalColor}
        transparent
        opacity={0.18}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  )
}

function MemoryFlow({
  pulses,
  nodeById,
  offsets,
  selectedId,
  insightMode,
  strongestNodeIds,
  bridgeNodeIds,
  dormantNodeIds,
  salientNodeIds,
}: {
  pulses: MemoryPulse[]
  nodeById: Map<string, CognitiveNode>
  offsets: Map<string, number>
  selectedId: string | null
  insightMode: InsightMode
  strongestNodeIds: Set<string>
  bridgeNodeIds: Set<string>
  dormantNodeIds: Set<string>
  salientNodeIds: Set<string>
}) {
  return (
    <>
      {pulses.map(pulse => (
        <MemorySignal
          key={pulse.id}
          pulse={pulse}
          nodeById={nodeById}
          offsets={offsets}
          selectedId={selectedId}
          insightMode={insightMode}
          strongestNodeIds={strongestNodeIds}
          bridgeNodeIds={bridgeNodeIds}
          dormantNodeIds={dormantNodeIds}
          salientNodeIds={salientNodeIds}
        />
      ))}
    </>
  )
}

function ThoughtNode({
  node,
  position,
  selected,
  connected,
  dimmed,
  insightHighlighted,
  wanderHighlighted,
  insightColor,
  onSelect,
}: {
  node: CognitiveNode
  position: THREE.Vector3
  selected: boolean
  connected: boolean
  dimmed: boolean
  insightHighlighted: boolean
  wanderHighlighted: boolean
  insightColor: string
  onSelect: (id: string) => void
}) {
  const layerMeta = LAYER_META[node.layer]
  const opacity = selected || connected || insightHighlighted || wanderHighlighted ? 1 : dimmed ? 0.08 : layerMeta.opacity
  const scale = selected ? 1.6 : connected ? 1.16 : insightHighlighted ? 1.22 : wanderHighlighted ? 1.14 : 1
  const networkColor =
    node.network === 'executive'
      ? NEURAL.executive
      : node.network === 'defaultMode'
        ? NEURAL.defaultMode
        : node.network === 'salience'
          ? NEURAL.salience
          : NEURAL.unresolved
  const color = selected ? NEURAL.focus : insightHighlighted ? insightColor : wanderHighlighted ? NEURAL.salience : node.layer === 'tension' ? layerMeta.color : networkColor

  return (
    <group position={position}>
      <mesh onClick={event => { event.stopPropagation(); onSelect(node.id) }} scale={scale}>
        <sphereGeometry args={[node.radius, 24, 16]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={selected ? 1.15 : insightHighlighted ? 0.86 : wanderHighlighted ? 0.72 : connected ? 0.62 : node.layer === 'dormant' ? 0.14 : 0.28}
          roughness={0.28}
          metalness={0.05}
          transparent
          opacity={opacity}
          depthWrite={!dimmed}
        />
      </mesh>
      <mesh scale={scale * (selected ? 2.4 : connected ? 1.9 : 1.55)}>
        <sphereGeometry args={[node.radius, 18, 12]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={selected ? 0.18 : insightHighlighted ? 0.12 : wanderHighlighted ? 0.095 : connected ? 0.08 : node.layer === 'tension' ? 0.065 : node.layer === 'active' ? 0.04 : 0.024}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {selected && (
        <Html center distanceFactor={7} zIndexRange={[20, 0]}>
          <div
            style={{
              maxWidth: 280,
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              lineHeight: 1.45,
              color: 'rgba(255,255,255,0.94)',
              textAlign: 'center',
              textShadow: '0 2px 14px rgba(0,0,0,0.9)',
              pointerEvents: 'none',
            }}
          >
            {truncateWords(node.label, 12)}
          </div>
        </Html>
      )}
    </group>
  )
}

function CognitiveBrain({
  data,
  selectedId,
  offsets,
  insightMode,
  immersive,
  wanderNodeId,
  onSelect,
}: {
  data: CognitiveSceneData
  selectedId: string | null
  offsets: Map<string, number>
  insightMode: InsightMode
  immersive: boolean
  wanderNodeId: string | null
  onSelect: (id: string | null) => void
}) {
  const groupRef = useRef<THREE.Group>(null)
  const selectedConnections = selectedId ? data.connectedById.get(selectedId) ?? new Set<string>() : new Set<string>()
  const selectedNode = selectedId ? data.nodeById.get(selectedId) ?? null : null
  const contradictionNodeIds = useMemo(() => {
    const ids = new Set<string>()
    for (const edge of data.edges) {
      if (!edge.contradiction) continue
      ids.add(edge.source)
      ids.add(edge.target)
    }
    for (const node of data.nodes) {
      if (node.contradiction) ids.add(node.id)
    }
    return ids
  }, [data])
  const strongestNodeIds = useMemo(
    () =>
      new Set(
        [...data.nodes]
          .sort((a, b) => b.connectionCount - a.connectionCount)
          .slice(0, STRONGEST_IDEA_LIMIT)
          .map(node => node.id)
      ),
    [data.nodes]
  )
  const bridgeNodeIds = useMemo(
    () => buildBridgeNodeIds(data.edges, data.nodeById),
    [data.edges, data.nodeById]
  )
  const dormantNodeIds = useMemo(
    () => new Set(data.nodes.filter(node => node.layer === 'dormant').map(node => node.id)),
    [data.nodes]
  )
  const salientNodeIds = useMemo(
    () => buildSalientNodeIds(data.nodes),
    [data.nodes]
  )
  const guidedContradictions = insightMode === 'contradictions'
  const guidedStrongest = insightMode === 'strongest'
  const guidedBridges = insightMode === 'bridges'
  const guidedDormant = insightMode === 'dormant'
  const guidedSalience = insightMode === 'salience'
  const guidedNetwork = insightNetwork(insightMode)

  useFrame(({ clock }, delta) => {
    const group = groupRef.current
    if (!group) return

    const breath = immersive ? 1 + Math.sin(clock.elapsedTime * 0.82) * 0.012 : 1
    const targetScale = (selectedId ? 0.62 : 1) * breath
    const targetZ = selectedId ? -110 : immersive ? 18 : 0
    group.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), immersive ? 0.045 : 0.08)
    group.position.z = THREE.MathUtils.lerp(group.position.z, targetZ, immersive ? 0.035 : 0.08)
    group.position.y = THREE.MathUtils.lerp(group.position.y, immersive ? Math.sin(clock.elapsedTime * 0.55) * 10 : 0, 0.035)

    if (!selectedId) group.rotation.y += delta * (immersive ? 0.018 : 0.035)
  })

  const shellGeo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(data.shellLines, 3))
    return g
  }, [data.shellLines])
  const ambientEdges = useMemo(
    () =>
      edgePositions(
        data.edges,
        data.nodeById,
        offsets,
        edge =>
          !guidedContradictions &&
          !guidedStrongest &&
          !guidedBridges &&
          !guidedDormant &&
          !guidedSalience &&
          !guidedNetwork &&
          (!selectedId || (!edge.contradiction && edge.source !== selectedId && edge.target !== selectedId))
      ),
    [data, offsets, selectedId, guidedContradictions, guidedStrongest, guidedBridges, guidedDormant, guidedSalience, guidedNetwork]
  )
  const strongSynapseEdges = useMemo(
    () =>
      edgePositions(
        data.edges,
        data.nodeById,
        offsets,
        edge => insightMode === 'none' && edge.strength >= 0.72
      ),
    [data, offsets, insightMode]
  )
  const contradictionEdges = useMemo(
    () => edgePositions(data.edges, data.nodeById, offsets, edge => edge.contradiction),
    [data, offsets]
  )
  const strongestEdges = useMemo(
    () =>
      edgePositions(
        data.edges,
        data.nodeById,
        offsets,
        edge => guidedStrongest && (strongestNodeIds.has(edge.source) || strongestNodeIds.has(edge.target))
      ),
    [data, offsets, guidedStrongest, strongestNodeIds]
  )
  const bridgeEdges = useMemo(
    () =>
      edgePositions(
        data.edges,
        data.nodeById,
        offsets,
        edge => {
          if (!guidedBridges) return false
          const source = data.nodeById.get(edge.source)
          const target = data.nodeById.get(edge.target)
          return !!source && !!target && source.theme !== target.theme
        }
      ),
    [data, offsets, guidedBridges]
  )
  const dormantEdges = useMemo(
    () =>
      edgePositions(
        data.edges,
        data.nodeById,
        offsets,
        edge => guidedDormant && (dormantNodeIds.has(edge.source) || dormantNodeIds.has(edge.target))
      ),
    [data, offsets, guidedDormant, dormantNodeIds]
  )
  const salienceEdges = useMemo(
    () =>
      edgePositions(
        data.edges,
        data.nodeById,
        offsets,
        edge => guidedSalience && (salientNodeIds.has(edge.source) || salientNodeIds.has(edge.target))
      ),
    [data, offsets, guidedSalience, salientNodeIds]
  )
  const networkEdges = useMemo(
    () =>
      edgePositions(
        data.edges,
        data.nodeById,
        offsets,
        edge => {
          if (!guidedNetwork) return false
          const source = data.nodeById.get(edge.source)
          const target = data.nodeById.get(edge.target)
          return source?.network === guidedNetwork || target?.network === guidedNetwork
        }
      ),
    [data, offsets, guidedNetwork]
  )
  const focusEdges = useMemo(
    () => edgePositions(data.edges, data.nodeById, offsets, edge => !!selectedId && (edge.source === selectedId || edge.target === selectedId)),
    [data, offsets, selectedId]
  )

  return (
    <group ref={groupRef}>
      <NetworkGuides selected={!!selectedId || insightMode !== 'none' || immersive} />
      <LayerShell layer="active" opacity={selectedId ? 0.018 : 0.032} />
      <LayerShell layer="cluster" opacity={selectedId ? 0.012 : 0.022} />
      <LayerShell layer="dormant" opacity={selectedId ? 0.01 : 0.018} />
      <LayerShell layer="tension" opacity={selectedId ? 0.02 : 0.038} />
      {data.territories.map(territory => {
        const active = selectedNode?.theme === territory.theme
        return (
          <TerritoryCloud
            key={territory.theme}
            territory={territory}
            active={active}
            selected={!!selectedId}
          />
        )
      })}
      <NeuralPoints positions={data.haloPoints} color={NEURAL.nodeDim} size={4.3} opacity={0.14} />
      <NeuralPoints positions={data.fieldPoints} color={NEURAL.nodeMedium} size={3.1} opacity={0.28} />
      <BufferLineLayer positions={data.fieldConnections} color={NEURAL.shell} opacity={0.07} />
      <lineSegments geometry={shellGeo} frustumCulled={false}>
        <lineBasicMaterial
          color={NEURAL.shell}
          transparent
          opacity={0.055}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>
      <mesh>
        <sphereGeometry args={[8, 32, 18]} />
        <meshBasicMaterial color={NEURAL.center} transparent opacity={0.22} blending={THREE.AdditiveBlending} />
      </mesh>
      <BufferLineLayer
        positions={ambientEdges}
        color={NEURAL.filament}
        opacity={selectedId || guidedContradictions || guidedStrongest || guidedBridges || guidedDormant || guidedSalience || guidedNetwork ? 0.016 : 0.105}
      />
      <BufferLineLayer positions={strongSynapseEdges} color={NEURAL.networkCenter} opacity={immersive ? 0.2 : 0.135} />
      <BufferLineLayer
        positions={contradictionEdges}
        color={NEURAL.contradiction}
        opacity={guidedContradictions ? 0.78 : selectedId || guidedStrongest || guidedBridges || guidedDormant || guidedSalience || guidedNetwork ? 0.08 : 0.2}
      />
      <BufferLineLayer positions={strongestEdges} color={NEURAL.focus} opacity={guidedStrongest ? 0.58 : 0} />
      <BufferLineLayer positions={bridgeEdges} color={NEURAL.bridge} opacity={guidedBridges ? 0.62 : 0} />
      <BufferLineLayer positions={dormantEdges} color={NEURAL.dormant} opacity={guidedDormant ? 0.42 : 0} />
      <BufferLineLayer positions={salienceEdges} color={NEURAL.salience} opacity={guidedSalience ? 0.64 : 0} />
      <BufferLineLayer positions={networkEdges} color={networkInsightColor(insightMode)} opacity={guidedNetwork ? 0.48 : 0} />
      <BufferLineLayer positions={focusEdges} color={NEURAL.focus} opacity={0.72} />
      <MemoryFlow
        pulses={data.memoryPulses}
        nodeById={data.nodeById}
        offsets={offsets}
        selectedId={selectedId}
        insightMode={insightMode}
        strongestNodeIds={strongestNodeIds}
        bridgeNodeIds={bridgeNodeIds}
        dormantNodeIds={dormantNodeIds}
        salientNodeIds={salientNodeIds}
      />
      {data.nodes.map(node => {
        const position = nodePosition(node, offsets)
        const selected = node.id === selectedId
        const connected = selectedConnections.has(node.id)
        const insightVisible =
          insightMode === 'contradictions'
            ? contradictionNodeIds.has(node.id)
            : insightMode === 'strongest'
              ? strongestNodeIds.has(node.id)
              : insightMode === 'bridges'
                ? bridgeNodeIds.has(node.id)
                : insightMode === 'dormant'
                  ? dormantNodeIds.has(node.id)
                  : insightMode === 'salience'
                    ? salientNodeIds.has(node.id)
                  : guidedNetwork
                    ? node.network === guidedNetwork
                : true
        const guidedVisible = insightMode === 'none' || insightVisible
        const dimmed = (!!selectedId && !selected && !connected) || !guidedVisible
        const insightHighlighted = insightMode !== 'none' && insightVisible
        const insightColor =
          insightMode === 'contradictions'
            ? NEURAL.contradiction
            : insightMode === 'bridges'
              ? NEURAL.bridge
            : insightMode === 'dormant'
              ? NEURAL.dormant
              : insightMode === 'salience'
                ? NEURAL.salience
              : guidedNetwork
                  ? networkInsightColor(insightMode)
              : NEURAL.focus
        return (
          <ThoughtNode
            key={node.id}
            node={node}
            position={position}
            selected={selected}
            connected={connected}
            dimmed={dimmed}
            insightHighlighted={insightHighlighted}
            wanderHighlighted={node.id === wanderNodeId}
            insightColor={insightColor}
            onSelect={onSelect}
          />
        )
      })}
    </group>
  )
}

function LayerShell({ layer, opacity }: { layer: ThoughtLayer; opacity: number }) {
  const meta = LAYER_META[layer]
  return (
    <mesh scale={[BRAIN_SCALE.x * meta.radius, BRAIN_SCALE.y * meta.radius, BRAIN_SCALE.z * meta.radius]}>
      <sphereGeometry args={[BRAIN_RADIUS, 48, 24]} />
      <meshBasicMaterial
        color={meta.color}
        transparent
        opacity={opacity}
        wireframe
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  )
}

function NetworkGuides({ selected }: { selected: boolean }) {
  const opacity = selected ? 0.012 : 0.024

  return (
    <>
      <mesh position={[0, 0, 310]} scale={[1.05, 0.82, 0.52]}>
        <sphereGeometry args={[BRAIN_RADIUS, 42, 22]} />
        <meshBasicMaterial
          color={NEURAL.executive}
          transparent
          opacity={opacity}
          wireframe
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh position={[0, 0, -310]} scale={[1.05, 0.82, 0.52]}>
        <sphereGeometry args={[BRAIN_RADIUS, 42, 22]} />
        <meshBasicMaterial
          color={NEURAL.defaultMode}
          transparent
          opacity={opacity}
          wireframe
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh scale={[0.82, 0.7, 0.12]}>
        <sphereGeometry args={[BRAIN_RADIUS, 24, 16]} />
        <meshBasicMaterial
          color={NEURAL.salience}
          transparent
          opacity={selected ? 0.018 : 0.04}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </>
  )
}

function CameraControls({ preset, immersive }: { preset: CameraPreset; immersive: boolean }) {
  const next = preset === 'orbit' ? CAMERA_PRESETS.whole : CAMERA_PRESETS[preset]

  return (
    <>
      <PerspectiveCamera
        makeDefault
        position={next.position.toArray()}
        fov={immersive ? 58 : 38}
        near={immersive ? 0.05 : 0.1}
        far={2400}
      />
      <OrbitControls
        target={next.target.toArray()}
        enableDamping
        dampingFactor={0.075}
        enablePan={immersive}
        rotateSpeed={immersive ? 0.22 : 0.34}
        zoomSpeed={immersive ? 0.38 : 0.58}
        minDistance={immersive ? 28 : 520}
        maxDistance={immersive ? 760 : 1500}
        minPolarAngle={immersive ? 0.04 : 0.18}
        maxPolarAngle={immersive ? Math.PI - 0.04 : Math.PI - 0.18}
      />
    </>
  )
}

function CognitiveScene({
  data,
  selectedId,
  offsets,
  insightMode,
  cameraPreset,
  experienceMode,
  wanderNodeId,
  onSelect,
}: {
  data: CognitiveSceneData
  selectedId: string | null
  offsets: Map<string, number>
  insightMode: InsightMode
  cameraPreset: CameraPreset
  experienceMode: ExperienceMode
  wanderNodeId: string | null
  onSelect: (id: string | null) => void
}) {
  const immersive = experienceMode === 'inside'

  return (
    <>
      <fog attach="fog" args={[NEURAL.background, immersive ? 120 : 560, immersive ? 980 : 1680]} />
      <ambientLight intensity={immersive ? 0.34 : 0.45} />
      <pointLight position={[0, 0, 0]} intensity={immersive ? 3.6 : 2.7} color="#a78bfa" distance={immersive ? 620 : 850} />
      <pointLight position={[320, 170, 220]} intensity={immersive ? 1.15 : 0.9} color="#38bdf8" distance={780} />
      <CognitiveBrain
        data={data}
        selectedId={selectedId}
        offsets={offsets}
        insightMode={insightMode}
        immersive={immersive}
        wanderNodeId={wanderNodeId}
        onSelect={onSelect}
      />
      <CameraControls preset={cameraPreset} immersive={immersive} />
    </>
  )
}

export default function CognitiveGraph3D({ ideas, edges }: Props) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [nowMs] = useState(() => Date.now())
  const data = useMemo(() => buildSceneData(ideas, edges, nowMs), [ideas, edges, nowMs])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [offsets, setOffsets] = useState<Map<string, number>>(() => new Map())
  const [insightMode, setInsightMode] = useState<InsightMode>('none')
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('whole')
  const [experienceMode, setExperienceMode] = useState<ExperienceMode>('outside')
  const [wanderIndex, setWanderIndex] = useState(0)
  const [browserFullscreen, setBrowserFullscreen] = useState(false)
  const selectedNode = selectedId ? data.nodeById.get(selectedId) ?? null : null
  const contradictionCount = useMemo(
    () => data.edges.filter(edge => edge.contradiction).length,
    [data.edges]
  )
  const strongestCount = Math.min(STRONGEST_IDEA_LIMIT, data.nodes.length)
  const bridgeCount = useMemo(
    () => buildBridgeNodeIds(data.edges, data.nodeById).size,
    [data.edges, data.nodeById]
  )
  const dormantCount = useMemo(
    () => data.nodes.filter(node => node.layer === 'dormant').length,
    [data.nodes]
  )
  const networkCounts = useMemo(
    () => ({
      executive: data.nodes.filter(node => node.network === 'executive').length,
      salience: data.nodes.filter(node => node.network === 'salience').length,
      defaultMode: data.nodes.filter(node => node.network === 'defaultMode').length,
      unresolved: data.nodes.filter(node => node.network === 'unresolved').length,
    }),
    [data.nodes]
  )
  const balanceSignal = networkBalanceSignal(networkCounts)
  const orientationLabel =
    experienceMode === 'inside'
      ? 'Inside neural field'
      : cameraPreset === 'executive'
        ? 'Executive control'
        : cameraPreset === 'defaultMode'
          ? 'Default mode'
          : cameraPreset === 'switching'
            ? 'Salience switching'
            : cameraPreset === 'top'
              ? 'Top map'
              : 'Whole brain'
  const loadSignal = useMemo(
    () => graphActivitySignal(data.nodes, contradictionCount),
    [data.nodes, contradictionCount]
  )
  const salientNodeIds = useMemo(
    () => buildSalientNodeIds(data.nodes),
    [data.nodes]
  )
  const salientNodeList = useMemo(
    () => [...salientNodeIds],
    [salientNodeIds]
  )
  const wanderNodeId =
    selectedId || insightMode !== 'none' || salientNodeList.length === 0
      ? null
      : salientNodeList[wanderIndex % salientNodeList.length]

  function clearFocus() {
    setSelectedId(null)
    setOffsets(new Map())
  }

  function focusNode(id: string | null) {
    if (!id) {
      clearFocus()
      return
    }
    setSelectedId(id)
    setOffsets(prev => {
      const next = new Map(prev)
      if (!next.has(id)) next.set(id, 420)
      return next
    })
  }

  function moveSelected(delta: number) {
    if (!selectedId) return
    setOffsets(prev => {
      const next = new Map(prev)
      const current = next.get(selectedId) ?? 0
      next.set(selectedId, Math.max(0, Math.min(760, current + delta)))
      return next
    })
  }

  function enterExperience(mode: ExperienceMode) {
    setExperienceMode(mode)
    setCameraPreset(mode === 'inside' ? 'inside' : 'whole')
  }

  function startGuidedTour(tour: GuidedTour) {
    const next = GUIDED_TOURS[tour]
    setInsightMode(next.mode)
    setExperienceMode(next.experience)
    setCameraPreset(next.camera)
    clearFocus()
  }

  async function toggleBrowserFullscreen() {
    const root = rootRef.current
    if (!root) return

    if (document.fullscreenElement) {
      await document.exitFullscreen()
      return
    }

    await root.requestFullscreen()
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      clearFocus()
      setInsightMode('none')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    function onFullscreenChange() {
      setBrowserFullscreen(document.fullscreenElement === rootRef.current)
    }

    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  useEffect(() => {
    if (selectedId || insightMode !== 'none' || salientNodeList.length === 0) return

    const interval = window.setInterval(() => {
      setWanderIndex(index => index + 1)
    }, experienceMode === 'inside' ? 5200 : 7600)

    return () => window.clearInterval(interval)
  }, [experienceMode, insightMode, salientNodeList.length, selectedId])

  return (
    <div ref={rootRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: NEURAL.background }}>
      <Canvas
        camera={{ position: [0, 0, 1080], fov: 38, near: 0.1, far: 2400 }}
        dpr={[1, 1.7]}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        style={{ position: 'absolute', inset: 0 }}
        onPointerMissed={() => clearFocus()}
      >
        <color attach="background" args={[NEURAL.background]} />
        <CognitiveScene
          data={data}
          selectedId={selectedId}
          offsets={offsets}
          insightMode={insightMode}
          cameraPreset={cameraPreset}
          experienceMode={experienceMode}
          wanderNodeId={wanderNodeId}
          onSelect={focusNode}
        />
      </Canvas>

      <div
        style={{
          position: 'absolute',
          top: 18,
          left: 20,
          zIndex: 20,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          ...glass.topBar,
          border: '1px solid rgba(139,92,246,0.16)',
          borderRadius: 8,
          padding: '9px 12px',
          fontFamily: 'Inter, sans-serif',
        }}
      >
        <span
          style={{
            color: 'rgba(255,255,255,0.78)',
            fontSize: 11,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}
        >
          Cognitive graph
        </span>
        <span style={{ width: 1, height: 18, background: 'rgba(255,255,255,0.08)' }} />
        <span style={{ color: 'rgba(255,255,255,0.38)', fontSize: 11 }}>
          neural mode · {ideas.length} thoughts
        </span>
        <button onClick={() => void toggleBrowserFullscreen()} style={headerButtonStyle}>
          {browserFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        </button>
      </div>

      {selectedNode && (
        <div
          style={{
            position: 'absolute',
            right: 20,
            top: 18,
            width: 286,
            zIndex: 20,
            ...glass.elevated,
            border: `1px solid rgba(${colors.accentRgb}, 0.16)`,
            borderRadius: 10,
            padding: 14,
            fontFamily: 'Inter, sans-serif',
            maxHeight: 'clamp(320px, calc(100vh - 590px), 440px)',
            overflowY: 'auto',
            scrollbarGutter: 'stable',
          }}
        >
          <button
            onClick={() => clearFocus()}
            style={{
              position: 'absolute',
              top: 10,
              right: 10,
              border: 'none',
              background: 'transparent',
              color: 'rgba(255,255,255,0.35)',
              cursor: 'pointer',
              fontSize: 16,
            }}
          >
            x
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, paddingRight: 22 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: selectedNode.contradiction ? NEURAL.contradiction : NEURAL.node }} />
            <span style={{ color: 'rgba(255,255,255,0.48)', fontSize: 11 }}>
              {selectedNode.connectionCount} synapses
            </span>
          </div>
          <div style={{ color: 'rgba(255,255,255,0.82)', fontSize: 13, lineHeight: 1.55, marginBottom: 14 }}>
            {truncateWords(selectedNode.label, 24)}
          </div>
          <div
            style={{
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 8,
              padding: 10,
              marginBottom: 12,
              background: 'rgba(255,255,255,0.03)',
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
              <span
                style={{
                  color: 'rgba(255,255,255,0.38)',
                  fontSize: 10,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                }}
              >
                Network projection
              </span>
              <span style={{ color: 'rgba(255,255,255,0.58)', fontSize: 10 }}>
                {selectedNode.network === 'unresolved' ? 'unresolved' : `${Math.round(selectedNode.networkScore * 100)}%`}
              </span>
            </div>
            <div style={{ color: 'rgba(255,255,255,0.78)', fontSize: 12 }}>
              {NETWORK_LABELS[selectedNode.network]}
            </div>
            <div style={{ color: 'rgba(255,255,255,0.52)', fontSize: 11, lineHeight: 1.45 }}>
              {selectedNode.classification.reason}
            </div>
            {(['executive', 'salience', 'defaultMode'] as FunctionalNetwork[]).map(network => {
              const color =
                network === 'executive'
                  ? NEURAL.executive
                  : network === 'defaultMode'
                    ? NEURAL.defaultMode
                    : NEURAL.salience
              const value = selectedNode.classification.scores[network]
              const maxScore = Math.max(
                1,
                selectedNode.classification.scores.executive,
                selectedNode.classification.scores.salience,
                selectedNode.classification.scores.defaultMode
              )
              return (
                <div key={network} style={{ display: 'grid', gridTemplateColumns: '82px 1fr 18px', gap: 7, alignItems: 'center' }}>
                  <span style={{ color: 'rgba(255,255,255,0.42)', fontSize: 10 }}>
                    {network === 'defaultMode' ? 'Default' : network[0].toUpperCase() + network.slice(1)}
                  </span>
                  <span style={{ height: 3, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <span
                      style={{
                        display: 'block',
                        height: '100%',
                        width: `${Math.max(4, Math.round((value / maxScore) * 100))}%`,
                        borderRadius: 999,
                        background: color,
                      }}
                    />
                  </span>
                  <span style={{ color: 'rgba(255,255,255,0.34)', fontSize: 10, textAlign: 'right' }}>{value}</span>
                </div>
              )
            })}
            {selectedNode.classification.evidence.slice(0, 3).map(item => (
              <div key={`${item.source}:${item.label}`} style={{ color: 'rgba(255,255,255,0.46)', fontSize: 10, lineHeight: 1.35 }}>
                {describeEvidence(item)}
              </div>
            ))}
            {selectedNode.classification.missingSignals.length > 0 && (
              <div style={{ color: 'rgba(255,255,255,0.28)', fontSize: 10, lineHeight: 1.35 }}>
                Not loaded: {selectedNode.classification.missingSignals.join(', ')}
              </div>
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button onClick={() => moveSelected(110)} style={controlButtonStyle}>
              Pull in
            </button>
            <button onClick={() => moveSelected(-110)} style={controlButtonStyle}>
              Push out
            </button>
          </div>
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          right: 20,
          top: selectedNode ? 430 : 76,
          zIndex: 20,
          ...glass.panel,
          border: '1px solid rgba(139,92,246,0.12)',
          borderRadius: 10,
          padding: '12px 14px',
          fontFamily: 'Inter, sans-serif',
          display: selectedNode ? 'none' : 'grid',
          gap: 9,
          width: 236,
        }}
      >
        <div
          style={{
            color: 'rgba(255,255,255,0.36)',
            fontSize: 10,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}
        >
          Camera
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
          {(['outside', 'inside'] as ExperienceMode[]).map(mode => (
            <button
              key={mode}
              onClick={() => enterExperience(mode)}
              style={{
                ...cameraButtonStyle,
                borderColor: experienceMode === mode ? 'rgba(167,139,250,0.46)' : 'rgba(255,255,255,0.08)',
                background: experienceMode === mode ? 'rgba(139,92,246,0.16)' : 'rgba(255,255,255,0.03)',
                color: experienceMode === mode ? 'rgba(237,233,254,0.94)' : 'rgba(255,255,255,0.5)',
              }}
            >
              {mode === 'inside' ? 'Inside' : 'Outside'}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
          {Object.entries(CAMERA_PRESETS).filter(([preset]) => preset !== 'inside').map(([preset, config]) => (
            <button
              key={preset}
              onClick={() => {
                setExperienceMode('outside')
                setCameraPreset(preset as CameraPreset)
              }}
              style={{
                ...cameraButtonStyle,
                borderColor: experienceMode === 'outside' && cameraPreset === preset ? 'rgba(167,139,250,0.46)' : 'rgba(255,255,255,0.08)',
                background: experienceMode === 'outside' && cameraPreset === preset ? 'rgba(139,92,246,0.16)' : 'rgba(255,255,255,0.03)',
                color: experienceMode === 'outside' && cameraPreset === preset ? 'rgba(237,233,254,0.94)' : 'rgba(255,255,255,0.5)',
              }}
            >
              {config.label}
            </button>
          ))}
        </div>
        <div
          style={{
            color: 'rgba(255,255,255,0.36)',
            fontSize: 10,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            marginTop: 2,
          }}
        >
          Guided tours
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
          {(Object.entries(GUIDED_TOURS) as [GuidedTour, (typeof GUIDED_TOURS)[GuidedTour]][]).map(([tour, config]) => (
            <button
              key={tour}
              onClick={() => startGuidedTour(tour)}
              style={{
                ...cameraButtonStyle,
                borderColor: insightMode === config.mode ? 'rgba(251,146,60,0.38)' : 'rgba(255,255,255,0.08)',
                background: insightMode === config.mode ? 'rgba(251,146,60,0.11)' : 'rgba(255,255,255,0.03)',
                color: insightMode === config.mode ? 'rgba(255,225,199,0.9)' : 'rgba(255,255,255,0.5)',
              }}
            >
              {config.label}
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 20,
          top: 76,
          zIndex: 20,
          ...glass.panel,
          border: '1px solid rgba(139,92,246,0.12)',
          borderRadius: 10,
          padding: '12px 14px',
          fontFamily: 'Inter, sans-serif',
          display: 'grid',
          gap: 9,
          minWidth: 190,
        }}
      >
        {(['active', 'cluster', 'dormant', 'tension'] as ThoughtLayer[]).map(layer => {
          const meta = LAYER_META[layer]
          return (
            <div key={layer} style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: meta.color,
                  boxShadow: `0 0 14px ${meta.color}`,
                  opacity: meta.opacity,
                }}
              />
              <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11 }}>{meta.label}</span>
            </div>
          )
        })}
      </div>

      {data.territories.length > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 20,
            top: 226,
            zIndex: 20,
            ...glass.panel,
            border: '1px solid rgba(139,92,246,0.12)',
            borderRadius: 10,
            padding: '12px 14px',
            fontFamily: 'Inter, sans-serif',
            display: 'grid',
            gap: 9,
            minWidth: 190,
            maxWidth: 230,
          }}
        >
          <div
            style={{
              color: 'rgba(255,255,255,0.36)',
              fontSize: 10,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
            }}
          >
            Territories
          </div>
          {data.territories.slice(0, 3).map(territory => (
            <div key={territory.theme} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: territory.color,
                    boxShadow: `0 0 14px ${territory.color}`,
                    flex: '0 0 auto',
                  }}
                />
                <span
                  style={{
                    color: 'rgba(255,255,255,0.58)',
                    fontSize: 11,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {territory.theme}
                </span>
              </div>
              <span style={{ color: 'rgba(255,255,255,0.34)', fontSize: 11 }}>{territory.count}</span>
            </div>
          ))}
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          left: 20,
          top: data.territories.length > 0 ? 374 : 226,
          zIndex: 20,
          ...glass.panel,
          border: `1px solid rgba(${colors.accentRgb}, 0.12)`,
          borderRadius: 10,
          padding: '12px 14px',
          fontFamily: 'Inter, sans-serif',
          display: 'grid',
          gap: 10,
          minWidth: 190,
          maxWidth: 230,
        }}
      >
        <div
          style={{
            color: 'rgba(255,255,255,0.36)',
            fontSize: 10,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}
        >
          Guided insight
        </div>
        <button
          onClick={() => setInsightMode(mode => (mode === 'contradictions' ? 'none' : 'contradictions'))}
          style={{
            ...insightButtonStyle,
            borderColor: insightMode === 'contradictions' ? 'rgba(251,113,133,0.42)' : 'rgba(255,255,255,0.1)',
            background: insightMode === 'contradictions' ? 'rgba(251,113,133,0.12)' : 'rgba(255,255,255,0.035)',
            color: insightMode === 'contradictions' ? 'rgba(255,214,220,0.92)' : 'rgba(255,255,255,0.58)',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: NEURAL.contradiction }} />
          <span>Contradictions</span>
          <span style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.36)' }}>{contradictionCount}</span>
        </button>
        <button
          onClick={() => setInsightMode(mode => (mode === 'strongest' ? 'none' : 'strongest'))}
          style={{
            ...insightButtonStyle,
            borderColor: insightMode === 'strongest' ? 'rgba(251,191,36,0.42)' : 'rgba(255,255,255,0.1)',
            background: insightMode === 'strongest' ? 'rgba(251,191,36,0.12)' : 'rgba(255,255,255,0.035)',
            color: insightMode === 'strongest' ? 'rgba(255,238,189,0.94)' : 'rgba(255,255,255,0.58)',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: NEURAL.focus }} />
          <span>Strongest ideas</span>
          <span style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.36)' }}>{strongestCount}</span>
        </button>
        <button
          onClick={() => setInsightMode(mode => (mode === 'bridges' ? 'none' : 'bridges'))}
          style={{
            ...insightButtonStyle,
            borderColor: insightMode === 'bridges' ? 'rgba(45,212,191,0.42)' : 'rgba(255,255,255,0.1)',
            background: insightMode === 'bridges' ? 'rgba(45,212,191,0.12)' : 'rgba(255,255,255,0.035)',
            color: insightMode === 'bridges' ? 'rgba(199,255,249,0.94)' : 'rgba(255,255,255,0.58)',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: NEURAL.bridge }} />
          <span>Bridges</span>
          <span style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.36)' }}>{bridgeCount}</span>
        </button>
        <button
          onClick={() => setInsightMode(mode => (mode === 'dormant' ? 'none' : 'dormant'))}
          style={{
            ...insightButtonStyle,
            borderColor: insightMode === 'dormant' ? 'rgba(129,140,248,0.42)' : 'rgba(255,255,255,0.1)',
            background: insightMode === 'dormant' ? 'rgba(129,140,248,0.12)' : 'rgba(255,255,255,0.035)',
            color: insightMode === 'dormant' ? 'rgba(224,226,255,0.94)' : 'rgba(255,255,255,0.58)',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: NEURAL.dormant }} />
          <span>Dormant thoughts</span>
          <span style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.36)' }}>{dormantCount}</span>
        </button>
        <button
          onClick={() => setInsightMode(mode => (mode === 'salience' ? 'none' : 'salience'))}
          style={{
            ...insightButtonStyle,
            borderColor: insightMode === 'salience' ? 'rgba(251,146,60,0.42)' : 'rgba(255,255,255,0.1)',
            background: insightMode === 'salience' ? 'rgba(251,146,60,0.12)' : 'rgba(255,255,255,0.035)',
            color: insightMode === 'salience' ? 'rgba(255,225,199,0.94)' : 'rgba(255,255,255,0.58)',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: NEURAL.salience }} />
          <span>Attention hubs</span>
          <span style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.36)' }}>{salientNodeIds.size}</span>
        </button>
        {insightMode !== 'none' && (
          <button onClick={() => setInsightMode('none')} style={quietButtonStyle}>
            Clear insight
          </button>
        )}
      </div>

      <div
        style={{
          position: 'absolute',
          left: 20,
          bottom: 18,
          zIndex: 20,
          display: 'flex',
          gap: 12,
          alignItems: 'center',
          color: 'rgba(255,255,255,0.35)',
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
        }}
      >
        <span>{experienceMode === 'inside' ? 'Inside neural network' : 'Third-person thought infrastructure'}</span>
        <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'rgba(255,255,255,0.18)' }} />
        <span>{experienceMode === 'inside' ? 'Drag to look around the thought field' : 'Signals show memory flow'}</span>
        <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'rgba(255,255,255,0.18)' }} />
        <span>Click a thought to pull it forward · Esc resets</span>
      </div>

      <div
        style={{
          position: 'absolute',
          right: 20,
          bottom: 18,
          zIndex: 20,
          ...glass.panel,
          border: '1px solid rgba(139,92,246,0.12)',
          borderRadius: 10,
          padding: '12px 14px',
          fontFamily: 'Inter, sans-serif',
          display: 'grid',
          gap: 10,
          width: 236,
        }}
      >
        <div
          style={{
            color: 'rgba(255,255,255,0.36)',
            fontSize: 10,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}
        >
          Network balance
        </div>
        <div
          style={{
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 8,
            padding: 9,
            background: 'rgba(255,255,255,0.03)',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 34px 1fr',
              alignItems: 'center',
              gap: 8,
              marginBottom: 8,
            }}
          >
            <span style={{ height: 40, borderRadius: 999, border: `1px solid ${NEURAL.executive}66`, background: `${NEURAL.executive}14` }} />
            <span style={{ height: 52, borderRadius: 999, border: `1px solid ${NEURAL.salience}66`, background: `${NEURAL.salience}14` }} />
            <span style={{ height: 40, borderRadius: 999, border: `1px solid ${NEURAL.defaultMode}66`, background: `${NEURAL.defaultMode}14` }} />
          </div>
          <div style={{ color: 'rgba(255,255,255,0.58)', fontSize: 11 }}>{orientationLabel}</div>
          <div style={{ color: 'rgba(255,255,255,0.34)', fontSize: 10, marginTop: 4 }}>
            {experienceMode === 'inside' ? 'Immersive view' : 'External view'}
          </div>
        </div>
        <div
          style={{
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 8,
            padding: '8px 9px',
            color: 'rgba(255,255,255,0.62)',
            fontSize: 11,
            background: 'rgba(255,255,255,0.03)',
          }}
        >
          {balanceSignal}
        </div>
        <div style={{ color: 'rgba(255,255,255,0.3)', fontSize: 10, lineHeight: 1.35 }}>
          Aevron projection from intent, posture, themes, content cues and graph structure. Not a neural measurement.
        </div>
        <div
          style={{
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 8,
            padding: '8px 9px',
            color: 'rgba(255,255,255,0.58)',
            fontSize: 11,
            background: 'rgba(255,255,255,0.03)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 7 }}>
            <span>{loadSignal.label}</span>
            <span style={{ color: 'rgba(255,255,255,0.34)' }}>signal</span>
          </div>
          <div style={{ color: 'rgba(255,255,255,0.34)', fontSize: 10, lineHeight: 1.35, marginBottom: 7 }}>
            {loadSignal.detail}
          </div>
          <div style={{ height: 3, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${Math.max(6, Math.round(loadSignal.level * 100))}%`,
                borderRadius: 999,
                background:
                  loadSignal.level > 0.58
                    ? NEURAL.contradiction
                    : loadSignal.level > 0.32
                      ? NEURAL.salience
                      : NEURAL.bridge,
              }}
            />
          </div>
        </div>
        {[
          { label: 'Executive', value: networkCounts.executive, color: NEURAL.executive, mode: 'executive' as const },
          { label: 'Salience', value: networkCounts.salience, color: NEURAL.salience, mode: 'salience' as const },
          { label: 'Default mode', value: networkCounts.defaultMode, color: NEURAL.defaultMode, mode: 'defaultMode' as const },
        ].map(item => (
          <button
            key={item.label}
            onClick={() => setInsightMode(mode => (mode === item.mode ? 'none' : item.mode))}
            style={{
              ...networkButtonStyle,
              borderColor: insightMode === item.mode ? `${item.color}66` : 'rgba(255,255,255,0.08)',
              background: insightMode === item.mode ? `${item.color}1f` : 'transparent',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: item.color,
                  boxShadow: `0 0 14px ${item.color}`,
                  flex: '0 0 auto',
                }}
              />
              <span style={{ color: 'rgba(255,255,255,0.58)', fontSize: 11 }}>{item.label}</span>
            </div>
            <span style={{ color: 'rgba(255,255,255,0.34)', fontSize: 11 }}>{item.value}</span>
          </button>
        ))}
        {networkCounts.unresolved > 0 && (
          <div
            style={{
              ...networkButtonStyle,
              cursor: 'default',
              borderColor: 'rgba(255,255,255,0.08)',
              background: 'transparent',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: NEURAL.unresolved,
                  flex: '0 0 auto',
                }}
              />
              <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11 }}>Unresolved</span>
            </div>
            <span style={{ color: 'rgba(255,255,255,0.34)', fontSize: 11 }}>{networkCounts.unresolved}</span>
          </div>
        )}
      </div>
    </div>
  )
}

const controlButtonStyle: CSSProperties = {
  border: '1px solid rgba(139,92,246,0.22)',
  background: 'rgba(139,92,246,0.12)',
  color: 'rgba(221,214,254,0.9)',
  borderRadius: 7,
  padding: '8px 10px',
  fontFamily: 'Inter, sans-serif',
  fontSize: 12,
  cursor: 'pointer',
}

const headerButtonStyle: CSSProperties = {
  border: '1px solid rgba(139,92,246,0.22)',
  background: 'rgba(139,92,246,0.12)',
  color: 'rgba(221,214,254,0.9)',
  borderRadius: 7,
  padding: '6px 9px',
  fontFamily: 'Inter, sans-serif',
  fontSize: 11,
  cursor: 'pointer',
}

const insightButtonStyle: CSSProperties = {
  border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: 8,
  padding: '8px 10px',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontFamily: 'Inter, sans-serif',
  fontSize: 11,
  cursor: 'pointer',
}

const quietButtonStyle: CSSProperties = {
  border: 'none',
  background: 'transparent',
  color: 'rgba(255,255,255,0.38)',
  fontFamily: 'Inter, sans-serif',
  fontSize: 11,
  textAlign: 'left',
  cursor: 'pointer',
  padding: 0,
}

const networkButtonStyle: CSSProperties = {
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: 8,
  background: 'transparent',
  padding: '7px 8px',
  display: 'grid',
  gridTemplateColumns: '1fr auto',
  gap: 10,
  alignItems: 'center',
  fontFamily: 'Inter, sans-serif',
  cursor: 'pointer',
  textAlign: 'left',
}

const cameraButtonStyle: CSSProperties = {
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: 7,
  padding: '7px 8px',
  fontFamily: 'Inter, sans-serif',
  fontSize: 10,
  cursor: 'pointer',
}
