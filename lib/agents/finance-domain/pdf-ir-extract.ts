/**
 * Server-side PDF IR extract + optional vision fallback for scanned decks.
 */

export const FINANCE_PDF_IR_MAX_BYTES = 15 * 1024 * 1024
export const FINANCE_PDF_IR_MAX_CHARS = 48_000
export const FINANCE_PDF_IR_TIMEOUT_MS = 12_000
/** Min text length to treat pdf-parse as successful (else try vision). */
export const FINANCE_PDF_TEXT_MIN_CHARS = 40
/** Vision page budget for IR numbers (cost/latency control). */
export const FINANCE_PDF_VISION_MAX_PAGES = 10

export type FinancePdfIrExtractResult = {
  ok: boolean
  text: string
  pages: number
  error?: string
  /** text layer vs vision render / embedded images */
  source?: 'pdf-parse' | 'pdf-vision' | 'none'
}

export { looksLikePdfUrl } from './pdf-url'

const IR_VISION_INSTRUCTION = [
  'This is an investor presentation / financial results PDF page.',
  'Transcribe ALL numbers and financial labels faithfully: Revenue, EBITDA, PAT,',
  'segment margins %, non-controlling interest / NCI, owners PAT, net debt, finance costs,',
  'depreciation, capacity MW/GW, Power Sales / RE Services rows.',
  'Keep table structure as plain text rows. Preserve ₹ crore units and percent signs.',
  'Do not invent figures not visible on the page.',
].join(' ')

/**
 * Extract plain text from an IR / investor-presentation PDF buffer.
 * When text-layer extract is thin, optionally vision-OCR (FINANCE_PDF_VISION≠0).
 */
export async function extractFinanceIrPdfText(
  data: ArrayBuffer | Buffer | Uint8Array,
  opts?: { maxChars?: number; allowVision?: boolean }
): Promise<FinancePdfIrExtractResult> {
  const maxChars = opts?.maxChars ?? FINANCE_PDF_IR_MAX_CHARS
  const allowVision =
    opts?.allowVision !== false && process.env.FINANCE_PDF_VISION !== '0'
  const buf = Buffer.isBuffer(data)
    ? data
    : Buffer.from(data instanceof ArrayBuffer ? data : data.buffer)

  if (buf.length === 0) {
    return { ok: false, text: '', pages: 0, error: 'pdf_empty', source: 'none' }
  }
  if (buf.length > FINANCE_PDF_IR_MAX_BYTES) {
    return { ok: false, text: '', pages: 0, error: 'pdf_too_large', source: 'none' }
  }

  let pages = 0
  let textLayer = ''
  try {
    const pdfParse = (await import('pdf-parse/lib/pdf-parse.js')).default
    const result = await pdfParse(buf)
    pages = Number(result.numpages) || 0
    const raw = (result.text ?? '').replace(/\u0000/g, ' ').replace(/[ \t]+\n/g, '\n')
    textLayer = raw.replace(/\n{3,}/g, '\n\n').trim().slice(0, maxChars)
    if (textLayer.length >= FINANCE_PDF_TEXT_MIN_CHARS) {
      return { ok: true, text: textLayer, pages, source: 'pdf-parse' }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pdf_parse_failed'
    console.error('[finance-pdf-ir] text-layer failed:', msg)
    if (!allowVision) {
      return { ok: false, text: '', pages: 0, error: msg.slice(0, 120), source: 'none' }
    }
  }

  if (!allowVision) {
    return {
      ok: false,
      text: '',
      pages,
      error: textLayer ? 'pdf_text_thin' : 'pdf_parse_failed',
      source: 'none',
    }
  }

  try {
    console.log(
      `[finance-pdf-ir] vision fallback pages_hint=${pages} text_layer_chars=${textLayer.length}`
    )
    const { extractPdfTextWithVision } = await import('@/lib/pdf-vision-extract')
    const vision = await extractPdfTextWithVision(buf, IR_VISION_INSTRUCTION, {
      maxPages: FINANCE_PDF_VISION_MAX_PAGES,
      maxImages: FINANCE_PDF_VISION_MAX_PAGES,
    })
    const visionText = (vision.text ?? '').trim().slice(0, maxChars)
    if (visionText.length < FINANCE_PDF_TEXT_MIN_CHARS) {
      return {
        ok: false,
        text: '',
        pages,
        error: 'pdf_vision_thin',
        source: 'pdf-vision',
      }
    }
    return {
      ok: true,
      text: visionText,
      pages: pages || FINANCE_PDF_VISION_MAX_PAGES,
      source: 'pdf-vision',
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pdf_vision_failed'
    console.error('[finance-pdf-ir] vision failed:', msg)
    return {
      ok: false,
      text: '',
      pages,
      error: msg.slice(0, 120),
      source: 'none',
    }
  }
}
