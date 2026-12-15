import { config } from 'dotenv'
config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import Anthropic from '@anthropic-ai/sdk'
import {
  AGENT_VERSION_CONNECTOR,
  CONNECTOR_ARCHIVE_THRESHOLD,
  MODEL_CONNECTOR,
  parseConnectorAnalysis,
} from '../lib/agents/contracts'
import { excludePendingDeleteIdeas } from '../lib/ideas/active-queries'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)
const anthropic = new Anthropic()

interface Idea {
  id: string
  raw_content: string
  themes: string[]
  contradiction_flag: boolean
}

interface Edge {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number
  archived_at: string | null
}

async function analyzeConnection(ideaA: Idea, ideaB: Idea) {
  const t0 = performance.now()
  const msg = await anthropic.messages.create({
    model: MODEL_CONNECTOR,
    max_tokens: 300,
    thinking: { type: 'adaptive' },
    system: [
      {
        type: 'text',
        text: `You analyze connections between a thinker's ideas. Given two ideas, output ONLY valid JSON:
{"strength_score": <0.0–1.0>, "contradiction": <true|false>, "themes": [<1–3 short noun phrases>]}

strength_score: how meaningfully related (0=unrelated, 1=same idea)
contradiction: true only if the ideas directly conflict with each other
themes: 1–3 shared conceptual themes as short noun phrases`,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [
      {
        role: 'user',
        content: `Idea A: "${ideaA.raw_content}"\n\nIdea B: "${ideaB.raw_content}"`,
      },
    ],
  })

  console.log(`[test-agent2] anthropic_ms=${Math.round(performance.now() - t0)} model=${MODEL_CONNECTOR}`)

  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const clean = text.replace(/```json\n?|\n?```/g, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[test-agent2] failed to parse JSON response. Raw output:\n', text)
    return null
  }
  const analysis = parseConnectorAnalysis(parsed)
  if (!analysis) {
    console.error('[test-agent2] JSON failed validation. Raw:\n', clean)
    return null
  }
  return analysis
}

async function run() {
  // ── 1. Discover users with embedded ideas ─────────────────────────────────
  const { data: userRows, error: userError } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('user_id').not('embedding', 'is', null)
  )

  if (userError) {
    console.error('Failed to fetch users:', userError.message)
    process.exit(1)
  }

  const userIds = [...new Set(userRows?.map((r: { user_id: string }) => r.user_id) ?? [])]

  if (!userIds.length) {
    console.log('No users with embedded ideas found.')
    process.exit(0)
  }

  console.log(`\n━━━ USERS WITH EMBEDDINGS ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
  console.log(`Found ${userIds.length} user(s)`)

  for (const userId of userIds) {
    await processUser(userId)
  }
}

async function processUser(userId: string) {
  // ── 2. Fetch ideas with embeddings ────────────────────────────────────────
  const { data: ideas, error: ideasError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes, contradiction_flag')
      .eq('user_id', userId)
      .not('embedding', 'is', null)
  )

  if (ideasError || !ideas?.length) {
    console.error('Failed to fetch ideas:', ideasError?.message)
    return
  }

  const ideaMap = new Map(ideas.map((i) => [i.id, i as Idea]))
  const ideaIds = ideas.map((i) => i.id)

  console.log(`\n━━━ IDEA POOL (user ${userId.slice(0, 8)}…) ━━━━━━━━━━━━━━━━━━`)
  ideas.forEach((i) =>
    console.log(
      `  [${i.id.slice(0, 8)}] "${i.raw_content.slice(0, 80)}${i.raw_content.length > 80 ? '…' : ''}"`
    )
  )

  // ── 3. Fetch edges (both directions — matches production connector) ─────────
  const [{ data: edgesAsSource, error: srcErr }, { data: edgesAsTarget, error: tgtErr }] =
    await Promise.all([
      supabase
        .from('knowledge_graph_edges')
        .select('id, source_idea_id, target_idea_id, strength_score, archived_at')
        .in('source_idea_id', ideaIds),
      supabase
        .from('knowledge_graph_edges')
        .select('id, source_idea_id, target_idea_id, strength_score, archived_at')
        .in('target_idea_id', ideaIds),
    ])

  if (srcErr || tgtErr) {
    console.error('Failed to fetch edges:', srcErr?.message ?? tgtErr?.message)
    return
  }

  const edgeById = new Map<string, Edge>()
  for (const e of [...(edgesAsSource ?? []), ...(edgesAsTarget ?? [])]) {
    edgeById.set(e.id, e as Edge)
  }
  const edges = [...edgeById.values()]

  if (!edges.length) {
    console.log('\nNo edges found for this user.')
    return
  }

  console.log(`\n━━━ EDGES TO PROCESS: ${edges.length} ━━━━━━━━━━━━━━━━━━━━━━━`)

  const ideaThemes = new Map<string, Set<string>>()
  const ideaContradictions = new Map<string, boolean>()
  ideas.forEach((i) => {
    ideaThemes.set(i.id, new Set())
    ideaContradictions.set(i.id, false)
  })

  let rescored = 0
  let archived = 0
  let contradictionEdges = 0

  // ── 4. Analyze each edge ──────────────────────────────────────────────────
  for (let idx = 0; idx < (edges as Edge[]).length; idx++) {
    const edge = (edges as Edge[])[idx]
    const sourceIdea = ideaMap.get(edge.source_idea_id)
    const targetIdea = ideaMap.get(edge.target_idea_id)

    if (!sourceIdea || !targetIdea) {
      console.log(
        `\n  Edge ${idx + 1}/${edges.length}: skipped (target idea not in embedding pool)`
      )
      continue
    }

    console.log(`\n━━━ EDGE ${idx + 1}/${edges.length} ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
    console.log(
      `  A: "${sourceIdea.raw_content.slice(0, 80)}${sourceIdea.raw_content.length > 80 ? '…' : ''}"`
    )
    console.log(
      `  B: "${targetIdea.raw_content.slice(0, 80)}${targetIdea.raw_content.length > 80 ? '…' : ''}"`
    )
    console.log(
      `  Old score: ${edge.strength_score?.toFixed(3) ?? 'none'} | previously archived: ${edge.archived_at ? 'yes' : 'no'}`
    )

    const analysis = await analyzeConnection(sourceIdea, targetIdea)
    if (!analysis) {
      console.log(`  Skipped (LLM parse/validation failed — DB unchanged for this edge)`)
      continue
    }

    const willArchive = analysis.strength_score < CONNECTOR_ARCHIVE_THRESHOLD
    console.log(
      `  New score: ${analysis.strength_score.toFixed(3)} | will archive: ${willArchive ? 'YES ⚠' : 'no'}`
    )
    console.log(`  Contradiction: ${analysis.contradiction ? 'YES ⚠' : 'no'}`)
    console.log(`  Themes: ${analysis.themes.length ? analysis.themes.join(', ') : '(none)'}`)

    await supabase
      .from('knowledge_graph_edges')
      .update({
        strength_score: analysis.strength_score,
        contradiction: analysis.contradiction,
        archived_at: willArchive ? new Date().toISOString() : null,
      })
      .eq('id', edge.id)

    analysis.themes.forEach((t) => {
      ideaThemes.get(edge.source_idea_id)?.add(t)
      ideaThemes.get(edge.target_idea_id)?.add(t)
    })

    if (analysis.contradiction) {
      ideaContradictions.set(edge.source_idea_id, true)
      ideaContradictions.set(edge.target_idea_id, true)
      contradictionEdges++
    }

    rescored++
    if (willArchive) archived++
  }

  // ── 5. Write themes + contradiction flags back to ideas ───────────────────
  console.log(`\n━━━ UPDATING IDEAS ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
  const agentRunAt = new Date().toISOString()

  for (const [ideaId, themes] of ideaThemes) {
    const contradiction = ideaContradictions.get(ideaId) ?? false
    const themeList = [...themes]

    console.log(
      `  [${ideaId.slice(0, 8)}] themes: [${themeList.join(', ') || 'none'}] | contradiction: ${contradiction ? 'YES ⚠' : 'no'}`
    )

    await supabase
      .from('ideas')
      .update({
        themes: themeList,
        contradiction_flag: contradiction,
        last_agent_run: agentRunAt,
        agent_version: AGENT_VERSION_CONNECTOR,
      })
      .eq('id', ideaId)
  }

  // ── 6. Summary ────────────────────────────────────────────────────────────
  console.log(`\n━━━ SUMMARY ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
  console.log(`  Edges re-scored:        ${rescored}`)
  console.log(`  Edges archived (< 0.25): ${archived}`)
  console.log(`  Contradiction edges:    ${contradictionEdges}`)

  const ideasWithThemes = [...ideaThemes.entries()].filter(([, t]) => t.size > 0)
  console.log(`  Ideas with themes:      ${ideasWithThemes.length}`)

  if (ideasWithThemes.length) {
    console.log('\n  Theme breakdown:')
    for (const [ideaId, themes] of ideasWithThemes) {
      const idea = ideaMap.get(ideaId)
      const content = idea?.raw_content ?? ''
      console.log(
        `    [${ideaId.slice(0, 8)}] "${content.slice(0, 60)}${content.length > 60 ? '…' : ''}": ${[...themes].join(', ')}`
      )
    }
  }

  const flaggedIdeas = [...ideaContradictions.entries()].filter(([, v]) => v)
  if (flaggedIdeas.length) {
    console.log('\n  Contradiction flags:')
    for (const [ideaId] of flaggedIdeas) {
      const idea = ideaMap.get(ideaId)
      const content = idea?.raw_content ?? ''
      console.log(
        `    [${ideaId.slice(0, 8)}] "${content.slice(0, 60)}${content.length > 60 ? '…' : ''}"`
      )
    }
  }
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
