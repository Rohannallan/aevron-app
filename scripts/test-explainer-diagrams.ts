import { config } from 'dotenv'
config({ path: '.env.local' })

import { previewExplainerConcept } from '../app/agents/explainer'

const TEST_CASES = [
  {
    name: 'MCP topology (structural)',
    concept:
      'MCP Model Context Protocol topology — how the host, client, and MCP server interact with bidirectional request/response',
    expect: (mermaidSrc: string) => {
      const issues: string[] = []
      if (!/subgraph/i.test(mermaidSrc)) issues.push('missing subgraph containment')
      if (!/<-->|-\.->|-->>/.test(mermaidSrc)) {
        issues.push('missing bidirectional or return-style arrow')
      }
      return issues
    },
  },
  {
    name: 'Evaluation pipeline (iterative)',
    concept:
      'LLM evaluation pipeline with score thresholding, regression detection, and retry when scores fall below 0.5',
    expect: (mermaidSrc: string) => {
      const issues: string[] = []
      if (!/\{[^}]+\}/.test(mermaidSrc)) issues.push('missing decision diamond')
      if (!/-->\|[^|]+\|/.test(mermaidSrc)) issues.push('missing labeled branch')
      if (!/(retry|no|fail|regression|below)/i.test(mermaidSrc)) {
        issues.push('missing negative/failure branch')
      }
      const nodeIds = [...mermaidSrc.matchAll(/\b([A-Za-z][\w]*)\s*(?:\[|\{|\()/g)].map((m) => m[1])
      const hasLoop = nodeIds.some((id) => new RegExp(`${id}\\s*-->`).test(mermaidSrc) && new RegExp(`-->\\s*${id}\\b`).test(mermaidSrc))
      if (!hasLoop) issues.push('missing feedback loop')
      return issues
    },
  },
  {
    name: 'Async lifecycle (temporal)',
    concept:
      'Async agent lifecycle from client request through processing to callback response, including failure handling',
    expect: (mermaidSrc: string) => {
      const issues: string[] = []
      if (!/sequenceDiagram/i.test(mermaidSrc)) issues.push('not a sequence diagram')
      if (!/-->>/.test(mermaidSrc)) issues.push('missing dashed return arrows')
      if (!/->>/.test(mermaidSrc)) issues.push('missing solid trigger arrows')
      return issues
    },
  },
  {
    name: 'MCP primitives (hierarchy)',
    concept:
      'MCP primitives hierarchy — how tools, resources, and prompts relate and nest under a server',
    expect: (mermaidSrc: string) => {
      const issues: string[] = []
      if (!/subgraph|graph|flowchart/i.test(mermaidSrc)) issues.push('missing structural diagram type')
      if (!/(tool|resource|prompt|server)/i.test(mermaidSrc)) {
        issues.push('missing primitive labels')
      }
      return issues
    },
  },
] as const

function validateMermaidStructure(mermaidSrc: string): string | null {
  const trimmed = mermaidSrc.trim()
  if (!trimmed) return 'empty mermaid source'
  const validStart = /^(flowchart|graph|sequenceDiagram)\b/i.test(trimmed)
  if (!validStart) return 'must start with flowchart, graph, or sequenceDiagram'
  return null
}

async function run() {
  let failures = 0

  for (const testCase of TEST_CASES) {
    console.log(`\n━━━ ${testCase.name} ━━━`)
    console.log(`Concept: ${testCase.concept}`)

    const output = await previewExplainerConcept(testCase.concept)
    if (!output) {
      console.error('FAIL: explainer returned null / parse failed')
      failures++
      continue
    }

    if (!output.diagram?.mermaid) {
      console.error('FAIL: no diagram generated')
      failures++
      continue
    }

    const { type, mermaid: mermaidSrc, caption } = output.diagram
    console.log(`Type: ${type}`)
    console.log(`Caption: ${caption}`)
    console.log('Mermaid:\n', mermaidSrc)

    const syntaxError = validateMermaidStructure(mermaidSrc)
    if (syntaxError) {
      console.error(`FAIL: invalid mermaid syntax — ${syntaxError}`)
      failures++
      continue
    }

    const issues = testCase.expect(mermaidSrc)
    if (issues.length > 0) {
      console.error(`FAIL: ${issues.join('; ')}`)
      failures++
      continue
    }

    console.log('PASS')
  }

  console.log(`\n━━━ SUMMARY ━━━`)
  console.log(`${TEST_CASES.length - failures}/${TEST_CASES.length} passed`)

  if (failures > 0) process.exit(1)
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
