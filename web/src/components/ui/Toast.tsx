import { useEffect, useState, createContext, useContext, useCallback, type ReactNode } from 'react'
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  InformationCircleIcon,
  ExclamationTriangleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'

// ── Types ──────────────────────────────────────────────────────────────────────

export type ToastVariant = 'success' | 'error' | 'warning' | 'info'

export interface ToastMessage {
  id: string
  message: string
  variant?: ToastVariant
  duration?: number
}

// ── Context ───────────────────────────────────────────────────────────────────

interface ToastContextValue {
  toast: (message: string, variant?: ToastVariant, duration?: number) => void
  dismiss: (id: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>')
  return ctx
}

// ── Individual toast item ─────────────────────────────────────────────────────

const icons: Record<ToastVariant, typeof CheckCircleIcon> = {
  success: CheckCircleIcon,
  error:   ExclamationCircleIcon,
  warning: ExclamationTriangleIcon,
  info:    InformationCircleIcon,
}

const styles: Record<ToastVariant, string> = {
  success: 'bg-[--color-success-bg] border-[--color-success]/30 text-[--color-success]',
  error:   'bg-[--color-error-bg] border-[--color-error]/30 text-[--color-error]',
  warning: 'bg-[--color-warning-bg] border-[--color-warning]/30 text-[--color-warning]',
  info:    'bg-[--color-info-bg] border-[--color-info]/30 text-[--color-info]',
}

function ToastItem({ toast: t, onDismiss }: { toast: ToastMessage; onDismiss: (id: string) => void }) {
  const [visible, setVisible] = useState(false)
  const variant = t.variant ?? 'info'
  const Icon = icons[variant]

  useEffect(() => {
    requestAnimationFrame(() => setVisible(true))
    const timer = setTimeout(() => { setVisible(false); setTimeout(() => onDismiss(t.id), 300) }, t.duration ?? 4000)
    return () => clearTimeout(timer)
  }, [t.id, t.duration, onDismiss])

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={[
        'flex items-start gap-3 px-4 py-3 rounded-[--radius-lg] border shadow-[--shadow-lg]',
        'text-[length:var(--font-size-sm)] font-medium max-w-sm w-full',
        'transition-all duration-300',
        styles[variant],
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2',
      ].join(' ')}
    >
      <Icon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
      <p className="flex-1">{t.message}</p>
      <button
        onClick={() => { setVisible(false); setTimeout(() => onDismiss(t.id), 300) }}
        aria-label="Dismiss notification"
        className="shrink-0 opacity-60 hover:opacity-100 transition-opacity min-h-0 min-w-0 h-5 w-5"
      >
        <XMarkIcon className="w-4 h-4" />
      </button>
    </div>
  )
}

// ── Provider ──────────────────────────────────────────────────────────────────

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const toast = useCallback((message: string, variant: ToastVariant = 'info', duration = 4000) => {
    const id = crypto.randomUUID()
    setToasts((prev) => [...prev, { id, message, variant, duration }])
  }, [])

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={{ toast, dismiss }}>
      {children}
      {/* Toast portal */}
      <div
        className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none w-full px-4"
        aria-label="Notifications"
      >
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto w-full max-w-sm">
            <ToastItem toast={t} onDismiss={dismiss} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
