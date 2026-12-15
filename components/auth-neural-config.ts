/** Viewport breakpoint for softer auth-page neural fields on iOS/Android. */
const MOBILE_BREAKPOINT_PX = 768

export type AuthNeuralFieldConfig = {
  nodeCount: number
  cols: number
  rows: number
  connectionThreshold: number
  nodeOpacity: number
  lineOpacity: number
  layerOpacity: number
  /** Scales focus-input flicker so mobile forms stay readable. */
  focusIntensityScale: number
}

const DESKTOP_LOGIN: AuthNeuralFieldConfig = {
  nodeCount: 190,
  cols: 19,
  rows: 10,
  connectionThreshold: 240,
  nodeOpacity: 1,
  lineOpacity: 1,
  layerOpacity: 1,
  focusIntensityScale: 1,
}

/** Fewer nodes, dimmer lines, gentler focus pulse — desktop login unchanged. */
const MOBILE_LOGIN: AuthNeuralFieldConfig = {
  nodeCount: 68,
  cols: 15,
  rows: 5,
  connectionThreshold: 165,
  nodeOpacity: 0.62,
  lineOpacity: 0.55,
  layerOpacity: 0.72,
  focusIntensityScale: 0.55,
}

/** Quieter field for onboarding welcome — visible on full-screen, calmer than login. */
const DESKTOP_ONBOARDING: AuthNeuralFieldConfig = {
  nodeCount: 88,
  cols: 12,
  rows: 7,
  connectionThreshold: 168,
  nodeOpacity: 0.65,
  lineOpacity: 0.48,
  layerOpacity: 0.72,
  focusIntensityScale: 0.5,
}

const MOBILE_ONBOARDING: AuthNeuralFieldConfig = {
  nodeCount: 36,
  cols: 10,
  rows: 4,
  connectionThreshold: 118,
  nodeOpacity: 0.48,
  lineOpacity: 0.36,
  layerOpacity: 0.58,
  focusIntensityScale: 0.42,
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false
  return window.innerWidth < MOBILE_BREAKPOINT_PX
}

/** Resolved once at mount from viewport width; login/signup only. */
export function getAuthNeuralFieldConfig(): AuthNeuralFieldConfig {
  if (typeof window === 'undefined') return DESKTOP_LOGIN
  return isMobileViewport() ? MOBILE_LOGIN : DESKTOP_LOGIN
}

/** Onboarding welcome — sparser than login. */
export function getOnboardingNeuralFieldConfig(): AuthNeuralFieldConfig {
  if (typeof window === 'undefined') return DESKTOP_ONBOARDING
  return isMobileViewport() ? MOBILE_ONBOARDING : DESKTOP_ONBOARDING
}

/** Split capture screens — light neural field behind graph + copy. */
const DESKTOP_CAPTURE: AuthNeuralFieldConfig = {
  nodeCount: 72,
  cols: 12,
  rows: 7,
  connectionThreshold: 162,
  nodeOpacity: 0.54,
  lineOpacity: 0.38,
  layerOpacity: 0.65,
  focusIntensityScale: 0.4,
}

const MOBILE_CAPTURE: AuthNeuralFieldConfig = {
  nodeCount: 34,
  cols: 9,
  rows: 4,
  connectionThreshold: 115,
  nodeOpacity: 0.42,
  lineOpacity: 0.3,
  layerOpacity: 0.54,
  focusIntensityScale: 0.3,
}

export function getOnboardingCaptureNeuralFieldConfig(): AuthNeuralFieldConfig {
  if (typeof window === 'undefined') return DESKTOP_CAPTURE
  return isMobileViewport() ? MOBILE_CAPTURE : DESKTOP_CAPTURE
}
