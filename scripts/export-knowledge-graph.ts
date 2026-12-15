/**
 * Export a user's knowledge graph as JSON with readable content.
 *
 * Usage:
 *   npx tsx scripts/export-knowledge-graph.ts <userId|email> [output.json]
 *   npx tsx scripts/export-knowledge-graph.ts --edges-only <userId|email> [output.json]
 *   npx tsx scripts/export-knowledge-graph.ts --list
 */
import { config } from 'dotenv'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import { bootstrapDashboardCore } from '../lib/data/bootstrap-dashboard-core'
import { selectGraphSnapshot } from '../lib/stores/app-selectors'

type ParsedAngles =
  | { format: 'text'; text: string }
  | { format: 'json'; opening_paragraph?: string; development_angles?: unknown; research_questions?: unknown; raw: unknown }

function parseSuggestedAngles(raw: string | null | undefined): ParsedAngles | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      return {
        format: 'json',
        opening_paragraph:
          typeof parsed.opening_paragraph === 'string' ? parsed.opening_paragraph : undefined,
        development_angles: parsed.development_angles ?? parsed.writing_angles,
        research_questions: parsed.research_questions,
        raw: parsed,
      }
    } catch {
      return { format: 'text', text: trimmed }
    }
  }
  return { format: 'text', text: trimmed }
}

function isStructuralEdge(relationshipType: string | null | undefined): boolean {
  const t = relationshipType?.toLowerCase() ?? ''
  return t === 'sibling' || t === 'child-parent' || t === 'parent-child'
}

async function resolveUserId(
  supabase: ReturnType<typeof createClient>,
  input: string | undefined
): Promise<{ userId: string; email: string | null }> {
  const fallback = process.env.BOOTSTRAP_BENCH_USER_ID?.trim()
  const raw = input?.trim() || fallback
  if (!raw) {
    throw new Error('Provide a user id or email, or set BOOTSTRAP_BENCH_USER_ID')
  }

  if (raw.includes('@')) {
    const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 })
    if (error) throw error
    const match = data.users.find(u => u.email?.toLowerCase() === raw.toLowerCase())
    if (!match) throw new Error(`No user found for email: ${raw}`)
    return { userId: match.id, email: match.email ?? null }
  }

  const { data, error } = await supabase.auth.admin.getUserById(raw)
  if (error || !data.user) throw new Error(`No user found for id: ${raw}`)
  return { userId: data.user.id, email: data.user.email ?? null }
}

async function listUsersWithGraphs(supabase: ReturnType<typeof createClient>) {
  const { data: ideaRows, error } = await supabase.from('ideas').select('user_id')
  if (error) throw error

  const counts = new Map<string, number>()
  for (const row of ideaRows ?? []) {
    counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1)
  }

  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)
  console.log('Users with active ideas (top 20):')
  for (const [userId, count] of ranked) {
    const [{ data: userData }, { data: profile }] = await Promise.all([
      supabase.auth.admin.getUserById(userId),
      supabase
        .from('user_profiles')
        .select('display_name')
        .eq('user_id', userId)
        .maybeSingle(),
    ])
    const email = userData.user?.email ?? '(no email)'
    const name = profile?.display_name ?? '(no name)'
    console.log(`  ${count.toString().padStart(4)} ideas  ${email}  ${name}  ${userId}`)
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.error('Need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local')
    process.exit(1)
  }

  const supabase = createClient(url, key)
  const edgesOnly = process.argv.includes('--edges-only')
  const positional = process.argv.slice(2).filter(a => a !== '--edges-only')
  const arg = positional[0]

  if (arg === '--list') {
    await listUsersWithGraphs(supabase)
    return
  }

  const outputArg = positional[1]
  const { userId, email } = await resolveUserId(supabase, arg)

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('display_name')
    .eq('user_id', userId)
    .maybeSingle()

  const core = await bootstrapDashboardCore(supabase, userId)
  const snapshot = selectGraphSnapshot(core, userId)
  const thoughtById = new Map(snapshot.ideas.map(idea => [idea.id, idea]))

  const thoughts = snapshot.ideas.map(idea => ({
    id: idea.id,
    content: idea.raw_content,
    themes: idea.themes ?? [],
    connection_count: idea.connection_count ?? 0,
    status: idea.status,
    contradiction_flag: Boolean(idea.contradiction_flag),
    idea_intent: idea.idea_intent ?? null,
    posture: idea.posture ?? null,
    created_at: idea.created_at,
    is_parent: idea.is_parent ?? false,
    is_child: idea.is_child ?? false,
    parent_idea_id: idea.parent_idea_id ?? null,
    project_name: idea.project_name ?? null,
  }))

  const connections = snapshot.edges
    .map(edge => {
      const source = thoughtById.get(edge.source_idea_id)
      const target = thoughtById.get(edge.target_idea_id)
      return {
        id: edge.id,
        source_id: edge.source_idea_id,
        target_id: edge.target_idea_id,
        source_thought: source?.raw_content ?? null,
        target_thought: target?.raw_content ?? null,
        insight: edge.insight,
        insight_score: edge.insight_score,
        strength_score: edge.strength_score,
        contradiction: Boolean(edge.contradiction),
        relationship_type: edge.relationship_type ?? null,
        feedback: edge.feedback ?? null,
      }
    })
    .filter(c => c.source_thought && c.target_thought)

  const meaningfulConnections = connections.filter(
    c => c.insight?.trim() && !isStructuralEdge(c.relationship_type)
  )

  if (edgesOnly) {
    const edges = meaningfulConnections
      .map(c => ({
        source_thought: c.source_thought,
        target_thought: c.target_thought,
        strength_score: c.strength_score,
        insight_score: c.insight_score,
        insight: c.insight,
        contradiction: c.contradiction,
        relationship_type: c.relationship_type,
      }))
      .sort((a, b) => (b.insight_score ?? 0) - (a.insight_score ?? 0))

    const slug = (email?.split('@')[0] ?? userId.slice(0, 8)).replace(/[^a-z0-9_-]/gi, '-')
    const outPath = resolve(
      process.cwd(),
      outputArg ?? `exports/graph-edges-${slug}-${new Date().toISOString().slice(0, 10)}.json`
    )

    const payload = {
      exported_at: new Date().toISOString(),
      user: { id: userId, email, display_name: profile?.display_name ?? null },
      edge_count: edges.length,
      edges,
    }

    mkdirSync(resolve(process.cwd(), 'exports'), { recursive: true })
    writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8')

    console.log(`Exported ${edges.length} edges for ${email ?? userId}`)
    console.log(`  → ${outPath}`)
    return
  }

  const contradictions = meaningfulConnections.filter(c => c.contradiction)

  const developments = core.developments.map(dev => {
    const sourceThought = thoughtById.get(dev.idea_id)
    const parsedAngles = parseSuggestedAngles(dev.suggested_angles)
    const openingFromAngles =
      parsedAngles?.format === 'json' ? parsedAngles.opening_paragraph : undefined

    return {
      id: dev.id,
      source_thought_id: dev.idea_id,
      source_thought: sourceThought?.raw_content ?? null,
      development_mode: dev.development_mode ?? null,
      opening_paragraph: dev.opening_paragraph?.trim() || openingFromAngles || null,
      suggested_angles: parsedAngles,
      questions_to_explore: dev.questions_to_explore ?? [],
      mode_output: dev.mode_output ?? null,
      generated_at: dev.generated_at,
      version_number: dev.version_number,
      is_latest: dev.is_latest,
      triggered_by: dev.triggered_by ?? null,
      triggered_score: dev.triggered_score ?? null,
    }
  })

  const developmentsWithBody = developments.filter(
    d =>
      d.opening_paragraph ||
      d.questions_to_explore.length > 0 ||
      (d.mode_output && Object.keys(d.mode_output).length > 0) ||
      (d.suggested_angles?.format === 'text' && d.suggested_angles.text) ||
      (d.suggested_angles?.format === 'json' &&
        Boolean(d.suggested_angles.development_angles || d.suggested_angles.writing_angles || d.suggested_angles.research_questions))
  )

  const agentOutputs = Object.entries(core.latestProgressions).map(([ideaId, progression]) => ({
    idea_id: ideaId,
    source_thought: thoughtById.get(ideaId)?.raw_content ?? null,
    agent_type: progression.agent_type,
    output: progression.output,
    created_at: progression.created_at,
  }))

  const payload = {
    exported_at: new Date().toISOString(),
    user: {
      id: userId,
      email,
      display_name: profile?.display_name ?? null,
    },
    stats: {
      thought_count: thoughts.length,
      connection_count: connections.length,
      connections_with_insights: meaningfulConnections.length,
      contradiction_count: contradictions.length,
      development_count: developments.length,
      developments_with_body: developmentsWithBody.length,
      agent_output_count: agentOutputs.length,
    },
    /** All captured thoughts — the nodes of the graph. */
    thoughts,
    /** Denormalized edges with full thought text on both ends plus insight. */
    connections,
    /** Subset most useful for demo curation: semantic edges with insight text. */
    connections_with_insights: meaningfulConnections,
    /** Contradiction edges with full text. */
    contradictions,
    /** Developments keyed to their source thought, with parsed body content. */
    developments,
    developments_with_body: developmentsWithBody,
    /** Latest agent progression outputs per thought (validator, analyst, etc.). */
    agent_outputs: agentOutputs,
  }

  const slug = (email?.split('@')[0] ?? userId.slice(0, 8)).replace(/[^a-z0-9_-]/gi, '-')
  const outPath = resolve(
    process.cwd(),
    outputArg ?? `exports/knowledge-graph-content-${slug}-${new Date().toISOString().slice(0, 10)}.json`
  )

  mkdirSync(resolve(process.cwd(), 'exports'), { recursive: true })
  writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8')

  console.log(`Exported knowledge graph content for ${email ?? userId}`)
  console.log(`  thoughts:                  ${payload.stats.thought_count}`)
  console.log(`  connections:                 ${payload.stats.connection_count}`)
  console.log(`  connections with insights:   ${payload.stats.connections_with_insights}`)
  console.log(`  contradictions:              ${payload.stats.contradiction_count}`)
  console.log(`  developments:                ${payload.stats.development_count}`)
  console.log(`  developments with body:      ${payload.stats.developments_with_body}`)
  console.log(`  agent outputs:               ${payload.stats.agent_output_count}`)
  console.log(`  → ${outPath}`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
