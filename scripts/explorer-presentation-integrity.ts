import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { parseToThinkerText, parseScoredImportCandidates } from '../app/agents/importer'
import { normalizeMathDelimiters } from '../lib/exploration/math-markdown'
import { buildGraph } from '../app/(main)/graph/_components/graph-data-adapter'
import { deterministicNodePosition, reconcileGraphData } from '../app/(main)/graph/_components/graph-reconciliation'
import type { GraphRuntime, IdeaProp, EdgeProp } from '../app/(main)/graph/_components/graph-types'
import { TurnStreamDecoder, encodeTurnStreamMetaLine, encodeTurnStreamStatusLine, TURN_KEEPALIVE_LINE } from '../lib/exploration/turn-stream'
import { findRecoverableResponse } from '../lib/exploration/response-recovery'
import { InquiryLedgerView } from '../app/exploration/[sessionId]/_components/InquiryLedgerPanel'
import TurnDetails from '../app/exploration/[sessionId]/_components/TurnDetails'
import { buildInquirySnapshot } from '../lib/exploration/inquiry-snapshot'

export function testPresentationIntegrity() {
  const emptyLedger = renderToStaticMarkup(createElement(InquiryLedgerView, {
    snapshot: buildInquirySnapshot(null), refreshing: true,
  }))
  assert.ok(emptyLedger.includes('No open issues recorded.'))
  assert.ok(emptyLedger.includes('last saved state'))
  assert.ok(emptyLedger.includes('your chat stays open'))
  const failedLedger = renderToStaticMarkup(createElement(InquiryLedgerView, {
    snapshot: buildInquirySnapshot(null), refreshFailed: true,
  }))
  assert.ok(failedLedger.includes('Could not refresh inquiry state'))
  const unattributed = renderToStaticMarkup(createElement(InquiryLedgerView, {
    snapshot: { focus: null, conclusions: [], active: [{
      id: 't1', summary: 'Local uniqueness versus global multiplicity',
      premise_a: 'every solution is unique', premise_b: 'two distinct solutions exist',
      shared_scope: 'same problem', decision_relevance: 'whether uniqueness holds',
      status: 'active', introduced_at_turn: 1, updated_at_turn: 1, resolution_note: null,
    }], proposed: [], closed: [] },
  }))
  assert.ok(unattributed.includes('Source attribution unavailable'))
  const attributed = renderToStaticMarkup(createElement(InquiryLedgerView, {
    snapshot: { focus: null, conclusions: [], active: [{
      id: 't1', summary: 'Local uniqueness versus global multiplicity',
      premise_a: 'every solution is unique', premise_b: 'two distinct solutions exist',
      shared_scope: 'same problem', decision_relevance: 'whether uniqueness holds',
      status: 'active', introduced_at_turn: 1, updated_at_turn: 1, resolution_note: null,
      evidence: [{ sourceType: 'session_message', sourceId: 'session:1:user', authorRole: 'user',
        stance: 'asserted', quote: 'every solution is unique', contentHash: 'abc', locator: {} }],
    }], proposed: [], closed: [] },
  }))
  assert.ok(attributed.includes('user'))
  assert.ok(attributed.includes('every solution is unique'))
  assert.ok(!attributed.includes('Source attribution unavailable'))
  const details = renderToStaticMarkup(createElement(TurnDetails, {
    sessionId: 'session', messageId: '10000000-0000-0000-0000-000000000001',
  }))
  assert.ok(details.includes('Response details'))
  assert.ok(!details.includes('system prompt'))
  const attempt = { assistantMessageId: 'new-response', turnNumber: 20 }
  const meta = { v: 1 as const, turnNumber: 20, ideas: [], signals: [] }
  const status = { v: 1 as const, label: 'Writing your response…', attempt }
  const wire = encodeTurnStreamMetaLine(meta) + encodeTurnStreamStatusLine(status) + 'First paragraph.\n' + TURN_KEEPALIVE_LINE + 'Second paragraph.'
  for (let split = 0; split <= wire.length; split++) {
    const frames = new TurnStreamDecoder()
    const first = frames.push(wire.slice(0, split))
    const second = frames.push(wire.slice(split))
    assert.equal(first.text + second.text + frames.finish(), 'First paragraph.\nSecond paragraph.')
    assert.deepEqual([...first.statuses, ...second.statuses], [status])
    assert.deepEqual([...first.metas, ...second.metas], [meta])
  }
  const bytewise = new TurnStreamDecoder()
  assert.equal([...wire].map((char) => bytewise.push(char).text).join('') + bytewise.finish(), 'First paragraph.\nSecond paragraph.')
  const truncated = new TurnStreamDecoder()
  assert.equal(truncated.push('Visible. @@AEVRON_STAT').text + truncated.finish(), 'Visible. ')
  const committed = { v: 1 as const, label: 'Ready.', step: 'committed' as const }
  assert.deepEqual(new TurnStreamDecoder().push(encodeTurnStreamStatusLine(committed)).statuses, [committed])
  const oldResponse = { id: 'old-response', turnNumber: 19, role: 'assistant' as const, content: 'Old answer.', streamStatus: 'complete' }
  assert.equal(findRecoverableResponse([oldResponse], attempt), null)
  assert.equal(findRecoverableResponse([{ ...oldResponse, turnNumber: 20 }], attempt), null, 'a replaced response at the same turn is not this attempt')
  assert.equal(findRecoverableResponse([{ ...oldResponse, id: attempt.assistantMessageId, turnNumber: 20, streamStatus: 'streaming' }], attempt), null)
  const recovered = { ...oldResponse, id: attempt.assistantMessageId, turnNumber: 20, content: 'The new answer.' }
  assert.deepEqual(findRecoverableResponse([oldResponse, recovered], attempt), recovered)
  const math = String.raw`For \(x^2\), prove:
\[\int_0^1 x^2\,dx = \frac{1}{3}\]
Prices are $100 and $200.`
  const normalized = normalizeMathDelimiters(math)
  assert.ok(normalized.includes('$$x^2$$'))
  const html = renderToStaticMarkup(createElement(ReactMarkdown, {
    remarkPlugins: [[remarkMath, { singleDollarTextMath: false }]],
    rehypePlugins: [[rehypeKatex, { trust: false, throwOnError: false }]],
  }, normalized))
  assert.ok(html.includes('katex-display'))
  assert.ok(!html.includes('katex-error'))
  assert.ok(html.includes('Prices are $100 and $200.'))
  for (const code of ['`\\(not math\\)`', '```tex\n\\[not math\\]\n```', '~~~\n\\(not math\\)\n~~~', '```\n\\(unfinished code\\)']) {
    assert.equal(normalizeMathDelimiters(code), code)
  }
  assert.equal(normalizeMathDelimiters('An unfinished \\(x^2'), 'An unfinished \\(x^2')

  const node = (parent: string | null, role: string, text: string, time: number) => ({
    parent, message: { author: { role }, content: { parts: [text] }, create_time: time },
  })
  const exported = { title: 'Boundary conditions', current_node: 'chosen', mapping: {
    rejected: node('question', 'assistant', 'Sibling branch: all solutions are unique.', 2),
    chosen: node('correction', 'assistant', 'Different boundary conditions resolve this.', 4),
    correction: node('question', 'user', 'These have different boundary conditions.', 3),
    question: node(null, 'user', 'Are the solutions unique?', 1),
  } }
  const transcript = parseToThinkerText(JSON.stringify(exported), 'chatgpt_json')
  assert.ok(!transcript.includes('Sibling branch'))
  assert.ok(transcript.indexOf('Are the solutions unique?') < transcript.indexOf('These have different'))
  assert.ok(transcript.includes('[assistant; node="chosen"'))
  assert.ok(transcript.includes('[user; node="correction"'))
  const unknownBranch = parseToThinkerText(JSON.stringify({ ...exported, current_node: null }), 'chatgpt_json')
  assert.ok(unknownBranch.includes('branch selection unknown'))
  assert.ok(unknownBranch.includes('parent="question"'))
  const claude = parseToThinkerText(JSON.stringify({ name: 'Proof review', chat_messages: [
    { sender: 'human', text: 'No.' }, { sender: 'assistant', text: 'Agreed.' },
  ] }), 'claude_json')
  assert.ok(claude.includes('[user]\nNo.'))
  assert.ok(claude.includes('[assistant]\nAgreed.'))
  assert.equal(parseToThinkerText('Quoted source is not my belief.', 'plain_text'), 'Quoted source is not my belief.')
  const attributedIdea = 'The assistant suggested uniqueness; the user rejected it because boundary conditions differ.'
  const scored = parseScoredImportCandidates({ scored: [
    { idea_index: 1, raw_content: 'The user believes uniqueness.', potential_bucket: 'high', suggested_agent_type: 'validator' },
    { idea_index: 1 }, { idea_index: 9 }, null,
  ] }, [attributedIdea])
  assert.equal(scored.length, 1)
  assert.equal(scored[0].raw_content, attributedIdea)

  const idea = (id: string): IdeaProp => ({ id, raw_content: id, status: 'active', themes: [],
    contradiction_flag: false, created_at: '2026-09-12', last_agent_run: null, user_id: 'user' })
  const edge = (source: string, target: string): EdgeProp => ({ id: 'edge', source_idea_id: source,
    target_idea_id: target, strength_score: 0.8, contradiction: false, insight: null,
    insight_score: null, feedback: null })
  const runtime: GraphRuntime = {
    graph: buildGraph([], [], new Set()), bodies: new Map(), frameCount: 0,
    visibleNodeIds: new Set(), visibleEdges: [], visibleEdgeByKey: new Map(),
    dragNodeId: null, linkDrag: null, edgeRewire: null, expanding: new Map(), collapsing: new Map(),
    collapsedClusters: new Set(), collapsingClusters: new Set(), ripple: { active: false, x: 0, y: 0, startTime: 0 },
    search: '', contraFilter: false, evidenceFilter: 'all', selectedNodeId: null, hoveredNodeId: null,
    hoveredEdgeKey: null, highlightedIds: new Set(), highlightStartTime: 0, selectionStartTime: 0,
    discoveryEdgeDelays: new Map(), bridgeEdgeKey: null, themeHalos: [], themeHaloNextRecomputeAt: 0,
  }
  const originalGraph = runtime.graph
  reconcileGraphData(runtime, buildGraph([idea('a'), idea('b')], [edge('a', 'b')], new Set()))
  const body = runtime.bodies.get('a')!
  Object.assign(body, { x: 123, y: 456, vx: 7, vy: -2 })
  runtime.selectedNodeId = 'a'
  const refreshed = buildGraph([idea('a'), idea('b'), idea('c')], [edge('a', 'c')], new Set())
  reconcileGraphData(runtime, refreshed)
  assert.equal(runtime.graph, originalGraph)
  assert.deepEqual(runtime.bodies.get('a'), body)
  assert.equal(runtime.graph.getNodeAttribute('a', 'x'), 123)
  assert.equal(runtime.selectedNodeId, 'a')
  assert.equal(runtime.graph.target('edge'), 'c')
  assert.equal(runtime.bodies.get('c')?.vx, 0)
  assert.deepEqual(deterministicNodePosition('c'), deterministicNodePosition('c'))
  reconcileGraphData(runtime, buildGraph([idea('b'), idea('c')], [], new Set()))
  assert.equal(runtime.selectedNodeId, null)
  assert.equal(runtime.bodies.has('a'), false)
  assert.equal(runtime.graph.size, 0)
  console.log('✓ stream framing at every split, exact-attempt recovery, math rendering, currency/code, source roles/branches, graph identity/positions/rewires')
}
