/**
 * Guard: calc engine + calculate tool stay shared across output agents.
 * No DB, no LLM. tsx scripts/audit-shared-calc.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  CALC_OPERATIONS,
  CALCULATE_TOOL,
  CALC_MANDATORY_INSTRUCTION,
  executeCalculateTool,
} from '../lib/calc'

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(`Assertion failed: ${message}`)
}

const ROOT = join(__dirname, '..')

function src(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8')
}

function assertEngine() {
  const pct = CALC_OPERATIONS.percentage_change.run({ from: 100, to: 125 })
  assert(pct === 25, `percentage_change 100→125 got ${pct}`)
  const ratio = CALC_OPERATIONS.ratio.run({ a: 10, b: 4 })
  assert(ratio === 2.5, `ratio 10/4 got ${ratio}`)
  const days = CALC_OPERATIONS.date_diff.run({
    date1: '2026-01-01',
    date2: '2026-01-11',
  })
  assert(days === 10, `date_diff got ${days}`)
}

function assertExecuteTool() {
  const ok = executeCalculateTool({
    operation: 'percentage_change',
    args: { from: 50, to: 75 },
  })
  assert(ok.is_error === false && ok.content === '50', `tool happy path: ${ok.content}`)

  const badOp = executeCalculateTool({ operation: 'sqrt', args: { a: 4 } })
  assert(badOp.is_error === true, 'unknown op must error')

  const div0 = executeCalculateTool({ operation: 'divide', args: { a: 1, b: 0 } })
  assert(div0.is_error === true, 'divide by zero must error')
}

function assertToolSchema() {
  const ops = Object.keys(CALC_OPERATIONS)
  const enumerated = CALCULATE_TOOL.input_schema.properties.operation.enum
  assert(
    JSON.stringify(enumerated) === JSON.stringify(ops),
    'CALCULATE_TOOL enum must match CALC_OPERATIONS keys'
  )
  assert(
    CALC_MANDATORY_INSTRUCTION.includes('calculate tool'),
    'mandatory instruction names the tool'
  )
}

const GENERATION_AGENTS = [
  'app/agents/analyst.ts',
  'app/agents/validator.ts',
  'app/agents/advisor.ts',
  'app/agents/explainer.ts',
  'app/agents/executor.ts',
  'app/agents/developer.ts',
  'app/agents/signal.ts',
  'app/agents/synthesiser.ts',
  'app/agents/meridian.ts',
] as const

function assertAgentsWired() {
  for (const file of GENERATION_AGENTS) {
    const text = src(file)
    assert(
      text.includes("from '@/lib/calc/tool'"),
      `${file} must import from lib/calc/tool`
    )
    assert(
      text.includes('completeWithCalculateTool('),
      `${file} must call completeWithCalculateTool`
    )
  }

  const explorer = src('app/agents/explorer.ts')
  assert(
    explorer.includes("from '@/lib/calc/tool'"),
    'explorer must import shared calculate tool'
  )
  assert(
    explorer.includes('CALCULATE_TOOL') && explorer.includes('executeCalculateTool'),
    'explorer must use shared CALCULATE_TOOL + executeCalculateTool'
  )
  assert(
    !explorer.includes('enum: Object.keys(CALC_OPERATIONS)'),
    'explorer must not redefine CALCULATE_TOOL locally'
  )

  const floor = src('app/agents/explorer-research-floor.ts')
  assert(
    floor.includes('CALC_MANDATORY_INSTRUCTION'),
    'research floor must reuse shared calc instruction'
  )

  const shared = src('lib/agents/capabilities/shared/index.ts')
  assert(
    shared.includes('calculate tool'),
    'shared capability must name the calculate tool'
  )
}

assertEngine()
assertExecuteTool()
assertToolSchema()
assertAgentsWired()
console.log('PASS: shared calc engine + tool wired to output agents + Explorer')
