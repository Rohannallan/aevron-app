import { getAnthropic } from '@/lib/anthropic/client'

export type ImageExtractMode = 'ocr' | 'visual'

const OCR_SYSTEM =
  'You transcribe visible text from document images for accessibility. Output plain text only.'
const OCR_USER =
  'Transcribe all visible text, labels, headings, and short phrases from this image. Return plain text only.'

const VISUAL_SYSTEM =
  'You look at photographs, screenshots, diagrams, and scans as a visual researcher. Describe what is actually visible: palette, lighting, spatial arrangement, objects, textures, people, mood, and any readable text. Separate observation from inference. Do not invent details that are not in the image. Plain prose.'

const VISUAL_USER = `Look at this image carefully. Write a dense visual reading a collaborator could use if they could not see the file:

1. What kind of image this is (photo, screenshot, diagram, scan)
2. Composition and spatial layout
3. Colors, lighting, materials, textures
4. Notable objects, furniture, clothing, UI, or figures
5. Mood / vibe as evidenced by what is shown — mark that as inference
6. All readable text, labels, and numbers, quoted exactly

Do not skip the scene in favour of text. If there is no readable text, still describe the image.`

export async function extractImageText(
  buffer: Buffer,
  mimeType: string,
  options?: {
    instruction?: string
    cognitiveContext?: string
    maxTokens?: number
    userPrompt?: string
    mode?: ImageExtractMode
  }
): Promise<string> {
  const base64 = buffer.toString('base64')
  const mode = options?.mode ?? (options?.userPrompt ? 'ocr' : 'visual')
  const ocr = mode === 'ocr'

  const systemPrompt = ocr
    ? options?.cognitiveContext
      ? `${OCR_SYSTEM} The user has this cognitive context:\n${options.cognitiveContext}\nUse it only to disambiguate unclear text.`
      : OCR_SYSTEM
    : options?.cognitiveContext
      ? `${VISUAL_SYSTEM} The thinker has this cognitive context:\n${options.cognitiveContext}\nUse it only to disambiguate what you see, never to overwrite the image.`
      : VISUAL_SYSTEM

  const baseUser = options?.userPrompt ?? (ocr ? OCR_USER : VISUAL_USER)
  const userPrompt = options?.instruction
    ? `Focus from the thinker: ${options.instruction}\n\n${baseUser}`
    : baseUser

  const response = await getAnthropic().messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: options?.maxTokens ?? (ocr ? 2000 : 2500),
    system: systemPrompt,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: mimeType as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
              data: base64,
            },
          },
          { type: 'text', text: userPrompt },
        ],
      },
    ],
  })

  return response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim()
}
