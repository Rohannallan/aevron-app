export interface DemoNode {
  id: string
  content: string
  theme_tags: string[]
  connection_count: number
  has_development: boolean
}

export interface DemoEdge {
  id: string
  source_id: string
  target_id: string
  strength_score: number
  insight: string
  relationship_type: string
  contradiction: boolean
}

export type ClassifierResult = 'surface' | 'partial' | 'structural'

export interface ReframeResult {
  classification: ClassifierResult
  response: string
}

export interface PreAuthThought {
  content: string
  session_id: string
  created_at: string
  reframe: ReframeResult | null
}
