import { useEffect, useRef, type ReactNode } from 'react'
import { XMarkIcon } from '@heroicons/react/24/outline'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  description?: string
  size?: 'sm' | 'md' | 'lg'
  children: ReactNode
}

const sizeStyles = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
}

export function Modal({ open, onClose, title, description, size = 'md', children }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement
      dialog.showModal()
    } else {
      dialog.close()
      previousFocusRef.current?.focus()
    }
  }, [open])

  // Close on backdrop click
  const handleClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    const rect = dialogRef.current?.getBoundingClientRect()
    if (!rect) return
    const { clientX: x, clientY: y } = e
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      onClick={handleClick}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      aria-labelledby={title ? 'modal-title' : undefined}
      aria-describedby={description ? 'modal-desc' : undefined}
      className={[
        'w-full m-auto',
        'bg-[--color-surface] border border-[--color-border] rounded-[--radius-xl]',
        'shadow-[--shadow-lg] text-[--color-text-primary]',
        'backdrop:bg-black/60 backdrop:backdrop-blur-sm',
        'open:flex open:flex-col',
        sizeStyles[size],
      ].join(' ')}
      style={{ padding: 0 }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-[--color-border]">
        {title && (
          <h2
            id="modal-title"
            className="font-[family-name:var(--font-heading)] text-[length:var(--font-size-lg)] font-semibold"
          >
            {title}
          </h2>
        )}
        <button
          onClick={onClose}
          aria-label="Close dialog"
          className="ml-auto text-[--color-text-muted] hover:text-[--color-text-primary] transition min-h-0 min-w-0 h-8 w-8 flex items-center justify-center rounded-[--radius-md] hover:bg-[--color-surface-2]"
        >
          <XMarkIcon className="w-5 h-5" />
        </button>
      </div>

      {/* Body */}
      <div className="px-6 py-4 flex-1 overflow-y-auto">
        {description && (
          <p id="modal-desc" className="text-[--color-text-secondary] text-[length:var(--font-size-sm)] mb-4">
            {description}
          </p>
        )}
        {children}
      </div>
    </dialog>
  )
}

export function ModalFooter({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex items-center justify-end gap-3 px-6 py-4 border-t border-[--color-border] ${className}`}>
      {children}
    </div>
  )
}
