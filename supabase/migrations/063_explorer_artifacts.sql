-- Explorer artifacts: first-class long-form outputs (posts, plans, drafts)
CREATE TABLE IF NOT EXISTS explorer_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid REFERENCES exploration_sessions(id) ON DELETE SET NULL,
  idea_id uuid REFERENCES ideas(id) ON DELETE SET NULL,
  artifact_type text NOT NULL CHECK (artifact_type IN ('post', 'plan', 'analysis', 'draft', 'other')),
  platform text,
  title text,
  content text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS explorer_artifacts_user_id_idx ON explorer_artifacts(user_id);
CREATE INDEX IF NOT EXISTS explorer_artifacts_session_id_idx ON explorer_artifacts(session_id);
CREATE INDEX IF NOT EXISTS explorer_artifacts_created_at_idx ON explorer_artifacts(user_id, created_at DESC);

ALTER TABLE explorer_artifacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY explorer_artifacts_select_own ON explorer_artifacts
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY explorer_artifacts_insert_own ON explorer_artifacts
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY explorer_artifacts_update_own ON explorer_artifacts
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY explorer_artifacts_delete_own ON explorer_artifacts
  FOR DELETE USING (auth.uid() = user_id);
