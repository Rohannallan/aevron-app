import Anthropic from '@anthropic-ai/sdk'

let client: Anthropic | undefined

/** Lazy Anthropic client — avoids throwing at module load during `next build`. */
export function getAnthropic(): Anthropic {
  if (!client) client = new Anthropic()
  return client
}
