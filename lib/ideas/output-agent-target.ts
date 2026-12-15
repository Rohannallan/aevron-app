import type { SupabaseClient } from '@supabase/supabase-js'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'

type FilterChainWithNot = {
  not: (column: string, op: 'eq', value: boolean) => FilterChainWithNot
}

/** `WHERE is_child IS NOT TRUE` — parents, independents, and legacy rows. */
export function excludeChildIdeasForOutput<T extends FilterChainWithNot>(query: T): T {
  return query.not('is_child', 'eq', true) as T
}

export function isOutputAgentTarget(idea: { is_child?: boolean | null }): boolean {
  return idea.is_child !== true
}

export type ChildIdeaContext = {
  id: string
  raw_content: string
  dimension_label: string | null
  decomposition_order: number
}

export async function fetchChildIdeasForParent(
  supabase: SupabaseClient,
  parentIdeaId: string
): Promise<ChildIdeaContext[]> {
  const { data: children, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, dimension_label, decomposition_order')
      .eq('parent_idea_id', parentIdeaId)
      .order('decomposition_order', { ascending: true })
  )

  if (error) {
    console.error(
      `[output-agent] child ideas fetch failed parent=${parentIdeaId}:`,
      error.message
    )
    return []
  }

  return (children ?? []).map((c) => ({
    id: c.id,
    raw_content: c.raw_content,
    dimension_label: c.dimension_label ?? null,
    decomposition_order: c.decomposition_order as number,
  }))
}

export function formatChildIdeasContextBlock(children: ChildIdeaContext[]): string | null {
  if (!children.length) return null

  const lines = children.map((child, index) => {
    const label = child.dimension_label?.trim()
    const header = label ? `${index + 1}. ${label}` : `${index + 1}.`
    return `${header}\n${child.raw_content}`
  })

  return [
    'Decomposed child ideas (context only — develop the parent synthesis, not each child separately):',
    ...lines,
  ].join('\n\n')
}

export type OutputAgentTarget = {
  ideaId: string
  rawContent: string
  childContextBlock: string | null
  redirectedFromChild: boolean
}

/**
 * Resolves the idea an output-producing agent should run on.
 * Children redirect to their parent; parent runs load child rows as context.
 */
export async function resolveOutputAgentTarget(
  supabase: SupabaseClient,
  ideaId: string
): Promise<OutputAgentTarget | null> {
  const { data: ideaRow, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, is_child, parent_idea_id, is_parent')
      .eq('id', ideaId)
  ).maybeSingle()

  if (error || !ideaRow?.raw_content) {
    console.error('[output-agent] focal idea not found: idea=%s', ideaId)
    return null
  }

  if (ideaRow.is_child === true && ideaRow.parent_idea_id) {
    const { data: parent, error: parentError } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, raw_content, is_parent')
        .eq('id', ideaRow.parent_idea_id)
    ).maybeSingle()

    if (parentError || !parent?.raw_content) {
      console.error(
        '[output-agent] child idea=%s has no parent row parent=%s',
        ideaId,
        ideaRow.parent_idea_id
      )
      return null
    }

    const children = await fetchChildIdeasForParent(supabase, parent.id)
    console.log(
      '[output-agent] redirecting child=%s to parent=%s for output agent',
      ideaId,
      parent.id
    )

    return {
      ideaId: parent.id,
      rawContent: parent.raw_content,
      childContextBlock: formatChildIdeasContextBlock(children),
      redirectedFromChild: true,
    }
  }

  const children =
    ideaRow.is_parent === true ? await fetchChildIdeasForParent(supabase, ideaRow.id) : []

  return {
    ideaId: ideaRow.id,
    rawContent: ideaRow.raw_content,
    childContextBlock: formatChildIdeasContextBlock(children),
    redirectedFromChild: false,
  }
}
