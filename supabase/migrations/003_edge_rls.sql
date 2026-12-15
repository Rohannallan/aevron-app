-- INSERT policy for edges (tagger writes these)
create policy "Users insert own edges"
  on public.knowledge_graph_edges for insert
  with check (
    exists (
      select 1 from public.ideas
      where ideas.id = knowledge_graph_edges.source_idea_id
        and ideas.user_id = auth.uid()
    )
  );

-- UPDATE policy (needed for upsert's ON CONFLICT DO UPDATE path)
create policy "Users update own edges"
  on public.knowledge_graph_edges for update
  using (
    exists (
      select 1 from public.ideas
      where ideas.id = knowledge_graph_edges.source_idea_id
        and ideas.user_id = auth.uid()
    )
  );

-- DELETE policy (for future cleanup)
create policy "Users delete own edges"
  on public.knowledge_graph_edges for delete
  using (
    exists (
      select 1 from public.ideas
      where ideas.id = knowledge_graph_edges.source_idea_id
        and ideas.user_id = auth.uid()
    )
  );
