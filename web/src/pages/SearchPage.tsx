import { useState, useEffect, useRef, useCallback } from 'react'
import { useSearch } from '@/hooks/useSearch'
import { Badge } from '@/components/ui/Badge'
import { type SearchResult } from '@/lib/api'
import { MagnifyingGlassIcon, SparklesIcon } from '@heroicons/react/24/outline'

// ── Highlight renderer ────────────────────────────────────────────────────────
// The API returns HTML with <mark> tags — render safely by mapping only those.

function Highlight({ html }: { html: string }) {
  const parts = html.split(/(<mark>.*?<\/mark>)/g)
  return (
    <span>
      {parts.map((part, i) => {
        if (part.startsWith('<mark>')) {
          const text = part.replace(/<\/?mark>/g, '')
          return <mark key={i} className="bg-[--color-brand]/25 text-[--color-brand-light] rounded px-0.5">{text}</mark>
        }
        return <span key={i}>{part}</span>
      })}
    </span>
  )
}

// ── Search result card ────────────────────────────────────────────────────────

function categoryColor(cat?: string): 'brand' | 'success' | 'warning' | 'info' | 'default' {
  const map: Record<string, 'brand' | 'success' | 'warning' | 'info'> = {
    work: 'brand', ideas: 'brand',
    family: 'success', health: 'success',
    errands: 'warning', finance: 'warning',
    personal: 'info',
  }
  return (cat && map[cat.toLowerCase()]) || 'default'
}

function SearchCard({ result }: { result: SearchResult }) {
  const relTime = (() => {
    const diff = Date.now() - new Date(result.created_at).getTime()
    const m = Math.floor(diff / 60_000)
    if (m < 1) return 'just now'
    if (m < 60) return `${m}m ago`
    const h = Math.floor(m / 60)
    if (h < 24) return `${h}h ago`
    return `${Math.floor(h / 24)}d ago`
  })()

  return (
    <article className="bg-[--color-surface] border border-[--color-border] rounded-[--radius-xl] p-4 space-y-2.5 hover:border-[--color-brand]/30 transition-colors">
      <div className="flex items-center gap-2 flex-wrap">
        {result.category && (
          <Badge variant={categoryColor(result.category)} dot size="sm">{result.category}</Badge>
        )}
        <span className="ml-auto text-[10px] text-[--color-text-muted]">{relTime}</span>
      </div>

      {/* Highlighted excerpt */}
      <p className="text-[length:var(--font-size-sm)] text-[--color-text-secondary] leading-relaxed">
        <Highlight html={result.headline || result.raw_text.slice(0, 150)} />
      </p>

      {/* Action items */}
      {result.action_items.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {result.action_items.slice(0, 3).map((ai) => (
            <span key={ai.id} className="text-[10px] bg-[--color-surface-2] text-[--color-text-muted] px-2 py-0.5 rounded-full truncate max-w-[160px]">
              {ai.task}
            </span>
          ))}
          {result.action_items.length > 3 && (
            <span className="text-[10px] text-[--color-text-muted]">+{result.action_items.length - 3} more</span>
          )}
        </div>
      )}

      {/* Relevance indicator */}
      {result.rank > 0 && (
        <div className="flex items-center gap-1" title={`Relevance score: ${result.rank.toFixed(3)}`}>
          <SparklesIcon className="w-3 h-3 text-[--color-text-muted]" aria-hidden="true" />
          <div className="w-12 h-1 bg-[--color-surface-3] rounded-full overflow-hidden">
            <div className="h-full bg-[--color-brand] rounded-full" style={{ width: `${Math.min(result.rank * 500, 100)}%` }} />
          </div>
        </div>
      )}
    </article>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function SearchSkeleton() {
  return (
    <div className="bg-[--color-surface] border border-[--color-border] rounded-[--radius-xl] p-4 space-y-2.5 animate-pulse">
      <div className="flex gap-2">
        <div className="h-5 w-16 rounded-full bg-[--color-surface-3]" />
        <div className="h-4 w-12 rounded-full bg-[--color-surface-3] ml-auto" />
      </div>
      <div className="space-y-1.5">
        <div className="h-3.5 bg-[--color-surface-3] rounded w-full" />
        <div className="h-3.5 bg-[--color-surface-3] rounded w-4/5" />
      </div>
    </div>
  )
}

// ── Intersection sentinel ─────────────────────────────────────────────────────

function Sentinel({ onIntersect }: { onIntersect: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) onIntersect() }, { rootMargin: '200px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [onIntersect])
  return <div ref={ref} className="h-1" aria-hidden="true" />
}

// ── SearchPage ────────────────────────────────────────────────────────────────

export function SearchPage() {
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout>>()

  const { data, isLoading, isFetchingNextPage, hasNextPage, fetchNextPage } = useSearch(query)

  const results = data?.pages.flatMap((p) => p.thoughts) ?? []
  const total = results.length

  const handleInput = (val: string) => {
    setInput(val)
    clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => setQuery(val), 300)
  }

  const loadMore = useCallback(() => { if (!isFetchingNextPage && hasNextPage) fetchNextPage() }, [isFetchingNextPage, hasNextPage, fetchNextPage])

  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-4">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-[--color-text-primary]" style={{ fontFamily: 'var(--font-heading)' }}>Search</h1>
        <p className="text-[length:var(--font-size-sm)] text-[--color-text-muted] mt-0.5">Find any thought instantly</p>
      </div>

      {/* Search input */}
      <div className="relative">
        <MagnifyingGlassIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-[--color-text-muted] pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          value={input}
          onChange={(e) => handleInput(e.target.value)}
          placeholder="Search thoughts, categories, actions…"
          aria-label="Search thoughts"
          autoFocus
          className="w-full bg-[--color-surface] border border-[--color-border] rounded-[--radius-xl] pl-11 pr-4 py-3.5 text-[--color-text-primary] text-[length:var(--font-size-sm)] placeholder-[--color-text-muted] focus:outline-none focus:border-[--color-brand] transition"
        />
        {isLoading && (
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-[--color-brand]/30 border-t-[--color-brand] rounded-full animate-spin" aria-label="Searching" />
        )}
      </div>

      {/* Results count */}
      {query.trim().length >= 2 && !isLoading && (
        <p className="text-[length:var(--font-size-xs)] text-[--color-text-muted]" aria-live="polite">
          {total === 0 ? `No results for "${query}"` : `${total} result${total === 1 ? '' : 's'} for "${query}"`}
        </p>
      )}

      {/* Minimum chars hint */}
      {input.trim().length === 1 && (
        <p className="text-[length:var(--font-size-xs)] text-[--color-text-muted]">Type at least 2 characters to search…</p>
      )}

      {/* Skeletons */}
      {isLoading && (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => <SearchSkeleton key={i} />)}
        </div>
      )}

      {/* Results */}
      {!isLoading && results.length > 0 && (
        <div className="space-y-3" role="feed" aria-label="Search results">
          {results.map((r) => <SearchCard key={r.id} result={r} />)}
          {hasNextPage && <Sentinel onIntersect={loadMore} />}
          {isFetchingNextPage && <SearchSkeleton />}
          {!hasNextPage && (
            <p className="text-center text-[10px] text-[--color-text-muted] py-4">End of results</p>
          )}
        </div>
      )}

      {/* Empty state — idle */}
      {!isLoading && query.trim().length < 2 && (
        <div className="flex flex-col items-center py-16 gap-3 text-center">
          <div className="w-14 h-14 rounded-full bg-[--color-surface-2] flex items-center justify-center">
            <MagnifyingGlassIcon className="w-7 h-7 text-[--color-brand-light]" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--font-size-sm)] text-[--color-text-muted]">Search across all your thoughts</p>
        </div>
      )}
    </div>
  )
}
