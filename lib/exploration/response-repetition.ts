import type { SessionMessage } from '@/app/agents/explorer-types'

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

function shingles(tokens: string[]): Set<string> {
  const result = new Set<string>()
  for (let i = 0; i + 3 < tokens.length; i++) result.add(tokens.slice(i, i + 4).join(' '))
  return result
}

function overlap(a: string[], b: string[]): number {
  const left = shingles(a)
  const right = shingles(b)
  if (!left.size || !right.size) return 0
  let intersection = 0
  for (const item of left) if (right.has(item)) intersection++
  return intersection / Math.max(left.size, right.size)
}

export function permitsRepeatedResponse(message: string): boolean {
  return /\b(?:repeat|restate|quote|copy|reproduce|continue|rewrite|revise|reformat|translate)\b/i.test(message)
}

export function isRepeatedResponse(candidate: string, messages: SessionMessage[]): boolean {
  const current = words(candidate)
  if (current.length < 12) return false
  return messages.filter((message) => message.role === 'assistant').slice(-4).some((message) => {
    const previous = words(message.content)
    return current.join(' ') === previous.join(' ') || overlap(current, previous) >= 0.88
  })
}

/** Hold a short prefix so an old answer cannot be streamed before detection. */
export function repeatedPrefixState(candidate: string, messages: SessionMessage[]): 'hold' | 'repeat' | 'release' {
  const current = words(candidate)
  if (current.length < 40) return 'hold'
  const prefix = current.slice(0, 40)
  const repeated = messages.filter((message) => message.role === 'assistant').slice(-4)
    .some((message) => overlap(prefix, words(message.content).slice(0, 40)) >= 0.88)
  return repeated ? 'repeat' : 'release'
}

export const REPETITION_RECOVERY_INSTRUCTION = `Your previous draft repeated an earlier assistant answer. Re-read the LATEST user message, established conclusions, and resolved/rejected issues. Write a fresh answer that addresses the latest request. Do not re-ask an answered question or revive a closed tension. If there is no justified new contribution, acknowledge the conclusion briefly.`

export const REPETITION_RECOVERY_MESSAGE = 'I started repeating an earlier answer, so I stopped. Your conversation is saved. You can regenerate this reply or edit your last message.'
