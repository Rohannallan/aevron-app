import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/service'
import type { SpecialistRoleRow, PackSource } from './types'
import { GENERAL_ROLE_KEY } from './types'

function mapRow(row: Record<string, unknown>): SpecialistRoleRow {
  return {
    id: String(row.id),
    key: String(row.key),
    label: String(row.label),
    aliases: Array.isArray(row.aliases) ? row.aliases.map(String) : [],
    parent_category: row.parent_category != null ? String(row.parent_category) : null,
    pack_source_default: (row.pack_source_default as PackSource) ?? 'constructed',
    constructed_pack_text:
      typeof row.constructed_pack_text === 'string' ? row.constructed_pack_text : null,
    constructed_pack_version: Number(row.constructed_pack_version ?? 0),
    curated_pack_id: row.curated_pack_id != null ? String(row.curated_pack_id) : null,
    sighting_count: Number(row.sighting_count ?? 0),
    status: (row.status as SpecialistRoleRow['status']) ?? 'active',
    merged_into_key: row.merged_into_key != null ? String(row.merged_into_key) : null,
    registration_confidence:
      row.registration_confidence != null ? Number(row.registration_confidence) : null,
    first_seen_at: String(row.first_seen_at ?? ''),
    last_seen_at: String(row.last_seen_at ?? ''),
  }
}

export async function loadActiveSpecialistRoles(
  supabase: SupabaseClient
): Promise<SpecialistRoleRow[]> {
  const { data, error } = await supabase
    .from('specialist_roles')
    .select('*')
    .eq('status', 'active')
    .order('sighting_count', { ascending: false })

  if (error) {
    console.error('[specialist-role] loadActiveSpecialistRoles failed:', error.message)
    return []
  }

  return (data ?? []).map((r) => mapRow(r as Record<string, unknown>))
}

export async function getSpecialistRoleByKey(
  supabase: SupabaseClient,
  key: string
): Promise<SpecialistRoleRow | null> {
  const { data, error } = await supabase
    .from('specialist_roles')
    .select('*')
    .eq('key', key)
    .maybeSingle()

  if (error) {
    console.error('[specialist-role] getSpecialistRoleByKey failed:', error.message)
    return null
  }
  if (!data) return null
  return mapRow(data as Record<string, unknown>)
}

/** Normalize a free-form domain label into a stable key. */
export function slugifyRoleKey(label: string): string {
  const base = label
    .toLowerCase()
    .trim()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64)
  return base || GENERAL_ROLE_KEY
}

function isPathologicalKey(key: string, label: string): boolean {
  if (key.length < 3) return true
  if (/^(.)\1{3,}$/.test(key)) return true
  if (/^[0-9_]+$/.test(key)) return true
  if (label.trim().length < 3) return true
  // Likely PII-ish single tokens we refuse to register as domains
  if (/@/.test(label) || /\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/.test(label)) return true
  return false
}

/**
 * Find best catalog match by key / alias / label substring.
 * Returns null if nothing is close enough (caller may register new).
 */
export function matchCatalogRole(
  catalog: SpecialistRoleRow[],
  candidateKey: string,
  candidateLabel: string
): { role: SpecialistRoleRow; via: 'key' | 'alias' | 'label' } | null {
  const key = candidateKey.toLowerCase()
  const label = candidateLabel.toLowerCase().trim()

  for (const role of catalog) {
    if (role.key === key) return { role, via: 'key' }
  }

  for (const role of catalog) {
    if (role.aliases.some((a) => a.toLowerCase() === label || a.toLowerCase() === key)) {
      return { role, via: 'alias' }
    }
  }

  for (const role of catalog) {
    const roleLabel = role.label.toLowerCase()
    if (
      (label.length >= 4 && (roleLabel.includes(label) || label.includes(roleLabel))) ||
      role.aliases.some(
        (a) =>
          a.toLowerCase().includes(label) ||
          (label.length >= 4 && label.includes(a.toLowerCase()))
      )
    ) {
      return { role, via: 'label' }
    }
  }

  return null
}

export async function registerOrMergeSpecialistRole(
  supabase: SupabaseClient,
  params: {
    key: string
    label: string
    parentCategory?: string | null
    confidence: number
    catalog: SpecialistRoleRow[]
  }
): Promise<{
  role: SpecialistRoleRow
  taxonomy_action: 'matched' | 'merged' | 'registered_new'
}> {
  const { key, label, parentCategory, confidence, catalog } = params

  if (isPathologicalKey(key, label) || confidence < 0.45) {
    const general =
      catalog.find((r) => r.key === GENERAL_ROLE_KEY) ??
      (await getSpecialistRoleByKey(supabase, GENERAL_ROLE_KEY))
    if (!general) {
      throw new Error('[specialist-role] general role missing from catalog')
    }
    return { role: general, taxonomy_action: 'matched' }
  }

  const existing = matchCatalogRole(catalog, key, label)
  if (existing) {
    await bumpSighting(supabase, existing.role.key)
    const refreshed = (await getSpecialistRoleByKey(supabase, existing.role.key)) ?? existing.role
    return {
      role: refreshed,
      taxonomy_action: existing.via === 'key' ? 'matched' : 'merged',
    }
  }

  const { data, error } = await supabase
    .from('specialist_roles')
    .insert({
      key,
      label: label.trim().slice(0, 120),
      aliases: [],
      parent_category: parentCategory ?? 'open',
      pack_source_default: 'constructed',
      curated_pack_id: null,
      sighting_count: 1,
      status: 'active',
      registration_confidence: confidence,
      first_seen_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
    })
    .select('*')
    .maybeSingle()

  if (error) {
    // Race: another writer registered the same key
    if (error.code === '23505') {
      const raced = await getSpecialistRoleByKey(supabase, key)
      if (raced) {
        await bumpSighting(supabase, key)
        return { role: raced, taxonomy_action: 'matched' }
      }
    }
    console.error('[specialist-role] register failed:', error.message)
    const general =
      (await getSpecialistRoleByKey(supabase, GENERAL_ROLE_KEY)) ??
      catalog.find((r) => r.key === GENERAL_ROLE_KEY)
    if (!general) throw new Error('[specialist-role] register failed and general missing')
    return { role: general, taxonomy_action: 'matched' }
  }

  return {
    role: mapRow(data as Record<string, unknown>),
    taxonomy_action: 'registered_new',
  }
}

export async function bumpSighting(supabase: SupabaseClient, key: string): Promise<void> {
  const { data } = await supabase
    .from('specialist_roles')
    .select('sighting_count')
    .eq('key', key)
    .maybeSingle()

  const next = Number((data as { sighting_count?: number } | null)?.sighting_count ?? 0) + 1
  await supabase
    .from('specialist_roles')
    .update({
      sighting_count: next,
      last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('key', key)
}

export async function saveConstructedPack(
  supabase: SupabaseClient,
  key: string,
  packText: string,
  version: number
): Promise<void> {
  const { error } = await supabase
    .from('specialist_roles')
    .update({
      constructed_pack_text: packText,
      constructed_pack_version: version,
      updated_at: new Date().toISOString(),
    })
    .eq('key', key)

  if (error) {
    console.error('[specialist-role] saveConstructedPack failed:', error.message)
  }
}

export async function recordSighting(
  supabase: SupabaseClient,
  params: {
    roleKey: string
    ideaId: string | null
    agentType: string
    taxonomyAction: 'matched' | 'merged' | 'registered_new'
  }
): Promise<void> {
  // Sightings have no authenticated INSERT policy (service role only).
  const writer = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createServiceClient()
    : supabase
  const { error } = await writer.from('specialist_role_sightings').insert({
    role_key: params.roleKey,
    idea_id: params.ideaId,
    agent_type: params.agentType,
    taxonomy_action: params.taxonomyAction,
  })
  if (error) {
    console.error('[specialist-role] recordSighting failed:', error.message)
  }
}
