import { useRef } from 'react'

const FILTERS = ['All', 'Work', 'Family', 'Errands', 'Ideas', 'Health', 'Finance', 'Personal']

interface CategoryFilterBarProps {
  selected: string | undefined
  onChange: (category: string | undefined) => void
}

export function CategoryFilterBar({ selected, onChange }: CategoryFilterBarProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  return (
    <div
      ref={scrollRef}
      className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide snap-x snap-mandatory"
      role="tablist"
      aria-label="Filter by category"
    >
      {FILTERS.map((f) => {
        const value = f === 'All' ? undefined : f.toLowerCase()
        const isSelected = (f === 'All' && !selected) || f.toLowerCase() === selected
        return (
          <button
            key={f}
            role="tab"
            aria-selected={isSelected}
            onClick={() => onChange(value)}
            className={[
              'shrink-0 snap-start px-4 py-2 rounded-full text-[length:var(--font-size-xs)] font-medium',
              'transition-all border min-h-[36px] whitespace-nowrap',
              'focus-visible:outline-2 focus-visible:outline-[--color-brand] focus-visible:outline-offset-2',
              isSelected
                ? 'bg-[--color-brand] text-white border-transparent shadow-[--shadow-brand]'
                : 'bg-[--color-surface-2] text-[--color-text-muted] border-[--color-border] hover:text-[--color-text-primary] hover:border-[--color-border-subtle]',
            ].join(' ')}
          >
            {f}
          </button>
        )
      })}
    </div>
  )
}
