import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isSafePublicUrl } from '@/lib/capture/url-safety'
import { ATTACHMENT_TEXT_CAP } from '@/lib/exploration/session-attachments'

export const runtime = 'nodejs'
export const maxDuration = 30

const FETCH_TIMEOUT_MS = 8_000
const FETCH_MAX_BYTES = 1_500_000

function extractArticle(html: string): { title: string; text: string } {
  let title = ''
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (titleMatch) {
    title = titleMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  }
  const ogTitleMatch = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  )
  if (ogTitleMatch?.[1]) title = ogTitleMatch[1].trim()

  const plainText = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, '')
    .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, '')
    .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const body = plainText.slice(0, ATTACHMENT_TEXT_CAP)
  const text = title ? `Title: ${title}\n\n${body}` : body
  return { title, text: text.slice(0, ATTACHMENT_TEXT_CAP) }
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null
  const url = typeof body?.url === 'string' ? body.url.trim() : ''
  if (!url) return NextResponse.json({ error: 'Missing url' }, { status: 400 })
  if (!(await isSafePublicUrl(url))) {
    return NextResponse.json({ error: 'That URL cannot be fetched' }, { status: 400 })
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { Accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' },
    })
    if (!res.ok) {
      return NextResponse.json({ error: 'Could not fetch that page' }, { status: 400 })
    }
    const contentType = res.headers.get('content-type') ?? ''
    if (/audio\/|video\/|application\/pdf/i.test(contentType)) {
      return NextResponse.json({ error: 'This link is not readable text' }, { status: 400 })
    }
    const length = Number(res.headers.get('content-length') ?? 0)
    if (length > FETCH_MAX_BYTES) {
      return NextResponse.json({ error: 'That page is too large' }, { status: 400 })
    }
    const raw = await res.text()
    if (raw.length > FETCH_MAX_BYTES) {
      return NextResponse.json({ error: 'That page is too large' }, { status: 400 })
    }
    const extracted = contentType.includes('text/html') || raw.includes('<html')
      ? extractArticle(raw)
      : { title: url, text: raw.replace(/\s+/g, ' ').trim().slice(0, ATTACHMENT_TEXT_CAP) }
    if (!extracted.text.trim()) {
      return NextResponse.json({ error: 'No text found at that URL' }, { status: 400 })
    }
    return NextResponse.json({
      title: extracted.title || url,
      text: extracted.text,
    })
  } catch {
    return NextResponse.json({ error: 'Could not fetch that page' }, { status: 400 })
  } finally {
    clearTimeout(timer)
  }
}
