// Drift Detector — compares consecutive cognitive map snapshots
// using embedding cosine similarity. Flags fields that have shifted
// significantly since the previous snapshot.
// Runs after Thinker Model Agent Pass 1 completes (daily cron; ~2-day per-user skip).

import type { SupabaseClient } from '@supabase/supabase-js'
import OpenAI from 'openai'

const SIMILARITY_THRESHOLD = 0.65
const FIELDS_TO_TRACK = [
  'thinking_style',
  'reasoning_direction',
  'epistemic_stance',
  'core_resistances',
  'generative_triggers',
  'dead_zones',
] as const

type TrackedField = (typeof FIELDS_TO_TRACK)[number]

interface DriftFlag {
  similarity: number
  in_flux: boolean
  previous_snapshot_id?: string
}

interface DriftResult {
  drift_flags: Record<string, DriftFlag>
  drift_detected_at: string
  fields_compared: number
  fields_in_flux: number
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0
  const dot = a.reduce((sum, val, i) => sum + val * b[i], 0)
  const magA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0))
  const magB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0))
  if (magA === 0 || magB === 0) return 0
  return dot / (magA * magB)
}

function extractFieldText(cognitiveMap: Record<string, unknown>, field: TrackedField): string | null {
  const value = cognitiveMap[field]
  if (!value) return null

  if (typeof value === 'object' && value !== null) {
    const obj = value as Record<string, unknown>
    if (obj.value && typeof obj.value === 'string') return obj.value
    if (obj.patterns && Array.isArray(obj.patterns)) return obj.patterns.join(' | ')
    if (obj.themes && Array.isArray(obj.themes)) return obj.themes.join(' | ')
  }

  if (typeof value === 'string') return value
  return null
}

export async function runDriftDetector(
  userId: string,
  supabase: SupabaseClient
): Promise<DriftResult | null> {
  try {
    const { data: snapshots } = await supabase
      .from('cognitive_map_history')
      .select('id, cognitive_map')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(2)

    if (!snapshots || snapshots.length < 2) {
      console.log(`[drift-detector] user=${userId} insufficient snapshots — skipping`)
      return null
    }

    const current = snapshots[0]
    const previous = snapshots[1]

    const currentMap = current.cognitive_map as Record<string, unknown>
    const previousMap = previous.cognitive_map as Record<string, unknown>

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! })

    const drift_flags: Record<string, DriftFlag> = {}
    let fieldsCompared = 0
    let fieldsInFlux = 0

    for (const field of FIELDS_TO_TRACK) {
      const currentText = extractFieldText(currentMap, field)
      const previousText = extractFieldText(previousMap, field)

      if (!currentText || !previousText) continue

      if (currentText === previousText) {
        drift_flags[field] = { similarity: 1.0, in_flux: false }
        fieldsCompared++
        continue
      }

      const [currentEmb, previousEmb] = await Promise.all([
        openai.embeddings.create({ model: 'text-embedding-3-small', input: currentText }),
        openai.embeddings.create({ model: 'text-embedding-3-small', input: previousText }),
      ])

      const similarity = cosineSimilarity(
        currentEmb.data[0].embedding,
        previousEmb.data[0].embedding
      )

      const inFlux = similarity < SIMILARITY_THRESHOLD

      drift_flags[field] = {
        similarity: Math.round(similarity * 1000) / 1000,
        in_flux: inFlux,
        ...(inFlux ? { previous_snapshot_id: previous.id } : {}),
      }

      fieldsCompared++
      if (inFlux) fieldsInFlux++
    }

    const result: DriftResult = {
      drift_flags,
      drift_detected_at: new Date().toISOString(),
      fields_compared: fieldsCompared,
      fields_in_flux: fieldsInFlux,
    }

    const { data: currentProfile } = await supabase
      .from('user_profiles')
      .select('cognitive_map')
      .eq('user_id', userId)
      .single()

    if (currentProfile) {
      const updatedMap = {
        ...(currentProfile.cognitive_map as Record<string, unknown>),
        drift_flags: result.drift_flags,
        drift_detected_at: result.drift_detected_at,
      }

      await supabase
        .from('user_profiles')
        .update({ cognitive_map: updatedMap })
        .eq('user_id', userId)
    }

    console.log(
      `[drift-detector] user=${userId} fields_compared=${fieldsCompared} in_flux=${fieldsInFlux}`
    )

    return result
  } catch (err) {
    console.error(`[drift-detector] failed user=${userId}:`, err)
    return null
  }
}
