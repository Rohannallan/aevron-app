import { config } from 'dotenv'

config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import { analyzeConnection } from '../app/agents/connector'

type IdeaRow = {
  id: string
  raw_content: string
  user_id: string
  status: string | null
  themes: string[] | null
  embedding: unknown
  last_agent_run: string | null
}

type EdgeRow = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number | null
}

type ConnectorIdea = {
  id: string
  raw_content: string
  status: string
}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function run() {
  const { data: ideas, error: ideasError } = await supabase
    .from('ideas')
    .select('id, raw_content, user_id, status, themes, embedding, last_agent_run')
    .is('deletion_scheduled_at', null)
    .not('status', 'in', '("raw","tagging","dormant")')

  if (ideasError) throw ideasError

  const ideaRows = (ideas ?? []) as IdeaRow[]
  if (!ideaRows.length) {
    console.log('No active ideas to process.')
    return
  }

  const ideaMap = new Map<string, ConnectorIdea>(
    ideaRows.map((idea) => [
      idea.id,
      {
        id: idea.id,
        raw_content: idea.raw_content,
        status: idea.status ?? 'raw',
      },
    ])
  )

  const { data: edges, error: edgesError } = await supabase
    .from('knowledge_graph_edges')
    .select('id, source_idea_id, target_idea_id, strength_score')

  if (edgesError) throw edgesError

  const edgeRows = ((edges ?? []) as EdgeRow[]).filter(
    (edge) => ideaMap.has(edge.source_idea_id) && ideaMap.has(edge.target_idea_id)
  )

  if (!edgeRows.length) {
    console.log('No edges to process.')
    return
  }

  const ideaThemes = new Map<string, Set<string>>()
  for (const idea of ideaRows) {
    ideaThemes.set(idea.id, new Set())
  }

  const totalEdges = edgeRows.length

  for (let index = 0; index < edgeRows.length; index++) {
    const edge = edgeRows[index]
    const edgeNumber = index + 1
    console.log(`Processing edge ${edgeNumber} of ${totalEdges}`)

    const sourceIdea = ideaMap.get(edge.source_idea_id)
    const targetIdea = ideaMap.get(edge.target_idea_id)
    if (!sourceIdea || !targetIdea) {
      console.error(`Skipping edge ${edge.id}: missing source or target idea`)
      continue
    }

    try {
      const analysis = await analyzeConnection(sourceIdea, targetIdea)
      if (!analysis) {
        console.error(`Skipping edge ${edge.id}: analyzeConnection returned no analysis`)
        continue
      }

      analysis.themes.forEach((theme) => {
        ideaThemes.get(edge.source_idea_id)?.add(theme)
        ideaThemes.get(edge.target_idea_id)?.add(theme)
      })
    } catch (error) {
      console.error(`Skipping edge ${edge.id}:`, error)
    }

    if (index < edgeRows.length - 1) {
      await sleep(200)
    }
  }

  let updatedIdeas = 0

  for (const [ideaId, themes] of ideaThemes) {
    const themeCounts = new Map<string, number>()
    for (const theme of themes) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
    }

    const topThemes = [...themeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([theme]) => theme)

    const { error: updateError } = await supabase
      .from('ideas')
      .update({ themes: topThemes })
      .eq('id', ideaId)

    if (updateError) {
      console.error(`Failed to update themes for idea ${ideaId}:`, updateError)
      continue
    }

    updatedIdeas += 1
  }

  console.log(`Updated themes for ${updatedIdeas} ideas`)
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})
