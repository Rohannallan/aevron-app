/** Viewport breakpoint for lighter mobile ambient field density. */
const MOBILE_BREAKPOINT_PX = 768

export type HomeNeuralFieldConfig = {
  nodeCount: number
  cols: number
  rows: number
  connectionThreshold: number
}

export type HomeNeuralVisualConfig = {
  layerOpacity2d: number
  layerOpacity3d: number
  edgeAlphaNear: number
  edgeAlphaFar: number
  nodeAlphaSmall: number
  nodeAlphaMedium: number
  nodeAlphaLarge: number
  alphaBoost: number
}

const DESKTOP_FIELD: HomeNeuralFieldConfig = {
  nodeCount: 190,
  cols: 19,
  rows: 10,
  connectionThreshold: 240,
}

const MOBILE_FIELD: HomeNeuralFieldConfig = {
  nodeCount: 68,
  cols: 15,
  rows: 5,
  connectionThreshold: 165,
}

const DESKTOP_VISUAL: HomeNeuralVisualConfig = {
  layerOpacity2d: 0.75,
  layerOpacity3d: 0.92,
  edgeAlphaNear: 0.28,
  edgeAlphaFar: 0.13,
  nodeAlphaSmall: 0.42,
  nodeAlphaMedium: 0.5,
  nodeAlphaLarge: 0.58,
  alphaBoost: 1.3,
}

/** Softer field on small screens so marketing copy stays legible on iOS/Android. */
const MOBILE_VISUAL: HomeNeuralVisualConfig = {
  layerOpacity2d: 0.58,
  layerOpacity3d: 0.68,
  edgeAlphaNear: 0.21,
  edgeAlphaFar: 0.095,
  nodeAlphaSmall: 0.33,
  nodeAlphaMedium: 0.39,
  nodeAlphaLarge: 0.45,
  alphaBoost: 1.05,
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false
  return window.innerWidth < MOBILE_BREAKPOINT_PX
}

/** Resolved once at component mount from the current viewport width. */
export function getHomeNeuralFieldConfig(): HomeNeuralFieldConfig {
  if (typeof window === 'undefined') return DESKTOP_FIELD
  return isMobileViewport() ? MOBILE_FIELD : DESKTOP_FIELD
}

/** Layer opacity and per-element alpha — mobile values are dimmer than desktop. */
export function getHomeNeuralVisualConfig(): HomeNeuralVisualConfig {
  if (typeof window === 'undefined') return DESKTOP_VISUAL
  return isMobileViewport() ? MOBILE_VISUAL : DESKTOP_VISUAL
}
