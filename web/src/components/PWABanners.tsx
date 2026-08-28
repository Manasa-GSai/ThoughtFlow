import { ArrowDownTrayIcon, ArrowPathIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { useInstallPrompt, useSWUpdate } from '@/hooks/usePWA'

// ── Install prompt banner ─────────────────────────────────────────────────────

export function InstallBanner() {
  const { isInstallable, install, dismiss } = useInstallPrompt()

  if (!isInstallable) return null

  return (
    <div
      role="banner"
      className="fixed bottom-20 left-4 right-4 z-40 flex items-center gap-3 px-4 py-3 bg-[--color-surface] border border-[--color-brand]/40 rounded-[--radius-xl] shadow-[--shadow-lg]"
    >
      <ArrowDownTrayIcon className="w-5 h-5 text-[--color-brand-light] shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-[length:var(--font-size-sm)] font-medium text-[--color-text-primary]">Install ThoughtFlow</p>
        <p className="text-[10px] text-[--color-text-muted]">Add to home screen for one-tap capture</p>
      </div>
      <button
        onClick={install}
        className="shrink-0 bg-[--color-brand] hover:bg-[--color-brand-dark] text-white text-[length:var(--font-size-xs)] font-semibold px-3 py-1.5 rounded-full transition min-h-0 min-w-0"
      >
        Install
      </button>
      <button
        onClick={dismiss}
        aria-label="Dismiss install prompt"
        className="shrink-0 text-[--color-text-muted] hover:text-[--color-text-primary] transition min-h-0 min-w-0 p-1"
      >
        <XMarkIcon className="w-4 h-4" />
      </button>
    </div>
  )
}

// ── SW update banner ──────────────────────────────────────────────────────────

export function UpdateBanner() {
  const { showUpdate, applyUpdate, dismissUpdate } = useSWUpdate()

  if (!showUpdate) return null

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed top-16 left-4 right-4 z-50 flex items-center gap-3 px-4 py-3 bg-[--color-info-bg] border border-[--color-info]/40 rounded-[--radius-xl] shadow-[--shadow-lg]"
    >
      <ArrowPathIcon className="w-5 h-5 text-[--color-info] shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-[length:var(--font-size-sm)] font-medium text-[--color-text-primary]">Update available</p>
        <p className="text-[10px] text-[--color-text-muted]">Reload to get the latest version</p>
      </div>
      <button
        onClick={applyUpdate}
        className="shrink-0 bg-[--color-info] hover:opacity-90 text-white text-[length:var(--font-size-xs)] font-semibold px-3 py-1.5 rounded-full transition min-h-0 min-w-0"
      >
        Reload
      </button>
      <button
        onClick={dismissUpdate}
        aria-label="Dismiss update notification"
        className="shrink-0 text-[--color-text-muted] hover:text-[--color-text-primary] transition min-h-0 min-w-0 p-1"
      >
        <XMarkIcon className="w-4 h-4" />
      </button>
    </div>
  )
}
