'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { IdeaData } from '@/app/(main)/dashboard/_components/types'

export function useThoughtSearch(ideas: IdeaData[]) {
  const [query, setQuery] = useState('')
  const [localResults, setLocalResults] = useState<IdeaData[]>([])
  const [semanticResults, setSemanticResults] = useState<IdeaData[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const mergedResults = useCallback(() => {
    const seen = new Set<string>()
    const out: IdeaData[] = []
    for (const r of localResults) {
      if (!seen.has(r.id)) {
        seen.add(r.id)
        out.push(r)
      }
    }
    for (const r of semanticResults) {
      if (!seen.has(r.id)) {
        seen.add(r.id)
        out.push(r)
      }
    }
    return out
  }, [localResults, semanticResults])

  useEffect(() => {
    if (!query.trim()) {
      setLocalResults([])
      setSemanticResults([])
      return
    }
    const q = query.toLowerCase()
    setLocalResults(
      ideas.filter(idea => {
        if (idea.raw_content.toLowerCase().includes(q)) return true
        return (idea.themes ?? []).some(t => t.toLowerCase().includes(q))
      })
    )
  }, [query, ideas])

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)

    if (query.length <= 3) {
      setSemanticResults([])
      setSearchLoading(false)
      return
    }

    debounceRef.current = setTimeout(async () => {
      setSearchLoading(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`)
        if (!res.ok) return
        const json = (await res.json()) as { results: { id: string }[] }
        const hits = (json.results ?? [])
          .map(r => ideas.find(i => i.id === r.id))
          .filter((i): i is IdeaData => Boolean(i))
        setSemanticResults(hits)
      } catch {
        // silent
      } finally {
        setSearchLoading(false)
      }
    }, 400)

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, ideas])

  const clear = useCallback(() => {
    setQuery('')
    setLocalResults([])
    setSemanticResults([])
  }, [])

  return {
    query,
    setQuery,
    results: mergedResults(),
    searchLoading,
    clear,
  }
}
