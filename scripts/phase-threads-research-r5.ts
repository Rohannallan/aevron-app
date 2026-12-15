/**
 * Phase R5 — agent integration (injection format + anchor question; no Anthropic).
 *
 *   THREADS_RESEARCH_MODEL_V1=1 npx tsx scripts/phase-threads-research-r5.ts
 */
import { formatThreadCapturePacketInjection } from '../lib/threads/agent-context'
import {
  formatThreadResearchInjection,
  threadAnchorQuestion,
} from '../lib/threads/research-injection'
import { isThreadsResearchModelEnabled } from '../lib/threads/research-flags'
import type { ThreadActivityEntry, ThreadCapturePacket } from '../lib/threads/types'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function main() {
  process.env.THREADS_RESEARCH_MODEL_V1 = '1'
  process.env.THREADS_RESEARCH_LLM_ENABLED = '0'

  assert(isThreadsResearchModelEnabled(), 'research model flag should be on')

  const block = formatThreadResearchInjection({
    title: 'SaaS comps',
    working_question: 'Are 8–10x ARR comps still valid?',
    working_conjectures: ['Growth rate matters more than margin at Series B'],
    open_subproblems: ['Which analyst metric moves in the Bizwit demo?'],
    pending_entailed_c_count: 2,
  })

  assert(block.includes('THREAD: SaaS comps'), 'thread title line')
  assert(block.includes('WORKING QUESTION: Are 8–10x ARR comps still valid?'), 'wq line')
  assert(block.includes('WORKING CONJECTURES:'), 'conjectures header')
  assert(block.includes('- Growth rate matters more than margin at Series B'), 'conjecture bullet')
  assert(block.includes('OPEN SUBPROBLEMS:'), 'subproblems header')
  assert(block.includes('- Which analyst metric moves in the Bizwit demo?'), 'subproblem bullet')
  assert(block.includes('PENDING ENTAILED C: 2'), 'pending count only')
  assert(!block.includes('pending claim text'), 'must not leak entailed C prose')

  const empty = formatThreadResearchInjection({
    title: 'Empty arc',
    working_question: null,
    working_conjectures: [],
    open_subproblems: [],
    pending_entailed_c_count: 0,
  })
  assert(empty.includes('WORKING QUESTION: (none)'), 'none placeholder for wq')
  assert(empty.includes('WORKING CONJECTURES:\nnone'), 'none conjectures')
  assert(empty.includes('OPEN SUBPROBLEMS:\nnone'), 'none subproblems')

  const entry: ThreadActivityEntry = {
    thread_id: 't1',
    title: 'Arc',
    live_question: 'Legacy live claim',
    working_question: 'Research working question',
    capture_count: 1,
    status: 'active',
    priority: null,
    target_date: null,
    declared: false,
    last_activity_at: new Date().toISOString(),
    synthesis_updated_at: null,
  }
  assert(
    threadAnchorQuestion(entry) === 'Research working question',
    'anchor prefers working_question when flag on'
  )

  const packet: ThreadCapturePacket = {
    capture_text: 'New capture',
    thread_id: 't1',
    thread_position: 3,
    thread_title: 'SaaS comps',
    prior_open_tensions: ['should be hidden'],
    thread_direction: 'forward_move',
    live_question: 'Legacy',
    working_question: 'Are comps valid?',
    open_subproblems: ['Metric gap'],
    working_conjectures_summary: ['Hypothesis A'],
    pending_entailed_c_count: 1,
  }
  const injection = formatThreadCapturePacketInjection(packet)
  assert(injection.includes('WORKING QUESTION: Are comps valid?'), 'packet uses research block')
  assert(injection.includes('OPEN SUBPROBLEMS:'), 'packet subproblems')
  assert(!injection.includes('prior_open_tensions'), 'legacy tensions omitted')
  assert(!injection.includes('should be hidden'), 'prior tensions not injected')

  console.log('[phase-threads-research-r5] ok — injection format + anchor question')
}

main()
