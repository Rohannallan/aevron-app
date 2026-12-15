import { BUILDING_TOWARD_ELEMENTS } from './constants'

export type BrainSceneNode = {
  id: string
  label: string
  position: [number, number, number]
  labelAnchor: [number, number, number]
}

export type BrainScene = {
  nodes: BrainSceneNode[]
  fieldPositions: Float32Array
  fieldConnections: Float32Array
  shellLines: Float32Array
  haloPositions: Float32Array
}

export const BRAIN_SHAPE_SCALE = { x: 1.44, y: 0.76, z: 1.02 }

const NODE_SHELL_RADIUS = 0.62
const LABEL_OUTSET = 1.08
const FIELD_COUNT = 300
const HALO_COUNT = 90
const CONNECT_RADIUS = 0.28
const MAX_NEIGHBORS = 5
const SHELL_LAT = 12
const SHELL_LON = 20

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function scalePoint(x: number, y: number, z: number): [number, number, number] {
  return [BRAIN_SHAPE_SCALE.x * x, BRAIN_SHAPE_SCALE.y * y, BRAIN_SHAPE_SCALE.z * z]
}

function onBrainShell(theta: number, phi: number, radius: number): [number, number, number] {
  const sinP = Math.sin(phi)
  return scalePoint(radius * sinP * Math.cos(theta), radius * Math.cos(phi), radius * sinP * Math.sin(theta))
}

function outwardAnchor(pos: [number, number, number], factor: number): [number, number, number] {
  const len = Math.hypot(pos[0], pos[1], pos[2]) || 1
  return [(pos[0] / len) * factor, (pos[1] / len) * factor, (pos[2] / len) * factor]
}

function buildFieldPoints(rng: () => number): Float32Array {
  const pts = new Float32Array(FIELD_COUNT * 3)
  for (let i = 0; i < FIELD_COUNT; i++) {
    const u = rng()
    const v = rng()
    const w = rng()
    const theta = 2 * Math.PI * u
    const phi = Math.acos(2 * v - 1)
    const r = Math.cbrt(w) * 0.82
    const [x, y, z] = scalePoint(
      r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi),
      r * Math.sin(phi) * Math.sin(theta)
    )
    pts[i * 3] = x
    pts[i * 3 + 1] = y
    pts[i * 3 + 2] = z
  }
  return pts
}

function buildFieldConnections(fieldPositions: Float32Array): Float32Array {
  const count = fieldPositions.length / 3
  const segments: number[] = []

  for (let i = 0; i < count; i++) {
    const ax = fieldPositions[i * 3]
    const ay = fieldPositions[i * 3 + 1]
    const az = fieldPositions[i * 3 + 2]
    const neighbors: { j: number; d: number }[] = []

    for (let j = i + 1; j < count; j++) {
      const bx = fieldPositions[j * 3]
      const by = fieldPositions[j * 3 + 1]
      const bz = fieldPositions[j * 3 + 2]
      const d = Math.hypot(ax - bx, ay - by, az - bz)
      if (d < CONNECT_RADIUS) neighbors.push({ j, d })
    }

    neighbors.sort((a, b) => a.d - b.d)
    for (let k = 0; k < Math.min(MAX_NEIGHBORS, neighbors.length); k++) {
      const j = neighbors[k].j
      segments.push(ax, ay, az, fieldPositions[j * 3], fieldPositions[j * 3 + 1], fieldPositions[j * 3 + 2])
    }
  }

  return new Float32Array(segments)
}

function buildHaloPoints(rng: () => number): Float32Array {
  const pts = new Float32Array(HALO_COUNT * 3)
  for (let i = 0; i < HALO_COUNT; i++) {
    const u = rng()
    const v = rng()
    const theta = 2 * Math.PI * u
    const phi = Math.acos(2 * v - 1)
    const shell = 0.92 + rng() * 0.32
    const [x, y, z] = scalePoint(
      shell * Math.sin(phi) * Math.cos(theta),
      shell * Math.cos(phi),
      shell * Math.sin(phi) * Math.sin(theta)
    )
    pts[i * 3] = x
    pts[i * 3 + 1] = y
    pts[i * 3 + 2] = z
  }
  return pts
}

function buildShellLines(): Float32Array {
  const segments: number[] = []
  const radius = 0.94

  for (let lat = 0; lat <= SHELL_LAT; lat++) {
    const phi = (lat / SHELL_LAT) * Math.PI
    for (let lon = 0; lon < SHELL_LON; lon++) {
      const theta = (lon / SHELL_LON) * Math.PI * 2
      const theta2 = ((lon + 1) / SHELL_LON) * Math.PI * 2
      const a = onBrainShell(theta, phi, radius)
      const b = onBrainShell(theta2, phi, radius)
      segments.push(...a, ...b)
    }
  }

  for (let lon = 0; lon < SHELL_LON; lon++) {
    const theta = (lon / SHELL_LON) * Math.PI * 2
    for (let lat = 0; lat < SHELL_LAT; lat++) {
      const phi = (lat / SHELL_LAT) * Math.PI
      const phi2 = ((lat + 1) / SHELL_LAT) * Math.PI
      const a = onBrainShell(theta, phi, radius)
      const b = onBrainShell(theta, phi2, radius)
      segments.push(...a, ...b)
    }
  }

  return new Float32Array(segments)
}

export function buildBuildingTowardBrainScene(seed = 17): BrainScene {
  const rng = mulberry32(seed)

  const nodes: BrainSceneNode[] = BUILDING_TOWARD_ELEMENTS.map((label, i) => {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / BUILDING_TOWARD_ELEMENTS.length)
    const theta = (i / BUILDING_TOWARD_ELEMENTS.length) * Math.PI * 2 - Math.PI / 2
    const jitter = 0.018
    const [x, y, z] = onBrainShell(theta, phi, NODE_SHELL_RADIUS)
    const position: [number, number, number] = [
      x + (rng() - 0.5) * jitter,
      y + (rng() - 0.5) * jitter * 0.5,
      z + (rng() - 0.5) * jitter,
    ]
    const shellDist = Math.hypot(position[0], position[1], position[2])
    return {
      id: `n${i}`,
      label,
      position,
      labelAnchor: outwardAnchor(position, shellDist * LABEL_OUTSET),
    }
  })

  const fieldPositions = buildFieldPoints(rng)
  const fieldConnections = buildFieldConnections(fieldPositions)
  const shellLines = buildShellLines()
  const haloPositions = buildHaloPoints(rng)

  return { nodes, fieldPositions, fieldConnections, shellLines, haloPositions }
}

/** Smooth deceleration — apply once per frame, not twice. */
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3)
}

/** Lockstep with HomeNeuralBackgroundCanvas / HomeNeuralBackground3D. */
export const HOME_NEURAL_RGB = {
  nodeSmall: [140, 120, 255],
  nodeMedium: [165, 145, 255],
  nodeLarge: [195, 175, 255],
  lineNear: [150, 130, 250],
  lineFar: [120, 100, 225],
} as const

export function neuralRgba(rgb: readonly [number, number, number], alpha: number) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`
}

/** Normalized RGB for three.js materials. */
export const NEURAL_PALETTE = {
  node: [
    HOME_NEURAL_RGB.nodeLarge[0] / 255,
    HOME_NEURAL_RGB.nodeLarge[1] / 255,
    HOME_NEURAL_RGB.nodeLarge[2] / 255,
  ] as const,
  nodeMedium: [
    HOME_NEURAL_RGB.nodeMedium[0] / 255,
    HOME_NEURAL_RGB.nodeMedium[1] / 255,
    HOME_NEURAL_RGB.nodeMedium[2] / 255,
  ] as const,
  nodeDim: [
    HOME_NEURAL_RGB.nodeSmall[0] / 255,
    HOME_NEURAL_RGB.nodeSmall[1] / 255,
    HOME_NEURAL_RGB.nodeSmall[2] / 255,
  ] as const,
  filament: [
    HOME_NEURAL_RGB.lineNear[0] / 255,
    HOME_NEURAL_RGB.lineNear[1] / 255,
    HOME_NEURAL_RGB.lineNear[2] / 255,
  ] as const,
  shell: [
    HOME_NEURAL_RGB.lineFar[0] / 255,
    HOME_NEURAL_RGB.lineFar[1] / 255,
    HOME_NEURAL_RGB.lineFar[2] / 255,
  ] as const,
}
