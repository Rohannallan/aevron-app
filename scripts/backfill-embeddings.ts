import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient } from '@supabase/supabase-js'
import OpenAI from 'openai'
import { excludePendingDeleteIdeas } from '../lib/ideas/active-queries'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!, // bypasses RLS
)
const openai = new OpenAI()

async function run() {
  // Fetch all ideas with no embedding
  const { data: ideas, error } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id, user_id, raw_content').is('embedding', null)
  )

  if (error) throw error
  if (!ideas?.length) {
    console.log('No ideas need backfilling.')
    return
  }

  console.log(`Backfilling ${ideas.length} idea(s)…\n`)

  for (const idea of ideas) {
    process.stdout.write(`  ${idea.id.slice(0, 8)}… "${idea.raw_content.slice(0, 50)}" `)

    try {
      // Generate embedding
      const response = await openai.embeddings.create({
        model: 'text-embedding-3-small',
        input: idea.raw_content,
      })
      const embedding = response.data[0].embedding

      // Store embedding
      const { error: updateError } = await supabase
        .from('ideas')
        .update({ embedding: embedding as unknown as string })
        .eq('id', idea.id)

      if (updateError) throw updateError

      // Find similar ideas and write edges
      const { data: similar, error: rpcError } = await supabase.rpc('find_similar_ideas', {
        query_embedding: embedding,
        match_user_id: idea.user_id,
        match_idea_id: idea.id,
        match_count: 5,
      })

      if (rpcError) throw rpcError

      if (similar?.length) {
        const edges = similar.map((s: { id: string; similarity: number }) => ({
          source_idea_id: idea.id,
          target_idea_id: s.id,
          relationship_type: 'similar',
          strength_score: Math.min(1, Math.max(0, s.similarity)),
        }))

        const { error: upsertError } = await supabase
          .from('knowledge_graph_edges')
          .upsert(edges, { onConflict: 'source_idea_id,target_idea_id' })

        if (upsertError) throw upsertError

        console.log(`→ ${similar.length} connection(s)`)
      } else {
        console.log('→ no connections yet')
      }
    } catch (e) {
      console.log(`→ FAILED: ${(e as Error).message}`)
    }
  }

  console.log('\nDone.')
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
