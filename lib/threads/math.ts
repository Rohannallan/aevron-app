/** Vector helpers for thread centroids (no DB). */

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! * a[i]!
    nb += b[i]! * b[i]!
  }
  if (na === 0 || nb === 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

export function euclideanDistance(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return Number.POSITIVE_INFINITY
  }
  let sum = 0
  for (let i = 0; i < a.length; i++) {
    const d = a[i]! - b[i]!
    sum += d * d
  }
  return Math.sqrt(sum)
}

/** Recency-decay weighted average. age_i = captures since membership i (0 = newest). */
export function weightedCentroid(
  embeddingsNewestFirst: number[][],
  lambda: number
): number[] | null {
  if (!embeddingsNewestFirst.length) return null
  const dim = embeddingsNewestFirst[0]?.length ?? 0
  if (!dim) return null

  const out = new Array<number>(dim).fill(0)
  let weightSum = 0

  for (let age = 0; age < embeddingsNewestFirst.length; age++) {
    const emb = embeddingsNewestFirst[age]
    if (!emb || emb.length !== dim) continue
    const w = Math.exp(-lambda * age)
    weightSum += w
    for (let i = 0; i < dim; i++) {
      out[i]! += w * emb[i]!
    }
  }

  if (weightSum === 0) return null
  for (let i = 0; i < dim; i++) {
    out[i]! /= weightSum
  }
  return out
}

/** Parse pgvector / JSON embedding into number[]. */
export function parseEmbedding(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    const nums = value.map((v) => Number(v))
    return nums.every((n) => Number.isFinite(n)) ? nums : null
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      return parseEmbedding(parsed)
    } catch {
      const trimmed = value.trim()
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        const parts = trimmed.slice(1, -1).split(',').map((p) => Number(p.trim()))
        return parts.every((n) => Number.isFinite(n)) ? parts : null
      }
    }
  }
  return null
}
