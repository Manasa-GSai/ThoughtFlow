import { useState, useEffect, useRef, useCallback } from 'react'
import { useThoughts, useDeleteThought, useCategoryOverride } from '@/hooks/useThoughts'
import { ThoughtCard, ThoughtCardSkeleton } from '@/components/ThoughtCard'
import { CategoryFilterBar } from '@/components/CategoryFilterBar'
import { CategoryPicker } from '@/components/CategoryPicker'
import { ProUpsell } from '@/components/ProUpsell'
import { LightBulbIcon, ArrowPathIcon, CheckIcon, XMarkIcon } from '@heroicons/react/24/outline'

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
  const categoryOverride = useCategoryOverride()

  // Batch selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchPickerOpen, setBatchPickerOpen] = useState(false)
  const [showProUpsell, setShowProUpsell] = useState(false)

  const isSelectionMode = selectedIds.size > 0

  const thoughts = data?.pages.flatMap((p) => p.thoughts) ?? []

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const exitSelectionMode = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  const handleBatchCategorize = useCallback((cat: string) => {
    const ids = Array.from(selectedIds)
    ids.forEach((id) => categoryOverride.mutate({ id, category: cat }))
    setBatchPickerOpen(false)
    exitSelectionMode()
    setShowProUpsell(true)
  }, [selectedIds, categoryOverride, exitSelectionMode])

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

      {/* Pro upsell — shown after manual categorization */}
      {showProUpsell && (
        <ProUpsell context="post_categorize" />
      )}

      {/* Batch selection action bar */}
      {isSelectionMode && (
        <div
          className="flex items-center gap-3 bg-[--color-brand]/10 border border-[--color-brand]/30 rounded-[--radius-lg] px-4 py-2.5"
          role="toolbar"
          aria-label="Batch categorization controls"
        >
          <span className="text-[length:var(--font-size-sm)] text-[--color-brand-light] font-medium flex-1">
            {selectedIds.size} selected
          </span>
          <button
            onClick={() => setBatchPickerOpen(true)}
            aria-label={`Assign category to ${selectedIds.size} selected thoughts`}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[--radius-md] bg-[--color-brand] text-white text-[length:var(--font-size-xs)] font-medium hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[--color-brand] min-h-[36px]"
          >
            <CheckIcon className="w-3.5 h-3.5" aria-hidden="true" />
            Assign Category
          </button>
          <button
            onClick={exitSelectionMode}
            aria-label="Exit selection mode"
            className="text-[--color-text-muted] hover:text-[--color-text-secondary] focus-visible:outline-2 focus-visible:outline-[--color-brand] rounded min-h-[36px] px-1"
          >
            <XMarkIcon className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Filter bar (hidden during selection mode) */}
      {!isSelectionMode && (
        <CategoryFilterBar selected={category} onChange={setCategory} />
      )}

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
            <div
              key={thought.id}
              className={[
                'relative',
                isSelectionMode && selectedIds.has(thought.id) ? 'ring-2 ring-[--color-brand] rounded-[--radius-xl]' : '',
              ].join(' ')}
            >
              {/* Long-press / click-to-select overlay in selection mode */}
              {isSelectionMode && (
                <button
                  aria-label={selectedIds.has(thought.id) ? `Deselect thought` : `Select thought`}
                  aria-pressed={selectedIds.has(thought.id)}
                  onClick={() => toggleSelect(thought.id)}
                  className="absolute inset-0 z-10 rounded-[--radius-xl] focus-visible:outline-2 focus-visible:outline-[--color-brand]"
                />
              )}
              <ThoughtCard
                thought={thought}
                onDelete={isSelectionMode ? undefined : (id) => deleteThought.mutate(id)}
                onLongPress={() => toggleSelect(thought.id)}
              />
            </div>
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

      {/* Batch category picker */}
      <CategoryPicker
        open={batchPickerOpen}
        loading={categoryOverride.isPending}
        onSelect={handleBatchCategorize}
        onClose={() => setBatchPickerOpen(false)}
      />
    </div>
  )
}
