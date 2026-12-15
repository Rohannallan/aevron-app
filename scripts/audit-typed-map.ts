/**
 * Typed map — typed labels, grounded vs implied, inspector without discovery copy.
 *
 *   npx tsx scripts/audit-typed-map.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  connectionCaption,
  connectionWhyLine,
  evidenceKind,
  relationshipGloss,
  relationshipLabel,
} from '../lib/claims'
import { computeBaseEdgeStyle } from '../app/(main)/graph/_components/graph-edge-style'
import type { EdgeStyleContext } from '../app/(main)/graph/_components/graph-edge-style'
import type { RenderEdge } from '../app/(main)/graph/_components/graph-types'

type Case = { name: string; pass: boolean }

const cases: Case[] = []

function check(name: string, pass: boolean) {
  cases.push({ name, pass })
  if (!pass) console.error(`FAIL  ${name}`)
  else console.log(`ok    ${name}`)
}

function file(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf8')
}

const STYLE_CTX: EdgeStyleContext = {
  selectedNodeId: null,
  selectedNodeColor: null,
  contradictionNodeIds: new Set(),
  contraFilter: false,
  evidenceFilter: 'all',
  evidenceNodeIds: new Set(),
  hoveredEdgeKey: null,
  hasHighlight: false,
  highlightT: 0,
  highlightedIds: new Set(),
  discoveryT: 1,
  bridgePulse: 0,
  bridgeEdgeKey: null,
  edgeRevealT: () => 1,
  focusedNodeIds: new Set(),
}

function renderEdge(partial: Partial<RenderEdge>): RenderEdge {
  return {
    key: 'e1',
    originalId: 'e1',
    source: 'a',
    target: 'b',
    strength_score: 0.5,
    contradiction: false,
    relationship_type: null,
    curvature: 0.15,
    rerouted: false,
    strengthTier: 'medium',
    source_thread_id: null,
    target_thread_id: null,
    ...partial,
  }
}

check(
  'similar is implied',
  evidenceKind({ relationship_type: 'similar' }) === 'implied'
)
check(
  'untyped is implied',
  evidenceKind({ relationship_type: null }) === 'implied'
)
check(
  'supports is grounded',
  evidenceKind({ relationship_type: 'supports' }) === 'grounded'
)
check(
  'contradiction is grounded even if similar',
  evidenceKind({ relationship_type: 'similar', contradiction: true }) ===
    'grounded'
)
check(
  'family is grounded',
  evidenceKind({ relationship_type: 'parent-child' }) === 'grounded'
)
check('similar caption is implied', connectionCaption({ relationship_type: 'similar' }) === 'implied')
check('empty type caption is implied', relationshipLabel(null) === 'implied')
check(
  'implied gloss names proximity',
  relationshipGloss('similar').includes('not a typed relation')
)
check(
  'sibling gloss names same parent',
  relationshipGloss('sibling').includes('same parent')
)
check(
  'why line keeps the type word',
  connectionWhyLine({ relationship_type: 'similar' }).startsWith('implied —')
)

const similarStyle = computeBaseEdgeStyle(
  renderEdge({ relationship_type: 'similar' }),
  '#8b5cf6',
  false,
  STYLE_CTX
)
const supportsStyle = computeBaseEdgeStyle(
  renderEdge({ relationship_type: 'supports' }),
  '#8b5cf6',
  false,
  STYLE_CTX
)
check('similar edge is dashed', similarStyle.dashed)
check('typed edge is solid', !supportsStyle.dashed)

const overlay = file('app/(main)/graph/_components/GraphOverlayCanvas.tsx')
check('overlay draws type labels on hover/inspect', overlay.includes('drawEdgeTypeLabel'))
check('node labels stay 4 words', overlay.includes('truncateWords(attrs.label, 4)'))
check('type labels are not at rest', overlay.includes('Type labels on hover / inspect only'))

const graph = file('app/(main)/graph/_components/KnowledgeGraph.tsx')
check('inspector does not wait for Aevron to find', !graph.includes('wait for Aevron to find'))
check('inspector does not say Aevron will explain', !graph.includes('Aevron will explain'))
check('inspector glosses implied and sibling', graph.includes('relationshipGloss'))
check('map panel does not say contradictions found', !graph.includes('contradictions found'))
check('legend names implied', graph.includes('Implied'))

const topBar = file('components/GraphTopBarControls.tsx')
check('All filter control', topBar.includes("id: 'all'"))
check('Grounded filter control', topBar.includes("id: 'grounded'"))
check('Implied filter control', topBar.includes("id: 'implied'"))

const failed = cases.filter(c => !c.pass)
if (failed.length > 0) {
  console.error(`\n${failed.length}/${cases.length} failed`)
  process.exit(1)
}
console.log(`\n${cases.length}/${cases.length} passed`)
