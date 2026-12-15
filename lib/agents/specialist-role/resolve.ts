import type { SupabaseClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { cleanModelJsonText, extractModelText } from '@/lib/agents/model-json'
import {
  loadActiveSpecialistRoles,
  matchCatalogRole,
  registerOrMergeSpecialistRole,
  recordSighting,
  slugifyRoleKey,
  bumpSighting,
} from './taxonomy'
import type {
  ResolveSpecialistRoleInput,
  SpecialistStanceResolution,
  SpecialistRoleRow,
  SecondarySpecialistRole,
} from './types'
import { GENERAL_ROLE_KEY, isDomainExpertiseEnabled } from './types'

const RESOLVER_MODEL = 'claude-sonnet-4-6'

type ClassifierOutput = {
  primary_key: string
  primary_label: string
  secondary: SecondarySpecialistRole[]
  confidence: number
  rationale: string
  override_profile: boolean
  parent_category: string | null
  is_new: boolean
}

function parseCachedStance(raw: unknown): SpecialistStanceResolution | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.specialist_role !== 'string' || typeof o.domain_label !== 'string') return null
  return {
    specialist_role: o.specialist_role,
    domain_label: o.domain_label,
    secondary_roles: Array.isArray(o.secondary_roles)
      ? (o.secondary_roles as SecondarySpecialistRole[]).filter(
          (s) => s && typeof s.specialist_role === 'string' && typeof s.domain_label === 'string'
        )
      : [],
    confidence: Number(o.confidence ?? 0),
    rationale: String(o.rationale ?? ''),
    profile_prior: o.profile_prior != null ? String(o.profile_prior) : null,
    override: Boolean(o.override),
    pack_source: o.pack_source === 'curated' ? 'curated' : 'constructed',
    taxonomy_action:
      o.taxonomy_action === 'registered_new' || o.taxonomy_action === 'merged'
        ? o.taxonomy_action
        : 'matched',
    resolved_at: String(o.resolved_at ?? new Date().toISOString()),
  }
}

async function readCachedStance(
  supabase: SupabaseClient,
  ideaId: string
): Promise<SpecialistStanceResolution | null> {
  const { data, error } = await supabase
    .from('ideas')
    .select('specialist_stance')
    .eq('id', ideaId)
    .maybeSingle()

  if (error) {
    console.error('[specialist-role] readCachedStance failed:', error.message)
    return null
  }
  return parseCachedStance((data as { specialist_stance?: unknown } | null)?.specialist_stance)
}

async function writeCachedStance(
  supabase: SupabaseClient,
  ideaId: string,
  stance: SpecialistStanceResolution
): Promise<void> {
  const { error } = await supabase
    .from('ideas')
    .update({ specialist_stance: stance })
    .eq('id', ideaId)

  if (error) {
    console.error('[specialist-role] writeCachedStance failed:', error.message)
  }
}

function catalogPromptList(catalog: SpecialistRoleRow[]): string {
  return catalog
    .slice(0, 80)
    .map((r) => `- ${r.key}: ${r.label}${r.aliases.length ? ` (aliases: ${r.aliases.join(', ')})` : ''}`)
    .join('\n')
}

function heuristicFromPriors(input: ResolveSpecialistRoleInput, catalog: SpecialistRoleRow[]): {
  key: string
  label: string
  confidence: number
  rationale: string
} | null {
  const hints = [
    input.domainField,
    input.domainFrame,
    input.primaryDomain,
    ...(input.persona ?? []),
  ]
    .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
    .map((h) => h.trim())

  for (const hint of hints) {
    const key = slugifyRoleKey(hint)
    const match = matchCatalogRole(catalog, key, hint)
    if (match) {
      return {
        key: match.role.key,
        label: match.role.label,
        confidence: 0.62,
        rationale: `Matched profile/prior hint "${hint}" to catalog role ${match.role.key}.`,
      }
    }
  }

  const content = input.captureContent.toLowerCase()
  const keywordHints: Array<{ re: RegExp; key: string }> = [
    { re: /\b(stock|equity|p\/e|earnings|capex|free cash flow|valuation|tesla|nasdaq|sensex|nifty)\b/i, key: 'finance_investing' },
    { re: /\b(robotaxi|operating margin|trailing p\/e|forward p\/e)\b/i, key: 'finance_investing' },
    { re: /\b(coach|training session|lineup|match day|full[- ]back|pressing|tactical)\b/i, key: 'football_coaching' },
    { re: /\b(outlet|store unit economics|cogs|chai|cafe|grab[- ]and[- ]go|footfall)\b/i, key: 'food_fb' },
    { re: /\b(hypothesis|p-value|sample size|methodology|literature review)\b/i, key: 'research_methods' },
    { re: /\b(mrr|churn|cac|ltv|saas|product[- ]market fit)\b/i, key: 'saas_product' },
    { re: /\b(founder|fundraising|seed round|runway)\b/i, key: 'startup_founder' },
  ]

  for (const { re, key } of keywordHints) {
    if (re.test(content)) {
      const role = catalog.find((r) => r.key === key)
      if (role) {
        return {
          key: role.key,
          label: role.label,
          confidence: 0.7,
          rationale: `Capture keywords matched catalog role ${role.key}.`,
        }
      }
    }
  }

  return null
}

async function classifyWithLlm(
  input: ResolveSpecialistRoleInput,
  catalog: SpecialistRoleRow[]
): Promise<ClassifierOutput | null> {
  try {
    const clusterHomologyRules =
      input.agentType === 'synthesiser'
        ? `
CLUSTER HOMOLOGY (synthesiser):
- This capture is a CONNECTED CLUSTER of multiple ideas, not a single thought.
- primary_key = the SHARED CONNECTIVE domain — what the edges / structural homology are about — not the loudest single idea and not a simple theme-count majority if that erases the link.
- secondary: 0–2 other real domains present in the cluster.
- Do NOT flatten a mixed cluster into one VIP domain when ideas genuinely span fields.
`
        : ''

    const msg = await getAnthropic().messages.create({
      model: RESOLVER_MODEL,
      max_tokens: 700,
      messages: [
        {
          role: 'user',
          content: `Classify the specialist domain for this thinker capture.

EXISTING CATALOG (prefer matching these keys; only invent a new key if nothing fits):
${catalogPromptList(catalog)}

PROFILE PRIOR:
- domain_frame: ${input.domainFrame ?? 'null'}
- primary_domain: ${input.primaryDomain ?? 'null'}
- persona: ${(input.persona ?? []).join(', ') || 'null'}
- idea_domain: ${input.ideaDomain ?? 'null'}
- domain_field: ${input.domainField ?? 'null'}

CAPTURE:
"""
${input.captureContent.slice(0, 2500)}
"""

THEMES: ${(input.themes ?? []).join(', ') || 'none'}
GRAPH SNIPPET: ${(input.graphSnippet ?? '').slice(0, 800) || 'none'}
${clusterHomologyRules}
Rules:
- Prefer catalog keys when semantically close (merge > duplicate).
- Capture semantics may OVERRIDE profile prior when the thought is clearly a different domain.
- If truly no domain signal, use key "general".
- New keys: snake_case, precise, no PII.
- secondary: 0–2 additional domains if the capture is hybrid; else [].

Return JSON only:
{
  "primary_key": "string",
  "primary_label": "string",
  "secondary": [{"specialist_role":"string","domain_label":"string"}],
  "confidence": 0.0,
  "rationale": "string",
  "override_profile": true|false,
  "parent_category": "string|null",
  "is_new": true|false
}`,
        },
      ],
    })

    const { text } = extractModelText(msg)
    const parsed = JSON.parse(cleanModelJsonText(text)) as Record<string, unknown>
    const primary_key = String(parsed.primary_key ?? GENERAL_ROLE_KEY).trim()
    const primary_label = String(parsed.primary_label ?? primary_key).trim()
    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.5)))
    const secondary = Array.isArray(parsed.secondary)
      ? (parsed.secondary as SecondarySpecialistRole[])
          .filter((s) => s && typeof s.specialist_role === 'string')
          .map((s) => ({
            specialist_role: slugifyRoleKey(String(s.specialist_role)),
            domain_label: String(s.domain_label ?? s.specialist_role).slice(0, 120),
          }))
          .slice(0, 2)
      : []

    return {
      primary_key: slugifyRoleKey(primary_key),
      primary_label: primary_label.slice(0, 120),
      secondary,
      confidence,
      rationale: String(parsed.rationale ?? '').slice(0, 400),
      override_profile: Boolean(parsed.override_profile),
      parent_category:
        parsed.parent_category != null ? String(parsed.parent_category).slice(0, 64) : null,
      is_new: Boolean(parsed.is_new),
    }
  } catch (err) {
    console.error('[specialist-role] classifyWithLlm failed:', err)
    return null
  }
}

function packSourceForRole(role: SpecialistRoleRow): 'curated' | 'constructed' {
  if (role.curated_pack_id && role.pack_source_default === 'curated') return 'curated'
  return 'constructed'
}

/**
 * Resolve specialist stance for an idea.
 * Resolve-once: returns cached ideas.specialist_stance unless forceRefresh.
 */
export async function resolveSpecialistRole(
  supabase: SupabaseClient,
  input: ResolveSpecialistRoleInput
): Promise<SpecialistStanceResolution> {
  if (!isDomainExpertiseEnabled()) {
    return {
      specialist_role: GENERAL_ROLE_KEY,
      domain_label: 'General',
      secondary_roles: [],
      confidence: 0,
      rationale: 'Domain expertise disabled via DOMAIN_EXPERTISE_V1.',
      profile_prior: input.domainFrame ?? null,
      override: false,
      pack_source: 'curated',
      taxonomy_action: 'matched',
      resolved_at: new Date().toISOString(),
    }
  }

  if (!input.forceRefresh && !input.ephemeral) {
    const cached = await readCachedStance(supabase, input.ideaId)
    if (cached) {
      await recordSighting(supabase, {
        roleKey: cached.specialist_role,
        ideaId: input.ideaId,
        agentType: input.agentType,
        taxonomyAction: 'matched',
      })
      return cached
    }
  }

  const catalog = await loadActiveSpecialistRoles(supabase)
  const profilePrior = input.domainFrame ?? input.primaryDomain ?? null

  let classified = await classifyWithLlm(input, catalog)
  if (!classified) {
    const heuristic = heuristicFromPriors(input, catalog)
    if (heuristic) {
      classified = {
        primary_key: heuristic.key,
        primary_label: heuristic.label,
        secondary: [],
        confidence: heuristic.confidence,
        rationale: heuristic.rationale,
        override_profile: false,
        parent_category: null,
        is_new: false,
      }
    } else {
      classified = {
        primary_key: GENERAL_ROLE_KEY,
        primary_label: 'General',
        secondary: [],
        confidence: 0.4,
        rationale: 'Classifier unavailable; no strong domain signal — using general.',
        override_profile: false,
        parent_category: 'general',
        is_new: false,
      }
    }
  }

  // Prefer catalog match before registering
  const catalogHit = matchCatalogRole(catalog, classified.primary_key, classified.primary_label)
  let role: SpecialistRoleRow
  let taxonomy_action: SpecialistStanceResolution['taxonomy_action']

  if (catalogHit && !classified.is_new) {
    role = catalogHit.role
    taxonomy_action = catalogHit.via === 'key' ? 'matched' : 'merged'
    await bumpSighting(supabase, role.key)
  } else if (catalogHit && classified.is_new) {
    // Model said new but we found a match — merge
    role = catalogHit.role
    taxonomy_action = 'merged'
    await bumpSighting(supabase, role.key)
  } else {
    const registered = await registerOrMergeSpecialistRole(supabase, {
      key: classified.primary_key,
      label: classified.primary_label,
      parentCategory: classified.parent_category,
      confidence: classified.confidence,
      catalog,
    })
    role = registered.role
    taxonomy_action = registered.taxonomy_action
  }

  const stance: SpecialistStanceResolution = {
    specialist_role: role.key,
    domain_label: role.label,
    secondary_roles: classified.secondary.filter((s) => s.specialist_role !== role.key),
    confidence: classified.confidence,
    rationale: classified.rationale,
    profile_prior: profilePrior,
    override: classified.override_profile,
    pack_source: packSourceForRole(role),
    taxonomy_action,
    resolved_at: new Date().toISOString(),
  }

  if (!input.ephemeral) {
    await writeCachedStance(supabase, input.ideaId, stance)
  }

  await recordSighting(supabase, {
    roleKey: stance.specialist_role,
    ideaId: input.ephemeral ? null : input.ideaId,
    agentType: input.agentType,
    taxonomyAction: taxonomy_action,
  })

  // Soft-align domain_field when empty
  if (
    !input.ephemeral &&
    (input.domainField == null || String(input.domainField).trim() === '')
  ) {
    await supabase
      .from('ideas')
      .update({ domain_field: stance.domain_label })
      .eq('id', input.ideaId)
  }

  return stance
}
