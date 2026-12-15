import { NextResponse } from 'next/server'
import { extractImageText } from '@/lib/extract-image-text'
import { assembleCognitiveContext } from '@/lib/cognitive-context'
import { extractExpressionSampleText } from '@/lib/extract-expression-sample'
import { extractPdfTextWithVision, PDF_PIPELINE_VERSION } from '@/lib/pdf-vision-extract'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { parseOffice } from 'officeparser'

export const runtime = 'nodejs'
export const maxDuration = 300

const TEMP_BUCKET = 'temp-uploads'

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp'])

const IMAGE_MIME: Record<string, 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}

async function extractPptxText(buffer: Buffer, ext: 'ppt' | 'pptx'): Promise<string> {
  const ast =
    ext === 'pptx'
      ? await parseOffice(buffer, { fileType: 'pptx' })
      : await parseOffice(
          buffer,
          { fileType: 'ppt' } as unknown as Parameters<typeof parseOffice>[1]
        )
  const text = typeof ast.toText === 'function' ? ast.toText() : ''
  return text.trim()
}

function parseImageExtractMode(raw: unknown): 'ocr' | 'visual' {
  return raw === 'ocr' ? 'ocr' : 'visual'
}

async function extractImageTextForRoute(
  buffer: Buffer,
  mimeType: string,
  instruction?: string,
  cognitiveContext?: string,
  mode: 'ocr' | 'visual' = 'visual'
): Promise<string> {
  return extractImageText(buffer, mimeType, { instruction, cognitiveContext, mode })
}

function fileExtension(fileName: string): string | undefined {
  return fileName.split('.').pop()?.toLowerCase()
}

function bufferToArrayBuffer(buffer: Buffer): ArrayBuffer {
  const copy = new Uint8Array(buffer.byteLength)
  copy.set(buffer)
  return copy.buffer
}

export async function POST(request: Request) {
  let storagePath: string | undefined

  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Please sign in again' }, { status: 401 })
    }

    const contentType = request.headers.get('content-type') ?? ''

    let buffer: Buffer
    let fileName: string
    let instruction: string | undefined
    let imageMode: 'ocr' | 'visual' = 'visual'

    if (contentType.includes('application/json')) {
      const body = (await request.json()) as {
        storagePath?: string
        fileName?: string
        instruction?: string
        imageMode?: string
      }
      storagePath = body.storagePath
      fileName = body.fileName ?? ''
      instruction = body.instruction
      imageMode = parseImageExtractMode(body.imageMode)

      console.log('[extract] storage path received:', storagePath)
      console.log('[extract] fileName:', fileName)

      if (!storagePath || !fileName) {
        console.error('[extract] missing storagePath or fileName')
        return NextResponse.json({ error: 'Missing storagePath or fileName' }, { status: 400 })
      }

      if (!storagePath.startsWith(`${user.id}/`)) {
        console.error('[extract] unauthorized path:', storagePath, 'user:', user.id)
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
      }

      const serviceClient = createServiceClient()
      const { data, error } = await serviceClient.storage
        .from(TEMP_BUCKET)
        .download(storagePath)

      console.log(
        '[extract] storage download result — error:',
        error,
        'data:',
        data ? 'present' : 'null'
      )

      if (error || !data) {
        console.error('[extract] storage download failed:', error)
        return NextResponse.json({ error: 'Could not retrieve file' }, { status: 422 })
      }

      const arrayBuffer = await data.arrayBuffer()
      buffer = Buffer.from(arrayBuffer)
    } else {
      const formData = await request.formData()
      const file = formData.get('file')
      if (!(file instanceof File)) {
        return NextResponse.json({ error: 'No file provided' }, { status: 400 })
      }

      instruction = formData.get('instruction')?.toString().trim() || undefined
      imageMode = parseImageExtractMode(formData.get('imageMode')?.toString())
      fileName = file.name
      const bytes = await file.arrayBuffer()
      buffer = Buffer.from(bytes)
    }

    const ext = fileExtension(fileName)
    const bytes = bufferToArrayBuffer(buffer)

    let cognitiveContext: string | undefined
    if (ext && IMAGE_EXTENSIONS.has(ext)) {
      const assembled = await assembleCognitiveContext(user.id, supabase)
      cognitiveContext = assembled ?? undefined
    }

    if (ext === 'ppt' || ext === 'pptx') {
      try {
        const text = await extractPptxText(buffer, ext)
        if (!text) {
          return NextResponse.json(
            { error: 'Could not extract text from this presentation' },
            { status: 422 }
          )
        }
        return NextResponse.json({ text, chars: text.length })
      } catch (err) {
        console.error('[extract-expression-sample] PPT error:', err)
        return NextResponse.json({ error: 'Failed to read presentation' }, { status: 422 })
      }
    }

    if (ext && IMAGE_EXTENSIONS.has(ext)) {
      const mimeType = IMAGE_MIME[ext]
      if (!mimeType) {
        return NextResponse.json({ error: 'Unsupported image type' }, { status: 422 })
      }

      try {
        const text = await extractImageTextForRoute(
          buffer,
          mimeType,
          instruction,
          cognitiveContext,
          imageMode
        )
        if (!text) {
          return NextResponse.json(
            { error: 'Could not read this image' },
            { status: 422 }
          )
        }
        return NextResponse.json({ text, chars: text.length })
      } catch (err) {
        console.error('[extract-expression-sample] image error:', err)
        return NextResponse.json({ error: 'Failed to read image' }, { status: 422 })
      }
    }

    if (ext === 'pdf') {
      console.log('[extract] pdf pipeline', PDF_PIPELINE_VERSION, 'bytes:', buffer.byteLength)
      const parsed = await extractExpressionSampleText(fileName, bytes)
      console.log(
        '[extract] pdf-parse result:',
        parsed.ok ? `ok chars=${parsed.chars}` : parsed.error
      )

      if (parsed.ok) {
        return NextResponse.json({ text: parsed.text, chars: parsed.chars })
      }

      if (parsed.error === 'Could not extract text from this PDF') {
        console.log('[extract] pdf text empty — trying vision extraction')
        try {
          const { text: visionText, source } = await extractPdfTextWithVision(buffer, instruction)
          console.log('[extract] pdf vision source:', source, 'chars:', visionText.length)
          if (visionText) {
            return NextResponse.json({ text: visionText, chars: visionText.length })
          }
        } catch (err) {
          console.error('[extract] pdf vision extraction failed:', err)
        }

        return NextResponse.json(
          {
            error:
              'This PDF has no readable text layer and vision extraction could not read it. Try uploading pages as PNG or JPG images instead.',
          },
          { status: 422 }
        )
      }

      return NextResponse.json({ error: parsed.error }, { status: 422 })
    }

    const result = await extractExpressionSampleText(fileName, bytes)

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 422 })
    }

    return NextResponse.json({ text: result.text, chars: result.chars })
  } catch (err) {
    console.error('[extract-expression-sample] route error:', err)
    return NextResponse.json(
      { error: 'Server could not process this file' },
      { status: 500 }
    )
  } finally {
    if (storagePath) {
      const serviceClient = createServiceClient()
      await serviceClient.storage
        .from(TEMP_BUCKET)
        .remove([storagePath])
        .catch(() => {
          console.error('[extract] failed to delete temp file:', storagePath)
        })
    }
  }
}
