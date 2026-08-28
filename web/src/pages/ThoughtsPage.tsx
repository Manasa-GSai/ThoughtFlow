import { useState, useEffect, useRef } from 'react'
import { useThoughts, useDeleteThought } from '@/hooks/useThoughts'
import { ThoughtCard, ThoughtCardSkeleton } from '@/components/ThoughtCard'
import { CategoryFilterBar } from '@/components/CategoryFilterBar'
import { LightBulbIcon, ArrowPathIcon } from '@heroicons/react/24/outline'

// ── Empty state ───────────────────────────────────────────────────────────────

function EmptyState({ filtered }: { filtered: boolean }) {
  return (
    <div
      className="flex flex-col items-center justify-center py-20 gap-4 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="w-16 h-16 rounded-full bg-[--color-surface-2] flex items-center justify-center">
        <LightBulbIcon className="w-8 h-8 text-[--color-brand-light]" />
      </div>
      <div>
        <p className="text-[length:var(--font-size-lg)] font-semibold text-[--color-text-primary]" style={{ fontFamily: 'var(--font-heading)' }}>
          {filtered ? 'No thoughts in this category' : 'Capture your first thought!'}
        </p>
        <p className="text-[length:var(--font-size-sm)] text-[--color-text-muted] mt-1 max-w-xs mx-auto">
          {filtered
            ? 'Try selecting a different category or clear the filter.'
            : "Head to the Capture tab and speak or type what's on your mind."}
        </p>
      </div>
    </div>
  )
}

// ── Infinite scroll sentinel ──────────────────────────────────────────────────

function IntersectionSentinel({ onIntersect }: { onIntersect: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) onIntersect() },
      { rootMargin: '200px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [onIntersect])
  return <div ref={ref} className="h-1" aria-hidden="true" />
}

// ── ThoughtsPage ──────────────────────────────────────────────────────────────

export function ThoughtsPage() {
  const [category, setCategory] = useState<string | undefined>()
  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } = useThoughts(category)
  const deleteThought = useDeleteThought()

  const thoughts = data?.pages.flatMap((p) => p.thoughts) ?? []

  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-4">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-[--color-text-primary]" style={{ fontFamily: 'var(--font-heading)' }}>
          Thoughts
        </h1>
        <p className="text-[length:var(--font-size-sm)] text-[--color-text-muted] mt-0.5">
          {thoughts.length > 0 ? `${thoughts.length} captured` : 'Your thought history'}
        </p>
      </div>

      {/* Filter bar */}
      <CategoryFilterBar selected={category} onChange={setCategory} />

      {/* Error */}
      {isError && (
        <div className="flex items-center justify-between bg-[--color-error-bg] border border-[--color-error]/30 rounded-[--radius-lg] px-4 py-3">
          <p className="text-[length:var(--font-size-sm)] text-[--color-error]">Failed to load thoughts.</p>
          <button
            onClick={() => refetch()}
            className="text-[--color-error] hover:opacity-80 transition min-h-0 min-w-0"
            aria-label="Retry"
          >
            <ArrowPathIcon className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Loading skeletons */}
      {isLoading && (
        <div className="space-y-3" aria-label="Loading thoughts" aria-busy="true">
          {Array.from({ length: 5 }).map((_, i) => <ThoughtCardSkeleton key={i} />)}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !isError && thoughts.length === 0 && (
        <EmptyState filtered={!!category} />
      )}

      {/* Thought list */}
      {!isLoading && thoughts.length > 0 && (
        <div className="space-y-3" role="feed" aria-label="Thoughts list" aria-busy={isFetchingNextPage}>
          {thoughts.map((thought) => (
            <ThoughtCard
              key={thought.id}
              thought={thought}
              onDelete={(id) => deleteThought.mutate(id)}
            />
          ))}

          {/* Infinite scroll trigger */}
          {hasNextPage && (
            <IntersectionSentinel onIntersect={() => { if (!isFetchingNextPage) fetchNextPage() }} />
          )}

          {/* Loading more */}
          {isFetchingNextPage && (
            <div className="space-y-3" aria-label="Loading more">
              <ThoughtCardSkeleton />
              <ThoughtCardSkeleton />
            </div>
          )}

          {/* End of list */}
          {!hasNextPage && thoughts.length > 0 && (
            <p className="text-center text-[10px] text-[--color-text-muted] py-4">
              You've seen all your thoughts
            </p>
          )}
        </div>
      )}
    </div>
  )
}
