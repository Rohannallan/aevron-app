/** User-facing Explorer copy — Aevron-native, not generic AI SaaS language. */

export const explorerCopy = {
  panelTitle: 'Context surfacing',
  panelIdle: '',
  panelTracing: 'Tracing your graph…',
  panelSurfacing: 'Surfacing context…',
  panelActive(count: number) {
    return `${count} thread${count === 1 ? '' : 's'} surfaced`
  },
  panelEmpty: 'Nothing from this conversation to show yet.',
  panelHoverLabel: 'From your graph',

  reasoningPath: 'Reasoning Path',

  contextRitualTitle: 'Assembling context',
  contextSteps: [
    'Waking your graph',
    'Surfacing memories',
    'Tracing connections',
    'Reading patterns',
  ] as const,

  sessionWaking: 'Waking your graph',
  sessionReady: 'Your graph is loaded.',
  sessionReadySub: 'AEVRON is ready. Take this anywhere.',

  searchPlaceholder: 'Search explorations…',
  searchLoading: 'Searching…',
  searchEmpty: 'No explorations found',
  searchTurns(count: number) {
    return `${count} exchange${count === 1 ? '' : 's'}`
  },

  readThread: 'Read thread',
  memoryTooltip: 'Memory surfaced',
} as const
