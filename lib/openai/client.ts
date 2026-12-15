import OpenAI from 'openai'

let client: OpenAI | undefined

/** Lazy OpenAI client — avoids throwing at module load during `next build`. */
export function getOpenAI(): OpenAI {
  if (!client) client = new OpenAI()
  return client
}
