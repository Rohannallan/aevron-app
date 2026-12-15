import { config } from 'dotenv'
config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import Anthropic from '@anthropic-ai/sdk'
import {
  AGENT_VERSION_DEVELOPER,
  MODEL_DEVELOPER,
  validateDevelopmentHandoff,
} from '../lib/agents/contracts'
import { excludePendingDeleteIdeas } from '../lib/ideas/active-queries'

const ideaId = process.argv[2]
if (!ideaId) {
  console.error('Usage: npm run test:agent3 <idea_id>')
  process.exit(1)
}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)
const anthropic = new Anthropic()

async function run() {
  // ── 1. Fetch the target idea ──────────────────────────────────────────────
  const { data: idea, error: ideaError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, user_id, raw_content, themes, status, contradiction_flag')
      .eq('id', ideaId)
  ).single()

  if (ideaError || !idea) {
    console.error('Idea not found:', ideaError?.message)
    process.exit(1)
  }

  console.log('\n━━━ IDEA ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log(`id:      ${idea.id}`)
  console.log(`status:  ${idea.status}`)
  console.log(`content: "${idea.raw_content}"`)
  console.log(`themes:  ${idea.themes?.join(', ') || '(none)'}`)
  console.log(`contradiction: ${idea.contradiction_flag}`)

  // ── 2. Fetch all edges touching this idea (both directions, non-archived) ─
  const [{ data: sourceEdges }, { data: targetEdges }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score, archived_at')
      .eq('source_idea_id', ideaId),
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score, archived_at')
      .eq('target_idea_id', ideaId),
  ])

  const allEdges = [...(sourceEdges ?? []), ...(targetEdges ?? [])]
  const activeEdges = allEdges.filter((e) => !e.archived_at)
  const archivedEdges = allEdges.filter((e) => e.archived_at)

  console.log(`\n━━━ CONNECTIONS ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
  console.log(`Total edges:    ${allEdges.length}`)
  console.log(`Active edges:   ${activeEdges.length}`)
  console.log(`Archived edges: ${archivedEdges.length}`)

  if (activeEdges.length < 3) {
    console.log('\n⚠  Fewer than 3 active connections — Agent 3 would skip this idea.')
    console.log('   Continuing anyway for test purposes...')
  }

  // ── 3. Fetch connected idea content ───────────────────────────────────────
  const connectedIdeaIds = activeEdges.map((e) =>
    e.source_idea_id === ideaId ? e.target_idea_id : e.source_idea_id
  )

  const { data: connectedIdeas } = connectedIdeaIds.length
    ? await excludePendingDeleteIdeas(
        supabase.from('ideas').select('id, raw_content').in('id', connectedIdeaIds)
      )
    : { data: [] }

  const connectedMap = new Map(connectedIdeas?.map((i) => [i.id, i.raw_content]) ?? [])

  console.log('\nConnected ideas:')
  for (const edge of activeEdges) {
    const otherId =
      edge.source_idea_id === ideaId ? edge.target_idea_id : edge.source_idea_id
    const content = connectedMap.get(otherId) ?? '(unknown)'
    console.log(`  [${edge.strength_score.toFixed(3)}] "${content.slice(0, 80)}${content.length > 80 ? '…' : ''}"`)
  }

  // ── 4. Build prompt (identical to developer.ts) ───────────────────────────
  const connectedSnippets = [...connectedMap.values()]
  const context = connectedSnippets
    .slice(0, 5)
    .map((c) => `- ${c}`)
    .join('\n')

  const userMessage = `Core idea: "${idea.raw_content}"

Themes: ${idea.themes?.join(', ') || 'none identified yet'}
Connections (${activeEdges.length} total):
${context || '(none yet)'}`

  console.log(`\n━━━ PROMPT SENT TO ${MODEL_DEVELOPER} ━━━━━━━━━━━━━━━━━━━━━`)
  console.log(userMessage)

  // ── 5. Call Claude ─────────────────────────────────────────────────────────
  console.log('\n━━━ CALLING AGENT 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log(`Model: ${MODEL_DEVELOPER}  |  Waiting for response…\n`)

  const msg = await anthropic.messages.create({
    model: MODEL_DEVELOPER,
    max_tokens: 1500,
    system: [
      {
        type: 'text',
        text: `You develop a thinker's ideas. Given an idea and its connections, produce:
1. suggested_angles: 3 distinct framings or angles to explore (each one sentence)
2. opening_paragraph: a compelling 3–4 sentence starting development for one of those angles
3. questions_to_explore: 5 specific research questions or threads to pull on

Output ONLY valid JSON matching this exact schema:
{"suggested_angles": [string, string, string], "opening_paragraph": string, "questions_to_explore": [string, string, string, string, string]}`,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [{ role: 'user', content: userMessage }],
  })

  const rawText = msg.content.find((b) => b.type === 'text')?.text ?? ''

  console.log('Usage:')
  console.log(`  input_tokens:  ${msg.usage.input_tokens}`)
  console.log(`  output_tokens: ${msg.usage.output_tokens}`)
  console.log(`  stop_reason:   ${msg.stop_reason}`)

  // ── 6. Parse + validate (same rules as app/agents/developer) ───────────────
  const clean = rawText.replace(/```json\n?|\n?```/g, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('\n✗ Failed to parse JSON response:')
    console.error(rawText)
    process.exit(1)
  }

  const raw = parsed as Record<string, unknown>
  const validated = validateDevelopmentHandoff({
    suggested_angles: raw.suggested_angles as string[] | string,
    opening_paragraph: raw.opening_paragraph as string,
    questions_to_explore: raw.questions_to_explore as string[],
  })

  if (!validated.ok) {
    console.error('\n✗ Handoff validation failed:', validated.errors.join('; '))
    console.error(rawText)
    process.exit(1)
  }

  const output = validated.value

  // ── 7. Log the output ──────────────────────────────────────────────────────
  console.log('\n━━━ OUTPUT ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')

  console.log('\nAngles:')
  output.suggested_angles.forEach((a, i) => console.log(`  ${i + 1}. ${a}`))

  console.log('\nOpening paragraph:')
  console.log(`  ${output.opening_paragraph}`)

  console.log('\nQuestions to explore:')
  output.questions_to_explore.forEach((q, i) => console.log(`  ${i + 1}. ${q}`))

  // ── 8. Show what gets stored ───────────────────────────────────────────────
  const rowToStore = {
    idea_id: ideaId,
    suggested_angles: output.suggested_angles.join('\n\n'),
    opening_paragraph: output.opening_paragraph,
    questions_to_explore: output.questions_to_explore,
    generated_at: new Date().toISOString(),
  }

  console.log('\n━━━ STORING TO developments ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log(JSON.stringify(rowToStore, null, 2))

  const { error: upsertError } = await supabase
    .from('developments')
    .upsert(rowToStore, { onConflict: 'idea_id' })

  if (upsertError) {
    console.error('\n✗ Upsert failed:', upsertError.message)
    process.exit(1)
  }

  const developedAt = new Date().toISOString()
  await supabase
    .from('ideas')
    .update({
      status: 'developed',
      last_agent_run: developedAt,
      agent_version: AGENT_VERSION_DEVELOPER,
    })
    .eq('id', ideaId)

  console.log('\n✓ Stored successfully. Idea marked as developed.')

  // ── 9. Verify what's now in the DB ────────────────────────────────────────
  const { data: stored } = await supabase
    .from('developments')
    .select('*')
    .eq('idea_id', ideaId)
    .single()

  console.log('\n━━━ VERIFIED FROM DATABASE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log(JSON.stringify(stored, null, 2))
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
