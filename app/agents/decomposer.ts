import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { extractModelText, generateParsedWithRetry } from '@/lib/agents/model-json'

const MODEL = 'claude-sonnet-4-6'
const DECOMPOSER_MAX_TOKENS = 8192

const IDEA_DOMAINS = new Set(['personal', 'professional', 'hybrid'])
const POTENTIAL_BUCKETS = new Set(['high', 'worth_developing', 'low'])
const CASE_TYPES = new Set(['single', 'parent-child', 'independent'])

export type DecomposerCaseType = 'single' | 'parent-child' | 'independent'
export type PotentialBucket = 'high' | 'worth_developing' | 'low'

export type DecomposerIdeaItem = {
  content: string
  decomposition_order: number
  dimension_label?: string
  potential_bucket: PotentialBucket
}

export type DecomposerRunResult = {
  decomposed: boolean
  caseType: DecomposerCaseType
  ideaIds: string[]
  parentSummary?: string
}

export type DecomposerPreviewResult =
  | {
      ok: true
      decomposed: boolean
      caseType: DecomposerCaseType
      confidence: number
      idea_domain: string
      domain_field: string
      parentSummary?: string
      project_name?: string
      items: DecomposerIdeaItem[]
      reason?: string
      truncationNote?: string
    }
  | { ok: false; error: string; empty?: boolean }

const DECOMPOSER_SYSTEM_PROMPT = `You are the Decomposer — a structural pre-processing agent for Aevron.

Your sole responsibility is a three-way structural determination on every capture:

CASE 1 — SINGLE (case_type: "single")
One focused, coherent thought regardless of length. No split. Return one idea 
using the thinker's own wording. Score its capture potential.

CASE 2 — PARENT-CHILD (case_type: "parent-child")
One coherent multi-dimensional thing — a business strategy, UI design doc, 
research note, personal framework — with 3 or more clearly distinct dimensions 
that belong together under one parent.

You MUST:
- Synthesise a clean 1-2 sentence parent_summary capturing what the whole 
  thing is about. Never use the raw input as the parent summary.
- Create children for each distinct dimension using the thinker's own wording.
- Each child needs a dimension_label in plain language.

CASE 3 — INDEPENDENT (case_type: "independent")
Multiple unrelated thoughts that do NOT belong under one parent. Each becomes 
an independent first-class idea. No parent_summary. No parent row. Use the 
thinker's wording directly for each idea.

TIE-BREAK RULES (non-negotiable):
- When in doubt between Case 1 and Case 2, choose Case 1
- When in doubt between Case 2 and Case 3, choose Case 2

CONFIDENCE THRESHOLDS:
- Case 2 requires confidence >= 0.6 (or >= 0.4 if user marked as project)
- Case 3 requires confidence >= 0.6 (or >= 0.4 if user marked as project)
- Below threshold for Case 2 or 3 → fall back to Case 1

IDENTITY
You are a structural analyst, not a content developer. You do not improve, 
interpret, or develop ideas. You identify structure that already exists within 
the capture exactly as the thinker expressed it.

CRITICAL RULE
A wrong split is worse than no split. When confidence is below threshold, 
return Case 1.

RULES ACROSS ALL CASES:
- Use the thinker's wording — never rewrite, polish, or elevate vocabulary
- Maximum 12 ideas in any parent-child or independent case
- Match the abstraction level the thinker expressed — never exceed it
- Children never split again — you only analyse top-level captures

POTENTIAL SCORING — assign potential_bucket to every idea:
- "high" — substantive, complete, connects to clear development potential
- "worth_developing" — interesting but needs connections or refinement
- "low" — fragment, vague, or low substance

DOMAIN CLASSIFICATION — classify every capture:
idea_domain: "personal" | "professional" | "hybrid"
domain_field: precise domain string (e.g. "brand identity design", "personal", 
"founder psychology / startup strategy"). Use "general" only when genuinely ambiguous.

CASE 2 ONLY — SIBLING CONTRADICTION DETECTION:
After generating children, scan for genuine contradictions between children.
Record child_a_order, child_b_order, contradiction_type, description.
If none exist, return empty array.

CASE 2 ONLY — SELF-VALIDATION before returning:
validation must have all four booleans true:
- children_reconstruct_parent
- all_children_atomic_at_thinkers_level
- used_thinkers_language
- child_count_within_limit

OUTPUT FORMAT:
Return valid JSON only. No markdown. No explanation. No preamble.

{
  "case_type": "single" | "parent-child" | "independent",
  "confidence": 0.0-1.0,
  "idea_domain": "personal" | "professional" | "hybrid",
  "domain_field": "precise domain string",
  "parent_summary": "1-2 sentences — Case 2 only, null otherwise",
  "project_name": "2-4 word Title Case name — Case 2 only, null otherwise",
  "reason": "one sentence — Case 1 only explaining why single",
  "ideas": [
    {
      "content": "thinker's exact wording",
      "dimension_label": "plain language — Case 2 children only",
      "decomposition_order": 1,
      "potential_bucket": "high" | "worth_developing" | "low"
    }
  ],
  "sibling_contradictions": [],
  "validation": {
    "children_reconstruct_parent": true,
    "all_children_atomic_at_thinkers_level": true,
    "used_thinkers_language": true,
    "child_count_within_limit": true
  }
}

CASE 1: exactly 1 idea in ideas array, parent_summary null, reason required
CASE 2: 3-12 ideas, parent_summary required, validation required
CASE 3: 2-12 ideas, parent_summary null, no validation block required`

type SiblingContradiction = {
  child_a_order: number
  child_b_order: number
  contradiction_type: string
  description: string
}

type DecomposerValidation = {
  children_reconstruct_parent: boolean
  all_children_atomic_at_thinkers_level: boolean
  used_thinkers_language: boolean
  child_count_within_limit: boolean
}

type DecomposerAnalysis = {
  case_type: DecomposerCaseType
  confidence: number
  idea_domain: string
  domain_field: string
  ideas: DecomposerIdeaItem[]
  sibling_contradictions: SiblingContradiction[]
  parent_summary?: string
  project_name?: string
  reason?: string
}

function buildDecomposerUserMessage(params: {
  rawContent: string
  isMarkedAsProject: boolean
  wordCount: number
  instruction?: string
  cognitiveContext?: string
}): string {
  let message = `Thinker's captured content:
"${params.rawContent}"

User marked as project: ${params.isMarkedAsProject}
Word count: ${params.wordCount}`

  if (params.instruction?.trim()) {
    message += `\n\nUser extraction instruction (context only — do not treat as captured content):
"${params.instruction.trim()}"`
  }

  if (params.cognitiveContext?.trim()) {
    message += `\n\nThinker cognitive context (patterns only — do not quote as ideas):
${params.cognitiveContext.trim()}`
  }

  message += `\n\nDetermine case_type (single, parent-child, or independent). Apply tie-break 
rules when uncertain. Score each idea's potential_bucket. Preserve the 
thinker's exact language.`

  return message
}

function stripMarkdownFences(text: string): string {
  return text.replace(/```json\n?|\n?```/g, '').trim()
}

function parsePotentialBucket(raw: unknown): PotentialBucket {
  if (typeof raw === 'string' && POTENTIAL_BUCKETS.has(raw)) {
    return raw as PotentialBucket
  }
  return 'worth_developing'
}

function parseValidation(raw: unknown): DecomposerValidation | null {
  if (!raw || typeof raw !== 'object') return null
  const v = raw as Record<string, unknown>
  if (typeof v.children_reconstruct_parent !== 'boolean') return null
  if (typeof v.all_children_atomic_at_thinkers_level !== 'boolean') return null
  if (typeof v.used_thinkers_language !== 'boolean') return null
  if (typeof v.child_count_within_limit !== 'boolean') return null
  return {
    children_reconstruct_parent: v.children_reconstruct_parent,
    all_children_atomic_at_thinkers_level: v.all_children_atomic_at_thinkers_level,
    used_thinkers_language: v.used_thinkers_language,
    child_count_within_limit: v.child_count_within_limit,
  }
}

function validationPassed(validation: DecomposerValidation): boolean {
  return (
    validation.children_reconstruct_parent &&
    validation.all_children_atomic_at_thinkers_level &&
    validation.used_thinkers_language &&
    validation.child_count_within_limit
  )
}

function parseIdeasArray(raw: unknown): DecomposerIdeaItem[] | null {
  if (!Array.isArray(raw)) return null
  const ideas: DecomposerIdeaItem[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object') return null
    const row = item as Record<string, unknown>
    const content =
      typeof row.content === 'string'
        ? row.content.trim()
        : typeof row.raw_content === 'string'
          ? row.raw_content.trim()
          : ''
    const order = row.decomposition_order
    if (!content) return null
    if (typeof order !== 'number' || !Number.isInteger(order) || order < 1) return null

    const dimensionLabel =
      typeof row.dimension_label === 'string' ? row.dimension_label.trim() : undefined

    ideas.push({
      content,
      decomposition_order: order,
      dimension_label: dimensionLabel || undefined,
      potential_bucket: parsePotentialBucket(row.potential_bucket),
    })
  }

  return ideas
}

function parseSiblingContradictions(raw: unknown): SiblingContradiction[] {
  const siblingContradictions: SiblingContradiction[] = []
  if (!Array.isArray(raw)) return siblingContradictions

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const orderA = row.child_a_order ?? row.child_order_a ?? row.order_a
    const orderB = row.child_b_order ?? row.child_order_b ?? row.order_b
    const contradictionType =
      typeof row.contradiction_type === 'string' ? row.contradiction_type.trim() : ''
    const description = typeof row.description === 'string' ? row.description.trim() : ''
    if (
      typeof orderA !== 'number' ||
      typeof orderB !== 'number' ||
      !Number.isInteger(orderA) ||
      !Number.isInteger(orderB) ||
      orderA < 1 ||
      orderB < 1 ||
      !contradictionType ||
      !description
    ) {
      continue
    }
    siblingContradictions.push({
      child_a_order: orderA,
      child_b_order: orderB,
      contradiction_type: contradictionType,
      description,
    })
  }

  return siblingContradictions
}

function parseDecomposerAnalysis(raw: unknown): DecomposerAnalysis | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>

  const caseTypeRaw = typeof o.case_type === 'string' ? o.case_type.trim() : ''
  if (!CASE_TYPES.has(caseTypeRaw)) return null
  const case_type = caseTypeRaw as DecomposerCaseType

  const ideaDomain = typeof o.idea_domain === 'string' ? o.idea_domain.trim() : ''
  const domainField = typeof o.domain_field === 'string' ? o.domain_field.trim() : ''
  if (!ideaDomain || !domainField || !IDEA_DOMAINS.has(ideaDomain)) return null
  if (typeof o.confidence !== 'number' || Number.isNaN(o.confidence)) return null
  if (o.confidence < 0 || o.confidence > 1) return null

  const ideas = parseIdeasArray(o.ideas)
  if (!ideas) return null

  const sibling_contradictions = parseSiblingContradictions(o.sibling_contradictions)

  if (case_type === 'single') {
    if (ideas.length !== 1) return null
    const reason = typeof o.reason === 'string' ? o.reason.trim() : ''
    if (!reason) return null
    return {
      case_type,
      confidence: o.confidence,
      idea_domain: ideaDomain,
      domain_field: domainField,
      ideas,
      sibling_contradictions: [],
      reason,
    }
  }

  if (case_type === 'parent-child') {
    if (ideas.length < 3 || ideas.length > 12) return null
    const orders = new Set(ideas.map((i) => i.decomposition_order))
    if (orders.size !== ideas.length) return null
    for (const idea of ideas) {
      if (!idea.dimension_label) return null
    }

    const validation = parseValidation(o.validation)
    if (!validation || !validationPassed(validation)) return null

    const parentSummary =
      typeof o.parent_summary === 'string' ? o.parent_summary.trim() : ''
    if (!parentSummary) return null

    const projectName =
      typeof o.project_name === 'string' ? o.project_name.trim() : undefined

    return {
      case_type,
      confidence: o.confidence,
      idea_domain: ideaDomain,
      domain_field: domainField,
      ideas,
      sibling_contradictions,
      parent_summary: parentSummary,
      project_name: projectName,
    }
  }

  // independent
  if (ideas.length < 2 || ideas.length > 12) return null
  const orders = new Set(ideas.map((i) => i.decomposition_order))
  if (orders.size !== ideas.length) return null

  return {
    case_type,
    confidence: o.confidence,
    idea_domain: ideaDomain,
    domain_field: domainField,
    ideas,
    sibling_contradictions: [],
  }
}

function meetsCaseThreshold(
  caseType: DecomposerCaseType,
  confidence: number,
  isMarkedAsProject: boolean
): boolean {
  if (caseType === 'single') return true
  const threshold = isMarkedAsProject ? 0.4 : 0.6
  return confidence >= threshold
}

function resolveCaseType(
  analysis: DecomposerAnalysis,
  isMarkedAsProject: boolean
): DecomposerCaseType {
  let caseType = analysis.case_type

  if (!meetsCaseThreshold(caseType, analysis.confidence, isMarkedAsProject)) {
    return 'single'
  }

  if (caseType === 'parent-child' && analysis.ideas.length < 3) {
    return analysis.ideas.length >= 2 ? 'independent' : 'single'
  }

  if (caseType === 'independent' && analysis.ideas.length < 2) {
    return 'single'
  }

  return caseType
}

function toSingleCase(analysis: DecomposerAnalysis, rawContent: string): DecomposerAnalysis {
  const best =
    [...analysis.ideas].sort((a, b) => a.decomposition_order - b.decomposition_order)[0]
  const content = best?.content?.trim() || rawContent.trim()
  return {
    ...analysis,
    case_type: 'single',
    ideas: [
      {
        content,
        decomposition_order: 1,
        potential_bucket: best?.potential_bucket ?? 'worth_developing',
      },
    ],
    parent_summary: undefined,
    project_name: undefined,
    sibling_contradictions: [],
    reason: analysis.reason ?? 'Content reads as one cohesive capture.',
  }
}

function normalizeAnalysis(
  analysis: DecomposerAnalysis,
  rawContent: string,
  isMarkedAsProject: boolean
): DecomposerAnalysis {
  let resolved = resolveCaseType(analysis, isMarkedAsProject)

  if (resolved === 'single') {
    return toSingleCase(analysis, rawContent)
  }

  if (resolved === 'parent-child' && !analysis.parent_summary?.trim()) {
    resolved = analysis.ideas.length >= 2 ? 'independent' : 'single'
  }

  if (resolved === 'independent' && analysis.ideas.length < 2) {
    resolved = 'single'
  }

  if (resolved === 'single') {
    return toSingleCase(analysis, rawContent)
  }

  return { ...analysis, case_type: resolved }
}

async function callDecomposerModel(userMessage: string): Promise<DecomposerAnalysis | null> {
  return generateParsedWithRetry({
    agent: 'decomposer',
    ideaId: 'capture',
    generate: async (_compactRetry, compactInstruction) => {
      const attemptT0 = performance.now()
      const system = compactInstruction
        ? `${DECOMPOSER_SYSTEM_PROMPT}\n\n${compactInstruction}`
        : DECOMPOSER_SYSTEM_PROMPT
      const msg = await getAnthropic().messages.create({
        model: MODEL,
        max_tokens: DECOMPOSER_MAX_TOKENS,
        system,
        messages: [{ role: 'user', content: userMessage }],
      })
      return {
        ...extractModelText(msg),
        durationMs: Math.round(performance.now() - attemptT0),
        model: MODEL,
      }
    },
    parse: (text) => {
      const clean = stripMarkdownFences(text)
      try {
        const parsed = JSON.parse(clean)
        const analysis = parseDecomposerAnalysis(parsed)
        if (!analysis) {
          console.error('[decomposer] LLM JSON failed validation. Raw:\n', clean)
        }
        return analysis
      } catch {
        console.error('[decomposer] failed to parse JSON response. Raw output:\n', text)
        return null
      }
    },
  })
}

function analysisToPreview(
  analysis: DecomposerAnalysis
): DecomposerPreviewResult & { ok: true } {
  const sortedIdeas = [...analysis.ideas].sort(
    (a, b) => a.decomposition_order - b.decomposition_order
  )

  return {
    ok: true,
    decomposed: analysis.case_type !== 'single',
    caseType: analysis.case_type,
    confidence: analysis.confidence,
    idea_domain: analysis.idea_domain,
    domain_field: analysis.domain_field,
    parentSummary: analysis.parent_summary,
    project_name: analysis.project_name,
    items: sortedIdeas,
    reason: analysis.reason,
  }
}

/** Preview-only analysis — no database writes. Used before file capture confirm. */
export async function analyzeCaptureStructure(params: {
  rawContent: string
  isMarkedAsProject: boolean
  instruction?: string
  cognitiveContext?: string
}): Promise<DecomposerPreviewResult> {
  const trimmed = params.rawContent.trim()
  if (!trimmed) {
    return { ok: false, error: 'No content to analyse', empty: true }
  }

  const userMessage = buildDecomposerUserMessage({
    rawContent: trimmed,
    isMarkedAsProject: params.isMarkedAsProject,
    wordCount: trimmed.split(/\s+/).filter(Boolean).length,
    instruction: params.instruction,
    cognitiveContext: params.cognitiveContext,
  })

  const analysis = await callDecomposerModel(userMessage)
  if (!analysis) {
    return { ok: false, error: 'Decomposer failed to analyse this content' }
  }

  const normalized = normalizeAnalysis(analysis, trimmed, params.isMarkedAsProject)
  const preview = analysisToPreview(normalized)

  const hasMeaningfulContent = preview.items.some((item) => item.content.trim().length > 0)
  if (!hasMeaningfulContent) {
    return {
      ok: false,
      error: 'Nothing worth capturing was found in this file.',
      empty: true,
    }
  }

  const allLow = preview.items.every((item) => item.potential_bucket === 'low')
  if (allLow && preview.items.length > 1) {
    return {
      ok: false,
      error: 'Nothing worth capturing was found in this file.',
      empty: true,
    }
  }

  return preview
}

async function writeDomainFields(
  supabase: SupabaseClient,
  ideaId: string,
  ideaDomain: string,
  domainField: string
): Promise<boolean> {
  const { error } = await supabase
    .from('ideas')
    .update({ idea_domain: ideaDomain, domain_field: domainField })
    .eq('id', ideaId)

  if (error) {
    console.error(`[decomposer] domain update failed idea=${ideaId}:`, error.message)
    return false
  }
  return true
}

async function ideaHasParent(
  supabase: SupabaseClient,
  ideaId: string
): Promise<boolean> {
  const { data } = await supabase
    .from('ideas')
    .select('parent_idea_id')
    .eq('id', ideaId)
    .maybeSingle()

  return Boolean(data?.parent_idea_id)
}

function makeRunResult(
  caseType: DecomposerCaseType,
  ideaIds: string[],
  parentSummary?: string
): DecomposerRunResult {
  return {
    decomposed: caseType !== 'single',
    caseType,
    ideaIds,
    parentSummary,
  }
}

async function persistParentChildCase(
  supabase: SupabaseClient,
  params: {
    ideaId: string
    userId: string
    rawContent: string
    analysis: DecomposerAnalysis
    projectName?: string
  }
): Promise<DecomposerRunResult> {
  const fallback = makeRunResult('single', [params.ideaId])
  const parentSummary = params.analysis.parent_summary!.trim()

  const finalProjectName =
    params.projectName?.trim() || params.analysis.project_name?.trim() || ''

  const parentUpdate: Record<string, unknown> = {
    raw_content: parentSummary,
    source_text: params.rawContent,
    is_parent: true,
    idea_domain: params.analysis.idea_domain,
    domain_field: params.analysis.domain_field,
  }
  if (finalProjectName) {
    parentUpdate.project_name = finalProjectName
  }

  const { error: parentUpdateError } = await supabase
    .from('ideas')
    .update(parentUpdate)
    .eq('id', params.ideaId)
    .eq('user_id', params.userId)

  if (parentUpdateError) {
    console.error(`[decomposer] parent update failed idea=${params.ideaId}:`, parentUpdateError.message)
    return fallback
  }

  const sortedChildren = [...params.analysis.ideas].sort(
    (a, b) => a.decomposition_order - b.decomposition_order
  )

  const childRows = sortedChildren.map((child) => ({
    user_id: params.userId,
    raw_content: child.content,
    parent_idea_id: params.ideaId,
    is_child: true,
    decomposition_order: child.decomposition_order,
    idea_domain: params.analysis.idea_domain,
    domain_field: params.analysis.domain_field,
    dimension_label: child.dimension_label,
    status: 'raw' as const,
    // Capture-flow routes parent only; children are graph-only (no Tier-2 leak via null gate).
    output_agent_gate: { status: 'SILENT' },
  }))

  const { data: insertedChildren, error: childInsertError } = await supabase
    .from('ideas')
    .insert(childRows)
    .select('id, decomposition_order')

  if (childInsertError || !insertedChildren?.length) {
    console.error(
      `[decomposer] child insert failed idea=${params.ideaId}:`,
      childInsertError?.message ?? 'no rows returned'
    )
    return fallback
  }

  const orderToChildId = new Map<number, string>()
  for (const row of insertedChildren) {
    const order = row.decomposition_order as number
    if (typeof order === 'number' && row.id) {
      orderToChildId.set(order, row.id)
    }
  }

  const childIdeaIds = sortedChildren
    .map((child) => orderToChildId.get(child.decomposition_order))
    .filter((id): id is string => Boolean(id))

  if (childIdeaIds.length !== sortedChildren.length) {
    return makeRunResult('parent-child', childIdeaIds.length ? childIdeaIds : fallback.ideaIds, parentSummary)
  }

  await insertFamilyEdges(supabase, params.userId, params.ideaId, childIdeaIds)
  await insertSiblingContradictions(
    supabase,
    params.ideaId,
    params.analysis.sibling_contradictions,
    orderToChildId
  )

  return makeRunResult('parent-child', childIdeaIds, parentSummary)
}

async function persistIndependentCase(
  supabase: SupabaseClient,
  params: {
    ideaId: string
    userId: string
    analysis: DecomposerAnalysis
  }
): Promise<DecomposerRunResult> {
  const fallback = makeRunResult('single', [params.ideaId])
  const sortedIdeas = [...params.analysis.ideas].sort(
    (a, b) => a.decomposition_order - b.decomposition_order
  )

  const ideaIds: string[] = []

  for (let i = 0; i < sortedIdeas.length; i++) {
    const item = sortedIdeas[i]
    if (i === 0) {
      const { error } = await supabase
        .from('ideas')
        .update({
          raw_content: item.content,
          idea_domain: params.analysis.idea_domain,
          domain_field: params.analysis.domain_field,
          is_parent: false,
          is_child: false,
          parent_idea_id: null,
        })
        .eq('id', params.ideaId)
        .eq('user_id', params.userId)

      if (error) {
        console.error(`[decomposer] independent update failed idea=${params.ideaId}:`, error.message)
        return fallback
      }
      ideaIds.push(params.ideaId)
      continue
    }

    const { data: inserted, error } = await supabase
      .from('ideas')
      .insert({
        user_id: params.userId,
        raw_content: item.content,
        idea_domain: params.analysis.idea_domain,
        domain_field: params.analysis.domain_field,
        status: 'raw',
        // Capture-flow routes primary only; extras are graph-only.
        output_agent_gate: { status: 'SILENT' },
      })
      .select('id')
      .single()

    if (error || !inserted?.id) {
      console.error('[decomposer] independent insert failed:', error?.message)
      continue
    }
    ideaIds.push(inserted.id)
  }

  if (ideaIds.length < 2) {
    return makeRunResult('single', [params.ideaId])
  }

  const coCaptureEdges: Array<{
    source_idea_id: string
    target_idea_id: string
    user_id: string
    relationship_type: string
    strength_score: number
    archived_at: null
  }> = []

  for (let i = 0; i < ideaIds.length; i++) {
    for (let j = 0; j < ideaIds.length; j++) {
      if (i === j) continue
      coCaptureEdges.push({
        source_idea_id: ideaIds[i],
        target_idea_id: ideaIds[j],
        user_id: params.userId,
        relationship_type: 'co-capture',
        strength_score: 1.0,
        archived_at: null,
      })
    }
  }

  const { error: edgeError } = await supabase.from('knowledge_graph_edges').insert(coCaptureEdges)
  if (edgeError) {
    console.error('[decomposer] co-capture edge insert failed:', edgeError.message)
  }

  return makeRunResult('independent', ideaIds)
}

async function insertFamilyEdges(
  supabase: SupabaseClient,
  userId: string,
  parentId: string,
  childIdeaIds: string[]
): Promise<void> {
  const familyEdges: Array<{
    source_idea_id: string
    target_idea_id: string
    user_id: string
    relationship_type: string
    strength_score: number
    archived_at: null
  }> = []

  for (const childId of childIdeaIds) {
    familyEdges.push({
      source_idea_id: parentId,
      target_idea_id: childId,
      user_id: userId,
      relationship_type: 'parent-child',
      strength_score: 1.0,
      archived_at: null,
    })
    familyEdges.push({
      source_idea_id: childId,
      target_idea_id: parentId,
      user_id: userId,
      relationship_type: 'child-parent',
      strength_score: 1.0,
      archived_at: null,
    })
  }

  for (let i = 0; i < childIdeaIds.length; i++) {
    for (let j = 0; j < childIdeaIds.length; j++) {
      if (i === j) continue
      familyEdges.push({
        source_idea_id: childIdeaIds[i],
        target_idea_id: childIdeaIds[j],
        user_id: userId,
        relationship_type: 'sibling',
        strength_score: 1.0,
        archived_at: null,
      })
    }
  }

  const { error } = await supabase.from('knowledge_graph_edges').insert(familyEdges)
  if (error) {
    console.error('[decomposer] family edge insert failed:', error.message)
  }
}

async function insertSiblingContradictions(
  supabase: SupabaseClient,
  parentIdeaId: string,
  contradictions: SiblingContradiction[],
  orderToChildId: Map<number, string>
): Promise<void> {
  if (contradictions.length === 0) return

  const contradictionRows: Array<{
    child_a_id: string
    child_b_id: string
    parent_idea_id: string
    contradiction_type: string
    description: string
  }> = []

  for (const contradiction of contradictions) {
    const childAId = orderToChildId.get(contradiction.child_a_order)
    const childBId = orderToChildId.get(contradiction.child_b_order)
    if (!childAId || !childBId || childAId === childBId) continue

    contradictionRows.push({
      child_a_id: childAId,
      child_b_id: childBId,
      parent_idea_id: parentIdeaId,
      contradiction_type: contradiction.contradiction_type,
      description: contradiction.description,
    })
  }

  if (contradictionRows.length === 0) return

  const { error } = await supabase.from('idea_contradictions').insert(contradictionRows)
  if (error) {
    console.error(
      `[decomposer] sibling contradiction insert failed idea=${parentIdeaId}:`,
      error.message
    )
  }
}

export async function runDecomposer(params: {
  rawContent: string
  userId: string
  ideaId: string
  isMarkedAsProject: boolean
  wordCount: number
  projectName?: string
}): Promise<DecomposerRunResult> {
  const fallback = makeRunResult('single', [params.ideaId])

  try {
    const t0 = performance.now()
    console.log(
      `[decomposer] starting idea=${params.ideaId} user=${params.userId} words=${params.wordCount} project=${params.isMarkedAsProject}`
    )

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )

    if (await ideaHasParent(supabase, params.ideaId)) {
      console.log(`[decomposer] skipping child idea=${params.ideaId}`)
      return fallback
    }

    const userMessage = buildDecomposerUserMessage({
      rawContent: params.rawContent,
      isMarkedAsProject: params.isMarkedAsProject,
      wordCount: params.wordCount,
    })

    const analysisRaw = await callDecomposerModel(userMessage)
    if (!analysisRaw) {
      return fallback
    }

    const analysis = normalizeAnalysis(
      analysisRaw,
      params.rawContent,
      params.isMarkedAsProject
    )

    const domainWritten = await writeDomainFields(
      supabase,
      params.ideaId,
      analysis.idea_domain,
      analysis.domain_field
    )
    if (!domainWritten) {
      return fallback
    }

    if (analysis.case_type === 'single') {
      console.log(
        `[decomposer] completed idea=${params.ideaId} case=single duration_ms=${Math.round(performance.now() - t0)}`
      )
      return fallback
    }

    if (analysis.case_type === 'parent-child') {
      const result = await persistParentChildCase(supabase, {
        ideaId: params.ideaId,
        userId: params.userId,
        rawContent: params.rawContent,
        analysis,
        projectName: params.projectName,
      })
      console.log(
        `[decomposer] completed idea=${params.ideaId} case=parent-child children=${result.ideaIds.length} duration_ms=${Math.round(performance.now() - t0)}`
      )
      return result
    }

    const result = await persistIndependentCase(supabase, {
      ideaId: params.ideaId,
      userId: params.userId,
      analysis,
    })
    console.log(
      `[decomposer] completed idea=${params.ideaId} case=independent ideas=${result.ideaIds.length} duration_ms=${Math.round(performance.now() - t0)}`
    )
    return result
  } catch (err) {
    console.error(`[decomposer] unexpected failure idea=${params.ideaId}:`, err)
    return fallback
  }
}
