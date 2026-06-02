import { Modal } from '@/components/ui/Modal'
import { Badge } from '@/components/ui/Badge'

const BUILT_IN_CATEGORIES = [
  'Work', 'Family', 'Errands', 'Ideas', 'Health', 'Finance', 'Personal',
]

interface CategoryPickerProps {
  open: boolean
  current?: string
  loading?: boolean
  onSelect: (category: string) => void
  onClose: () => void
}

export function CategoryPicker({ open, current, loading, onSelect, onClose }: CategoryPickerProps) {
  return (
    <Modal open={open} onClose={onClose} title="Change Category" size="sm">
      <div className="grid grid-cols-2 gap-2 pb-2" role="listbox" aria-label="Select category">
        {BUILT_IN_CATEGORIES.map((cat) => {
          const isSelected = cat.toLowerCase() === current?.toLowerCase()
          return (
            <button
              key={cat}
              role="option"
              aria-selected={isSelected}
              disabled={loading}
              onClick={() => onSelect(cat.toLowerCase())}
              className={[
                'px-3 py-3 rounded-[--radius-lg] text-[length:var(--font-size-sm)] font-medium text-left',
                'transition-all border min-h-[44px]',
                'focus-visible:outline-2 focus-visible:outline-[--color-brand]',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                isSelected
                  ? 'bg-[--color-brand]/20 border-[--color-brand]/50 text-[--color-brand-light]'
                  : 'bg-[--color-surface-2] border-[--color-border] text-[--color-text-secondary] hover:bg-[--color-surface-3] hover:text-[--color-text-primary]',
              ].join(' ')}
            >
              {cat}
              {isSelected && (
                <Badge variant="brand" size="sm" className="ml-2">current</Badge>
              )}
            </button>
          )
        })}
      </div>
      {loading && (
        <p className="text-center text-[length:var(--font-size-xs)] text-[--color-text-muted] mt-2 animate-pulse">
          Saving…
        </p>
      )}
    </Modal>
  )
}
