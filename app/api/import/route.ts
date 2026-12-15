import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { detectImportSourceType, runImporter } from '@/app/agents/importer'
import { formatImportDbError } from '@/lib/import/db-errors'
import { trackFireAndForget } from '@/lib/agents/track-fire-and-forget'
import { keepImportAsSource } from '@/lib/import/keep-as-source'
import { extractExpressionSampleText } from '@/lib/extract-expression-sample'

export const maxDuration = 300

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const pastedText = formData.get('text') as string | null
    const mode = formData.get('mode') === 'source' ? 'source' : 'history'

    if (mode === 'source') {
      const threadId = typeof formData.get('thread_id') === 'string' ? String(formData.get('thread_id')) : null
      const newTitle = typeof formData.get('new_thread_title') === 'string'
        ? String(formData.get('new_thread_title'))
        : null
      let bytes: ArrayBuffer
      let fileName: string
      if (file) {
        bytes = await file.arrayBuffer()
        fileName = file.name
      } else if (pastedText?.trim()) {
        const encoded = new TextEncoder().encode(pastedText.trim())
        bytes = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength)
        fileName = 'pasted_text.txt'
      } else {
        return NextResponse.json({ error: 'No content provided' }, { status: 400 })
      }
      const kept = await keepImportAsSource({
        supabase,
        userId: user.id,
        fileName,
        bytes,
        threadId,
        newTitle,
      })
      if (!kept.ok) return NextResponse.json({ error: kept.error }, { status: kept.status })
      return NextResponse.json({
        mode: 'source',
        idea_id: kept.ideaId,
        thread_id: kept.threadId,
        truncated: kept.truncated,
      })
    }

    let content = ''
    let fileName = 'pasted_text'
    let sourceType = detectImportSourceType(fileName, '')

    if (file) {
      const MAX_IMPORT_BYTES = 10 * 1024 * 1024
      if (file.size > MAX_IMPORT_BYTES) {
        return NextResponse.json(
          { error: 'File too large. Maximum size is 10MB for import.' },
          { status: 413 }
        )
      }
      const ext = file.name.split('.').pop()?.toLowerCase()
      if (ext === 'pdf' || ext === 'docx') {
        const extracted = await extractExpressionSampleText(file.name, await file.arrayBuffer())
        if (!extracted.ok) {
          return NextResponse.json({ error: extracted.error }, { status: 400 })
        }
        content = extracted.text
        fileName = file.name
        sourceType = 'plain_text'
      } else {
        content = await file.text()
        fileName = file.name
        sourceType = detectImportSourceType(fileName, content)
      }
    } else if (pastedText) {
      content = pastedText
      sourceType = detectImportSourceType(fileName, content)
    } else {
      return NextResponse.json({ error: 'No content provided' }, { status: 400 })
    }

    if (new TextEncoder().encode(content).byteLength > 10 * 1024 * 1024) {
      return NextResponse.json({ error: 'Content too large. Maximum size is 10MB for import.' }, { status: 413 })
    }

    const { data: profile } = await supabase
      .from('user_profiles')
      .select('persona, primary_domain, cognitive_map')
      .eq('user_id', user.id)
      .maybeSingle()

    const cognitiveMap = profile?.cognitive_map as { active_frontier?: { themes?: string[] } } | null
    const thinkerThemes = [...(cognitiveMap?.active_frontier?.themes ?? [])]
    const thinkerProfile = {
      persona: profile?.persona,
      primary_domain: profile?.primary_domain,
    }

    const { data: session, error: sessionError } = await supabase
      .from('import_sessions')
      .insert({
        user_id: user.id,
        file_name: fileName,
        source_type: sourceType,
        source_content: content,
        status: 'parsing',
      })
      .select('id')
      .single()

    if (sessionError || !session) {
      console.error('[import] session insert failed:', sessionError)
      return NextResponse.json(
        {
          error: formatImportDbError(sessionError, 'Failed to start import'),
          code: sessionError?.code ?? null,
        },
        { status: 503 }
      )
    }

    waitUntil(
      trackFireAndForget(
        'import-runner',
        { userId: user.id, importSessionId: session.id, fileName, sourceType },
        () =>
          runImporter(
            user.id,
            session.id,
            content,
            fileName,
            sourceType,
            thinkerThemes,
            thinkerProfile as Record<string, unknown>
          )
      )
    )

    return NextResponse.json({ session_id: session.id }, { status: 202 })
  } catch (err) {
    console.error('[import] unhandled error:', err)
    return NextResponse.json({ error: 'Import failed unexpectedly' }, { status: 500 })
  }
}
