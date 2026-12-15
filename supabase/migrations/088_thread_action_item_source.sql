-- Phase 4: Explorer-proposed action items — provenance on thread_action_items.
-- Existing rows default to 'user' (all self-authored before this phase).
-- Applied via Supabase SQL / apply_migration — not `supabase db push`.

ALTER TABLE public.thread_action_items
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'user';

ALTER TABLE public.thread_action_items DROP CONSTRAINT IF EXISTS thread_action_items_source_check;
ALTER TABLE public.thread_action_items
  ADD CONSTRAINT thread_action_items_source_check
  CHECK (source IN ('user', 'explorer_proposed'));

NOTIFY pgrst, 'reload schema';
