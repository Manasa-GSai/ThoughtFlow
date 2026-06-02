import { useState } from 'react'
import { type ActionItem } from '@/lib/api'
import { Badge } from '@/components/ui/Badge'
import { IconButton } from '@/components/ui/IconButton'
import { Modal, ModalFooter } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { useCompleteItem, useSnoozeItem, formatDate } from '@/hooks/useDashboard'
import { CheckIcon, ClockIcon } from '@heroicons/react/24/outline'
import { CheckCircleIcon } from '@heroicons/react/24/solid'

const priorityConfig = {
  high:   { variant: 'error'   as const, label: 'High' },
  medium: { variant: 'warning' as const, label: 'Med' },
  low:    { variant: 'default' as const, label: 'Low' },
}

interface ActionItemRowProps {
  item: ActionItem
  isOverdue?: boolean
  justCompleted?: boolean
}

export function ActionItemRow({ item, isOverdue, justCompleted }: ActionItemRowProps) {
  const [snoozeOpen, setSnoozeOpen] = useState(false)
  const [snoozeDate, setSnoozeDate] = useState('')
  const [done, setDone] = useState(false)
  const complete = useCompleteItem()
  const snooze = useSnoozeItem()

  const cfg = priorityConfig[item.priority] ?? priorityConfig.low

  const handleComplete = () => {
    setDone(true)
    complete.mutate(item.id)
  }

  const handleSnooze = () => {
    if (!snoozeDate) return
    snooze.mutate({ id: item.id, due_date: snoozeDate })
    setSnoozeOpen(false)
  }

  if (done || justCompleted) {
    return (
      <div className="flex items-center gap-3 px-4 py-3 rounded-[--radius-lg] bg-[--color-success-bg]/50 border border-[--color-success]/20 animate-in fade-in duration-300">
        <CheckCircleIcon className="w-5 h-5 text-[--color-success] shrink-0" aria-hidden="true" />
        <p className="text-[length:var(--font-size-sm)] text-[--color-text-muted] line-through flex-1">{item.task}</p>
      </div>
    )
  }

  return (
    <>
      <div
        className={[
          'flex items-start gap-3 px-4 py-3 rounded-[--radius-lg] border transition-colors',
          isOverdue
            ? 'bg-[--color-error-bg] border-[--color-error]/30'
            : 'bg-[--color-surface] border-[--color-border]',
        ].join(' ')}
        role="listitem"
      >
        {/* Complete button */}
        <button
          onClick={handleComplete}
          disabled={complete.isPending}
          aria-label={`Mark complete: ${item.task}`}
          className="mt-0.5 w-5 h-5 rounded-full border-2 border-[--color-border] hover:border-[--color-success] hover:bg-[--color-success]/10 flex items-center justify-center transition shrink-0 min-h-0 min-w-0"
        >
          {complete.isPending && <CheckIcon className="w-3 h-3 text-[--color-success] animate-pulse" />}
        </button>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <p className="text-[length:var(--font-size-sm)] text-[--color-text-primary] leading-snug">{item.task}</p>
          {item.thoughtPreview && (
            <p className="text-[10px] text-[--color-text-muted] mt-0.5 truncate">from: {item.thoughtPreview}</p>
          )}
          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            <Badge variant={cfg.variant} size="sm" dot>{cfg.label}</Badge>
            {item.due_date && (
              <span className={`text-[10px] flex items-center gap-1 ${isOverdue ? 'text-[--color-error]' : 'text-[--color-text-muted]'}`}>
                <ClockIcon className="w-3 h-3" aria-hidden="true" />
                {isOverdue ? `Overdue · ${formatDate(item.due_date)}` : formatDate(item.due_date)}
              </span>
            )}
          </div>
        </div>

        {/* Snooze */}
        <IconButton
          aria-label={`Snooze: ${item.task}`}
          variant="ghost"
          size="sm"
          onClick={() => setSnoozeOpen(true)}
          className="shrink-0 mt-0.5 min-h-0 min-w-0 w-7 h-7"
        >
          <ClockIcon className="w-4 h-4" />
        </IconButton>
      </div>

      {/* Snooze modal */}
      <Modal open={snoozeOpen} onClose={() => setSnoozeOpen(false)} title="Reschedule" size="sm">
        <div className="space-y-4 py-2">
          <p className="text-[length:var(--font-size-sm)] text-[--color-text-secondary] line-clamp-2">{item.task}</p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="snooze-date" className="text-[length:var(--font-size-xs)] font-medium text-[--color-text-muted] uppercase tracking-wide">
              New due date
            </label>
            <input
              id="snooze-date"
              type="date"
              value={snoozeDate}
              min={new Date().toISOString().split('T')[0]}
              onChange={(e) => setSnoozeDate(e.target.value)}
              className="w-full bg-[--color-surface-2] border border-[--color-border] rounded-[--radius-lg] px-4 py-3 text-[--color-text-primary] text-[length:var(--font-size-sm)] focus:outline-none focus:border-[--color-brand] transition"
            />
          </div>
        </div>
        <ModalFooter>
          <Button variant="ghost" size="sm" onClick={() => setSnoozeOpen(false)}>Cancel</Button>
          <Button size="sm" disabled={!snoozeDate || snooze.isPending} loading={snooze.isPending} onClick={handleSnooze}>
            Reschedule
          </Button>
        </ModalFooter>
      </Modal>
    </>
  )
}
