import { useState, useRef } from 'react'
import { type Thought } from '@/lib/api'
import { Badge } from '@/components/ui/Badge'
import { IconButton } from '@/components/ui/IconButton'
import { CategoryPicker } from '@/components/CategoryPicker'
import { useCategoryOverride } from '@/hooks/useThoughts'
import { TrashIcon, SparklesIcon } from '@heroicons/react/24/outline'

// ── Helpers ───────────────────────────────────────────────────────────────────

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d ago`
  return new Date(iso).toLocaleDateString()
}

function categoryColor(cat?: string): 'brand' | 'success' | 'warning' | 'info' | 'error' | 'default' {
  const map: Record<string, 'brand' | 'success' | 'warning' | 'info' | 'error'> = {
    work:     'brand',
    ideas:    'brand',
    family:   'success',
    health:   'success',
    errands:  'warning',
    finance:  'warning',
    personal: 'info',
  }
  return (cat && map[cat.toLowerCase()]) || 'default'
}

// ── Confidence bar ─────────────────────────────────────────────────────────────

function ConfidenceBar({ score }: { score: number }) {
  const pct = Math.round(score * 100)
  const color = pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-red-500'
  return (
    <div className="flex items-center gap-1.5" title={`AI confidence: ${pct}%`} aria-label={`AI confidence ${pct}%`}>
      <SparklesIcon className="w-3 h-3 text-[--color-text-muted] shrink-0" aria-hidden="true" />
      <div className="w-16 h-1 bg-[--color-surface-3] rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[10px] text-[--color-text-muted]">{pct}%</span>
    </div>
  )
}

// ── Status badge ──────────────────────────────────────────────────────────────

const statusConfig = {
  pending:     { label: 'Pending',     variant: 'warning' as const },
  transcribed: { label: 'Processing',  variant: 'info'    as const },
  categorized: { label: null,          variant: 'default' as const },
  failed:      { label: 'Failed',      variant: 'error'   as const },
}

// ── ThoughtCard ────────────────────────────────────────────────────────────────

interface ThoughtCardProps {
  thought: Thought
  onDelete?: (id: string) => void
  onLongPress?: () => void
}

export function ThoughtCard({ thought, onDelete, onLongPress }: ThoughtCardProps) {
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handlePointerDown = () => {
    if (!onLongPress) return
    longPressTimer.current = setTimeout(() => { onLongPress() }, 500)
  }

  const handlePointerUp = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }
  const [pickerOpen, setPickerOpen] = useState(false)
  const override = useCategoryOverride()
  const statusCfg = statusConfig[thought.status] ?? statusConfig.transcribed
  const actionCount = thought.action_items?.length ?? 0
  const preview = thought.raw_text.slice(0, 150) + (thought.raw_text.length > 150 ? '…' : '')

  return (
    <>
      <article
        className="bg-[--color-surface] border border-[--color-border] rounded-[--radius-xl] p-4 space-y-3 hover:border-[--color-brand]/30 transition-colors"
        aria-label={`Thought: ${preview}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        {/* Top row: category + time + delete */}
        <div className="flex items-center gap-2 flex-wrap">
          {thought.category ? (
            <button
              onClick={() => setPickerOpen(true)}
              aria-label={`Change category from ${thought.category}`}
              className="min-h-0 min-w-0 rounded-full transition-opacity hover:opacity-80 active:scale-95"
            >
              <Badge variant={categoryColor(thought.category)} dot>
                {thought.category}
              </Badge>
            </button>
          ) : (
            <button
              onClick={() => setPickerOpen(true)}
              aria-label="Assign category"
              className="min-h-0 min-w-0 rounded-full"
            >
              <Badge variant="default">Uncategorized</Badge>
            </button>
          )}

          {statusCfg.label && (
            <Badge variant={statusCfg.variant} size="sm">{statusCfg.label}</Badge>
          )}

          <span className="ml-auto text-[10px] text-[--color-text-muted]">{relativeTime(thought.created_at)}</span>

          {onDelete && (
            <IconButton
              aria-label="Delete thought"
              variant="ghost"
              size="sm"
              onClick={() => onDelete(thought.id)}
              className="min-h-0 min-w-0 w-7 h-7 opacity-0 group-hover:opacity-100 focus:opacity-100"
            >
              <TrashIcon className="w-3.5 h-3.5 text-[--color-error]" />
            </IconButton>
          )}
        </div>

        {/* Text preview */}
        <p className="text-[length:var(--font-size-sm)] text-[--color-text-secondary] leading-relaxed line-clamp-3">
          {preview}
        </p>

        {/* Bottom row: confidence + action count */}
        <div className="flex items-center gap-3 flex-wrap">
          {typeof thought.ai_confidence_score === 'number' && (
            <ConfidenceBar score={thought.ai_confidence_score} />
          )}
          {actionCount > 0 && (
            <span className="text-[10px] text-[--color-text-muted] bg-[--color-surface-2] px-2 py-0.5 rounded-full">
              {actionCount} {actionCount === 1 ? 'action' : 'actions'}
            </span>
          )}
        </div>
      </article>

      <CategoryPicker
        open={pickerOpen}
        current={thought.category}
        loading={override.isPending}
        onSelect={(cat) => {
          override.mutate({ id: thought.id, category: cat })
          setPickerOpen(false)
        }}
        onClose={() => setPickerOpen(false)}
      />
    </>
  )
}

// ── Loading skeleton ───────────────────────────────────────────────────────────

export function ThoughtCardSkeleton() {
  return (
    <div className="bg-[--color-surface] border border-[--color-border] rounded-[--radius-xl] p-4 space-y-3 animate-pulse">
      <div className="flex gap-2 items-center">
        <div className="h-5 w-20 rounded-full bg-[--color-surface-3]" />
        <div className="h-4 w-14 rounded-full bg-[--color-surface-3] ml-auto" />
      </div>
      <div className="space-y-2">
        <div className="h-3.5 bg-[--color-surface-3] rounded w-full" />
        <div className="h-3.5 bg-[--color-surface-3] rounded w-4/5" />
        <div className="h-3.5 bg-[--color-surface-3] rounded w-3/5" />
      </div>
      <div className="h-3 w-24 rounded-full bg-[--color-surface-3]" />
    </div>
  )
}
