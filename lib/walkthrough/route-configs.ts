export type WalkthroughPlacement = 'top' | 'bottom' | 'right'

export type WalkthroughStep = {
  target: string
  title: string
  copy: string
  placement: WalkthroughPlacement
}

export type WalkthroughRouteId =
  | 'dashboard'
  | 'graph'
  | 'synthesis'
  | 'exploration'

export type WalkthroughPersistField =
  | 'has_seen_dashboard_walkthrough'
  | 'has_seen_graph_walkthrough'
  | 'has_seen_synthesis_walkthrough'
  | 'has_seen_exploration_walkthrough'

export type RouteWalkthroughDefinition = {
  id: WalkthroughRouteId
  persistField: WalkthroughPersistField
  match: (pathname: string) => boolean
  showLiveOverlay: boolean
  showCaptureStep: boolean
  requiredTargets: string[]
  steps: WalkthroughStep[]
  /** Wait for global store bootstrap before starting. */
  requiresStoreReady?: boolean
  /** Skip until the user has at least one idea in the graph. */
  requiresIdeas?: boolean
  /** Skip until at least one completed synthesis exists. */
  requiresSyntheses?: boolean
}

export const DASHBOARD_WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    target: '[data-walkthrough="developed-idea"]',
    title: 'Threads keep thoughts together',
    copy:
      'Related thoughts live on one arc. Open a thread to see where it stands and what it still holds.',
    placement: 'bottom',
  },
  {
    target: '[data-walkthrough="all-thoughts"]',
    title: 'Your thought library',
    copy:
      'Every thought you capture lives here — already linked into your graph, searchable, and ready to grow.',
    placement: 'bottom',
  },
  {
    target: '[data-walkthrough="nav-graph"]',
    title: 'Map',
    copy:
      'A corpus map of what you captured — layout, not a new thought. Hover or select to read labels. Typed links are grounded; the rest are implied.',
    placement: 'right',
  },
  {
    target: '[data-walkthrough="nav-synthesis"]',
    title: 'Synthesis',
    copy:
      'When two or more of your captures entail something you did not write, Synthesis shows that thought — keep it or kill it.',
    placement: 'right',
  },
  {
    target: '[data-walkthrough="nav-explorer"]',
    title: 'Explorer',
    copy:
      'Explorer takes any thought further — you and Aevron thinking together, using everything already in your graph.',
    placement: 'right',
  },
]

export const GRAPH_WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    target: '[data-walkthrough="graph-canvas"]',
    title: 'Your corpus map',
    copy:
      'Every capture lives here as a node. Pan, zoom, click to inspect. Lines are structure — typed or implied — not the announcement of a new thought.',
    placement: 'bottom',
  },
  {
    target: '[data-walkthrough="graph-search"]',
    title: 'Search the map',
    copy:
      'Find any capture instantly. Matching nodes highlight so you can jump to what matters.',
    placement: 'bottom',
  },
  {
    target: '[data-walkthrough="graph-insights"]',
    title: 'Inspect the map',
    copy:
      'Open Insights for contradictions, bridges, weak links, and clusters — structure on the map, not a discovery caption.',
    placement: 'bottom',
  },
]

export const SYNTHESIS_WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    target: '[data-walkthrough="synthesis-hero"]',
    title: 'What follows',
    copy:
      'Synthesis looks across your captures and names a thought you did not write — something two or more of them entail. That is the claim to keep or kill.',
    placement: 'bottom',
  },
  {
    target: '[data-walkthrough="synthesis-pattern"]',
    title: 'A thought you can kill',
    copy:
      'Each one stands on your captures. Keep it and it can become the live claim on its thread. Kill it and it will not come back.',
    placement: 'bottom',
  },
  {
    target: '[data-walkthrough="synthesis-feedback"]',
    title: 'Which thoughts survive',
    copy:
      'Keep or kill. Aevron learns which claims survive — not how to write more like a rejected caption.',
    placement: 'bottom',
  },
]

export const EXPLORATION_WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    target: '[data-walkthrough="explorer-capture"]',
    title: 'Start from any thought',
    copy:
      'Drop a thought, question, or tension here. Explorer picks it up and thinks with you — using everything already in your graph.',
    placement: 'bottom',
  },
  {
    target: '[data-walkthrough="explorer-top-ideas"]',
    title: 'Thoughts ready to explore',
    copy:
      'These are live ideas from your graph — already connected and ready to go deeper. Pick one or start fresh above.',
    placement: 'bottom',
  },
]

export const ROUTE_WALKTHROUGHS: RouteWalkthroughDefinition[] = [
  {
    id: 'dashboard',
    persistField: 'has_seen_dashboard_walkthrough',
    match: pathname =>
      pathname === '/dashboard' || pathname.startsWith('/dashboard/'),
    showLiveOverlay: true,
    showCaptureStep: true,
    requiredTargets: ['[data-walkthrough="all-thoughts"]'],
    steps: DASHBOARD_WALKTHROUGH_STEPS,
  },
  {
    id: 'graph',
    persistField: 'has_seen_graph_walkthrough',
    match: pathname => pathname === '/graph' || pathname.startsWith('/graph/'),
    showLiveOverlay: false,
    showCaptureStep: false,
    requiredTargets: ['[data-walkthrough="graph-canvas"]'],
    steps: GRAPH_WALKTHROUGH_STEPS,
  },
  {
    id: 'synthesis',
    persistField: 'has_seen_synthesis_walkthrough',
    match: pathname =>
      pathname === '/synthesis' || pathname.startsWith('/synthesis/'),
    showLiveOverlay: false,
    showCaptureStep: false,
    requiredTargets: ['[data-walkthrough="synthesis-hero"]'],
    steps: SYNTHESIS_WALKTHROUGH_STEPS,
  },
  {
    id: 'exploration',
    persistField: 'has_seen_exploration_walkthrough',
    match: pathname => pathname === '/exploration',
    showLiveOverlay: false,
    showCaptureStep: false,
    requiredTargets: ['[data-walkthrough="explorer-capture"]'],
    steps: EXPLORATION_WALKTHROUGH_STEPS,
  },
]

export function resolveWalkthroughRoute(
  pathname: string
): RouteWalkthroughDefinition | null {
  return ROUTE_WALKTHROUGHS.find(route => route.match(pathname)) ?? null
}
