import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { getAnthropic } from '@/lib/anthropic/client'
import { isSafePublicUrl } from '@/lib/capture/url-safety'
import {
  buildThinkerProfileContext,
  formatThinkerProfileForAgent,
} from '@/lib/types/thinker-profile'

type ExtractionTier = 'full' | 'preference' | 'generic'

type UserProfileRow = {
  style_fingerprint: Record<string, string> | null
  fingerprint_status: string | null
  persona: string | null
  primary_domain: string | null
  output_type: string | null
  thinking_phase: string | null
  depth_preference: string | null
  evidence_preference: string | null
  founder_stage: string | null
  founder_primary_goal: string | null
  founder_constraint: string | null
  research_depth: string | null
  evidence_type: string | null
  writing_goal: string | null
  topic_domains: string[] | null | undefined
}

function extractArticle(html: string): { title: string; text: string } {
  let title = ''
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (titleMatch) {
    title = titleMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  }

  const ogTitleMatch = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  )
  if (ogTitleMatch?.[1]) {
    title = ogTitleMatch[1].trim()
  }

  const plainText = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, '')
    .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, '')
    .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const body = plainText.slice(0, 14000)
  const text = title ? `Title: ${title}\n\n${body}` : body

  return { title, text: text.slice(0, 14000) }
}

function getTopThemes(themeRows: { themes: string[] | null }[] | null): string[] {
  const counts = new Map<string, number>()

  for (const row of themeRows ?? []) {
    for (const theme of row.themes ?? []) {
      const trimmed = theme.trim()
      if (!trimmed) continue
      counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1)
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([theme]) => theme)
}

function hasPreferenceData(profile: UserProfileRow | null): boolean {
  if (!profile) return false

  const ctx = buildThinkerProfileContext({
    ...profile,
    topic_domains: profile.topic_domains ?? undefined,
  })
  return Boolean(
    ctx.persona?.length ||
      ctx.primary_domain ||
      ctx.output_type?.length ||
      ctx.depth_preference?.length ||
      ctx.evidence_preference?.length ||
      profile.research_depth ||
      profile.evidence_type ||
      profile.writing_goal ||
      (profile.topic_domains?.length ?? 0) > 0
  )
}

function getExtractionTier(profile: UserProfileRow | null): ExtractionTier {
  if (profile?.fingerprint_status === 'ready' && profile.style_fingerprint != null) {
    return 'full'
  }

  if (hasPreferenceData(profile)) {
    return 'preference'
  }

  return 'generic'
}

function buildSystemPrompt(
  tier: ExtractionTier,
  profile: UserProfileRow | null,
  recentIdeas: { raw_content: string }[],
  topThemes: string[]
): string {
  if (tier === 'full') {
    const fingerprintText =
      typeof profile?.style_fingerprint === 'string'
        ? profile.style_fingerprint
        : JSON.stringify(profile?.style_fingerprint ?? {}, null, 2)
    const recentThinking = recentIdeas.map((idea) => idea.raw_content).join('\n\n')
    const themesText = topThemes.length > 0 ? topThemes.join(', ') : 'None identified yet'

    return `Thinker profile:
${fingerprintText}

Current thinking:
Recent ideas:
${recentThinking || 'None yet'}

Top themes: ${themesText}

Extract 3-5 ideas from this article that THIS thinker would find useful or worth developing. Ideas must be relevant to their existing thinking and written in THEIR voice — the way they would have noted it down, not a summary. Each idea is 1-3 sentences, standalone, specific enough to spark connections. Output ONLY valid JSON: {"ideas": ["idea 1", "idea 2"]}`
  }

  if (tier === 'preference') {
    const thinkerBlock = formatThinkerProfileForAgent(
      buildThinkerProfileContext(
        profile
          ? {
              ...profile,
              topic_domains: profile.topic_domains ?? undefined,
            }
          : null
      )
    )
    const topics =
      profile?.topic_domains?.length ? profile.topic_domains.join(', ') : 'Not specified'
    const recentThinking = recentIdeas.map((idea) => idea.raw_content).join('\n\n')

    return `${thinkerBlock}
- Topic domains: ${topics}

Recent ideas:
${recentThinking || 'None yet'}

Extract 3-5 ideas relevant to this thinker's stated interests. Write each idea as a standalone thought they would find worth keeping. Output ONLY valid JSON: {"ideas": ["idea 1", "idea 2"]}`
  }

  return `Extract 3-5 of the most insightful, non-obvious ideas from this article. Each idea should be 1-3 sentences, standalone, specific enough to spark connections in a knowledge graph. Not a summary — the ideas worth keeping. Output ONLY valid JSON: {"ideas": ["idea 1", "idea 2"]}`
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const url: string = body?.url?.trim()
  if (!url) return NextResponse.json({ error: 'No URL provided' }, { status: 400 })

  if (!(await isSafePublicUrl(url))) {
    return NextResponse.json(
      { error: "That URL can't be fetched — check it's a public web address." },
      { status: 400 }
    )
  }

  const [{ data: profile }, { data: recentIdeas }, { data: themeRows }] = await Promise.all([
    supabase
      .from('user_profiles')
      .select(
        `style_fingerprint, fingerprint_status,
         persona, primary_domain, output_type, thinking_phase,
         depth_preference, evidence_preference,
         founder_stage, founder_primary_goal, founder_constraint,
         research_depth, evidence_type, writing_goal, topic_domains`
      )
      .eq('user_id', user.id)
      .maybeSingle(),
    excludePendingDeleteIdeas(
      supabase.from('ideas').select('raw_content, created_at').eq('user_id', user.id)
    )
      .order('created_at', { ascending: false })
      .limit(5),
    excludePendingDeleteIdeas(
      supabase.from('ideas').select('themes').eq('user_id', user.id)
    ),
  ])

  const tier = getExtractionTier(profile as UserProfileRow | null)
  const topThemes = getTopThemes(themeRows as { themes: string[] | null }[] | null)
  const systemPrompt = buildSystemPrompt(
    tier,
    profile as UserProfileRow | null,
    recentIdeas ?? [],
    topThemes
  )

  let html: string
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AEVRON/1.0)' },
      signal: AbortSignal.timeout(10000),
    })
    html = await res.text()
  } catch {
    return NextResponse.json(
      { error: 'Could not fetch URL — check it is publicly accessible' },
      { status: 400 }
    )
  }

  const { text } = extractArticle(html)

  const msg = await getAnthropic().messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1000,
    system: systemPrompt,
    messages: [{ role: 'user', content: text }],
  })

  const raw = msg.content.find((block) => block.type === 'text')?.text ?? '{}'
  const clean = raw.replace(/```json\n?|\n?```/g, '').trim()

  let extracted: { ideas: string[] }
  try {
    extracted = JSON.parse(clean)
  } catch {
    console.error('[capture/url] parse failed. Raw:', raw)
    return NextResponse.json({ error: 'Failed to extract ideas' }, { status: 500 })
  }

  const ideas = (extracted.ideas ?? []).slice(0, 5)

  return NextResponse.json({
    ideas,
    tier,
    url,
    source_url: url,
  })
}
