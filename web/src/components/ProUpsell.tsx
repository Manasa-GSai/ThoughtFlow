import { useState } from 'react'
import { SparklesIcon, XMarkIcon } from '@heroicons/react/24/outline'

interface ProUpsellProps {
  /** Where to show the upsell. 'post_categorize' = after manual categorization. */
  context: 'post_categorize'
}

/**
 * Subtle one-per-session dismissable Pro upsell banner.
 * Shown after a Free-tier user manually categorizes a thought (AC: Pro upsell).
 */
export function ProUpsell({ context: _context }: ProUpsellProps) {
  const [dismissed, setDismissed] = useState(false)

  if (dismissed) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 bg-[--color-brand]/10 border border-[--color-brand]/20 rounded-[--radius-lg] px-3 py-2.5 text-[length:var(--font-size-xs)]"
    >
      <SparklesIcon className="w-4 h-4 text-[--color-brand-light] shrink-0" aria-hidden="true" />
      <span className="text-[--color-text-secondary] flex-1">
        <strong className="text-[--color-brand-light]">Pro tip:</strong>{' '}
        Upgrade to Pro for automatic AI categorization
      </span>
      <button
        aria-label="Dismiss upgrade suggestion"
        onClick={() => setDismissed(true)}
        className="text-[--color-text-muted] hover:text-[--color-text-secondary] focus-visible:outline-2 focus-visible:outline-[--color-brand] rounded"
      >
        <XMarkIcon className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  )
}
