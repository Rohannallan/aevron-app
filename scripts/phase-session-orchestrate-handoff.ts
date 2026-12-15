/**
 * Unit checks for Explorer session → orchestrator handoff helpers.
 * Run: npx tsx scripts/phase-session-orchestrate-handoff.ts
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  buildOrchestrateCaptureMetaFromSession,
  buildSessionContextFromMessages,
} from '../lib/capture/session-orchestrate-context'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

const messages = [
  {
    role: 'user',
    content: 'Can you validate whether this hypothesis is worth pursuing?',
    turn_number: 1,
    matching_agent: null,
  },
  {
    role: 'assistant',
    content: 'Let us stress-test the claim against your prior notes.',
    turn_number: 1,
    matching_agent: 'validator',
  },
]

const meta = buildOrchestrateCaptureMetaFromSession(messages)
assert(meta.requiresValidation === true, 'validator stamp + user ask should require validation')
assert(meta.requiresRecommendation === false, 'validation should suppress default recommendation')

const ctx = buildSessionContextFromMessages(messages)
assert(typeof ctx === 'string' && ctx.includes('EXPLORER SESSION CONTEXT'), 'session context wrapper')
assert(ctx.includes('stress-test'), 'session context includes assistant reply')

const emptyMeta = buildOrchestrateCaptureMetaFromSession([])
assert(emptyMeta.requiresRecommendation === true, 'empty session defaults to recommendation')

const validatorSrc = readFileSync(resolve('app/agents/validator.ts'), 'utf8')
assert(
  validatorSrc.includes('sessionContextSegment(options)'),
  'validator must inject Explorer session context'
)

console.log('PASS phase-session-orchestrate-handoff')
