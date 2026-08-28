import { useState, useEffect, useCallback } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

// ── Install prompt ────────────────────────────────────────────────────────────

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function useInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstallable, setIsInstallable] = useState(false)
  const [isInstalled, setIsInstalled] = useState(false)

  useEffect(() => {
    // Check if already running as standalone PWA
    if (window.matchMedia('(display-mode: standalone)').matches) {
      setIsInstalled(true)
      return
    }

    // Track visit count for "show after 2nd visit" logic
    const visits = parseInt(localStorage.getItem('tf-visits') ?? '0', 10) + 1
    localStorage.setItem('tf-visits', String(visits))

    const handler = (e: Event) => {
      e.preventDefault()
      const prompt = e as BeforeInstallPromptEvent
      setDeferredPrompt(prompt)
      if (visits >= 2) setIsInstallable(true)
    }

    window.addEventListener('beforeinstallprompt', handler)
    window.addEventListener('appinstalled', () => {
      setIsInstalled(true)
      setIsInstallable(false)
      setDeferredPrompt(null)
    })

    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  const install = useCallback(async () => {
    if (!deferredPrompt) return
    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    if (outcome === 'accepted') {
      setIsInstalled(true)
      setIsInstallable(false)
    }
    setDeferredPrompt(null)
  }, [deferredPrompt])

  const dismiss = useCallback(() => {
    setIsInstallable(false)
    localStorage.setItem('tf-install-dismissed', 'true')
  }, [])

  return { isInstallable, isInstalled, install, dismiss }
}

// ── SW update notification ────────────────────────────────────────────────────

export function useSWUpdate() {
  const { needRefresh, updateServiceWorker } = useRegisterSW({
    onRegistered(r) {
      // Poll for updates every 60 minutes in production
      if (r) {
        setInterval(() => r.update(), 60 * 60 * 1000)
      }
    },
  })

  const [showUpdate, setShowUpdate] = needRefresh

  const applyUpdate = useCallback(async () => {
    await updateServiceWorker(true)
    setShowUpdate(false)
  }, [updateServiceWorker, setShowUpdate])

  const dismissUpdate = useCallback(() => setShowUpdate(false), [setShowUpdate])

  return { showUpdate, applyUpdate, dismissUpdate }
}
