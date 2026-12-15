import path from 'path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { parseOffice } from 'officeparser'
import { extractImageText } from '@/lib/extract-image-text'

export const PDF_PIPELINE_VERSION = 'v4-pdf-vision'

const MAX_VISION_ITEMS = 25
const MAX_IMAGE_DIMENSION = 2000
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const PAGE_RENDER_SCALE = 1.5

type VisionImage = {
  buffer: Buffer
  mimeType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'
  label: string
}

function pdfWorkerPath(): string {
  return path.join(process.cwd(), 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs')
}

function toVisionMimeType(
  mimeType: string
): VisionImage['mimeType'] | null {
  if (
    mimeType === 'image/jpeg' ||
    mimeType === 'image/png' ||
    mimeType === 'image/gif' ||
    mimeType === 'image/webp'
  ) {
    return mimeType
  }
  return null
}

async function resizeImageIfNeeded(image: VisionImage): Promise<VisionImage> {
  if (image.buffer.byteLength <= MAX_IMAGE_BYTES) {
    try {
      const img = await loadImage(image.buffer)
      if (img.width <= MAX_IMAGE_DIMENSION && img.height <= MAX_IMAGE_DIMENSION) {
        return image
      }
    } catch {
      return image
    }
  }

  const img = await loadImage(image.buffer)
  const scale = MAX_IMAGE_DIMENSION / Math.max(img.width, img.height, 1)
  const width = Math.max(1, Math.round(img.width * scale))
  const height = Math.max(1, Math.round(img.height * scale))
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, width, height)

  return {
    ...image,
    buffer: canvas.toBuffer('image/jpeg', 80),
    mimeType: 'image/jpeg',
  }
}

async function collectEmbeddedPdfImages(buffer: Buffer): Promise<VisionImage[]> {
  const ast = await parseOffice(buffer, {
    fileType: 'pdf',
    extractAttachments: true,
    ocr: false,
    pdfWorkerSrc: pdfWorkerPath(),
  })

  const images: VisionImage[] = []

  for (const attachment of ast.attachments ?? []) {
    if (attachment.type !== 'image' || !attachment.data) continue
    const mimeType = toVisionMimeType(attachment.mimeType)
    if (!mimeType) continue

    const imageBuffer = Buffer.from(attachment.data, 'base64')
    if (imageBuffer.byteLength < 1024) continue

    images.push({
      buffer: imageBuffer,
      mimeType,
      label: attachment.name,
    })
  }

  return images
}

async function renderPdfPages(
  buffer: Buffer,
  maxPages = MAX_VISION_ITEMS
): Promise<VisionImage[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerPath()

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    standardFontDataUrl: path.join(
      process.cwd(),
      'node_modules/pdfjs-dist/standard_fonts/'
    ),
  })

  const pdf = await loadingTask.promise
  const pageCount = Math.min(pdf.numPages, maxPages)
  const images: VisionImage[] = []

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: PAGE_RENDER_SCALE })
    const canvas = createCanvas(viewport.width, viewport.height)
    const context = canvas.getContext('2d')

    await page.render({
      canvasContext: context as unknown as CanvasRenderingContext2D,
      viewport,
      canvas: canvas as unknown as HTMLCanvasElement,
    }).promise

    images.push({
      buffer: canvas.toBuffer('image/jpeg', 80),
      mimeType: 'image/jpeg',
      label: `page-${pageNumber}`,
    })
  }

  return images
}

async function transcribeVisionImages(
  images: VisionImage[],
  instruction?: string
): Promise<string> {
  const parts: string[] = []

  for (const image of images.slice(0, MAX_VISION_ITEMS)) {
    const prepared = await resizeImageIfNeeded(image)
    const text = await extractImageText(prepared.buffer, prepared.mimeType, {
      instruction,
      maxTokens: 1500,
      mode: 'ocr',
    })
    if (text) {
      parts.push(text)
    }
  }

  return parts.join('\n\n').trim()
}

export async function extractPdfTextWithVision(
  buffer: Buffer,
  instruction?: string,
  opts?: { maxPages?: number; maxImages?: number }
): Promise<{ text: string; source: 'embedded-images' | 'rendered-pages' }> {
  const maxPages = opts?.maxPages ?? MAX_VISION_ITEMS
  const maxImages = opts?.maxImages ?? maxPages

  const embeddedImages = await collectEmbeddedPdfImages(buffer)
  console.log('[extract] pdf embedded images:', embeddedImages.length)

  if (embeddedImages.length > 0) {
    const text = await transcribeVisionImages(
      embeddedImages.slice(0, maxImages),
      instruction
    )
    if (text) {
      return { text, source: 'embedded-images' }
    }
  }

  console.log('[extract] pdf embedded images empty — rendering pages')
  const renderedPages = await renderPdfPages(buffer, maxPages)
  console.log('[extract] pdf rendered pages:', renderedPages.length)

  const text = await transcribeVisionImages(
    renderedPages.slice(0, maxImages),
    instruction
  )
  return { text, source: 'rendered-pages' }
}
