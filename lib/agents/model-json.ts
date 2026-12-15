import type { Message } from '@anthropic-ai/sdk/resources/messages/messages.mjs'

export const COMPACT_JSON_RETRY_INSTRUCTION =
  'PREVIOUS RESPONSE WAS TRUNCATED OR INCOMPLETE. Regenerate the full JSON response with shorter field values (roughly half the prior length). Keep every required field complete. Valid JSON only — no markdown fences, no truncation. First character `{`, last character `}`.'

/**
 * Strip markdown fences and any preamble/postamble so JSON.parse sees a
 * value. Models often emit "Here is the verdict.\\n```json\\n{...}\\n```".
 */
export function cleanModelJsonText(text: string): string {
  if (!text) return text
  const withoutFences = text
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```/g, '')
    .trim()
  const extracted = extractFirstJsonValue(withoutFences)
  return extracted ?? withoutFences
}

function extractFirstJsonValue(text: string): string | null {
  const startObj = text.indexOf('{')
  const startArr = text.indexOf('[')
  if (startObj < 0 && startArr < 0) return null

  const useArray = startArr >= 0 && (startObj < 0 || startArr < startObj)
  const start = useArray ? startArr : startObj
  const open = useArray ? '[' : '{'
  const close = useArray ? ']' : '}'

  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

export type ModelTextResponse = {
  text: string
  truncated: boolean
  stopReason: string | null
}

export function extractModelText(
  msg: Pick<Message, 'content' | 'stop_reason'>
): ModelTextResponse {
  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  return {
    text,
    truncated: msg.stop_reason === 'max_tokens',
    stopReason: msg.stop_reason,
  }
}

export function logModelResponse(
  agent: string,
  ideaId: string,
  options: {
    model?: string
    durationMs?: number
    stopReason: string | null
    outputChars: number
    compactRetry: boolean
  }
): void {
  const parts = [
    `[${agent}]`,
    options.model ? `model=${options.model}` : null,
    `idea=${ideaId}`,
    `stop_reason=${options.stopReason ?? 'unknown'}`,
    `output_chars=${options.outputChars}`,
    `compact_retry=${options.compactRetry}`,
    options.durationMs != null ? `duration_ms=${options.durationMs}` : null,
  ].filter(Boolean)

  console.log(parts.join(' '))

  if (options.stopReason === 'max_tokens') {
    console.warn(`[${agent}] output truncated at max_tokens idea=${ideaId}`)
  }
}

export async function generateParsedWithRetry<T>(options: {
  agent: string
  ideaId: string
  compactRetryInstruction?: string
  generate: (
    compactRetry: boolean,
    compactRetryInstruction: string | null
  ) => Promise<ModelTextResponse & { durationMs?: number; model?: string }>
  parse: (text: string) => T | null
}): Promise<T | null> {
  const instruction =
    options.compactRetryInstruction ?? COMPACT_JSON_RETRY_INSTRUCTION

  const runAttempt = async (compactRetry: boolean): Promise<T | null> => {
    const response = await options.generate(
      compactRetry,
      compactRetry ? instruction : null
    )
    logModelResponse(options.agent, options.ideaId, {
      model: response.model,
      durationMs: response.durationMs,
      stopReason: response.stopReason,
      outputChars: response.text.length,
      compactRetry,
    })
    return options.parse(response.text)
  }

  const first = await runAttempt(false)
  if (first) return first

  console.log(
    `[${options.agent}] retrying with compact JSON instructions idea=%s`,
    options.ideaId
  )

  return runAttempt(true)
}
