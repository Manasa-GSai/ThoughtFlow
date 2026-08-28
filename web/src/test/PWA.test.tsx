import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { InstallBanner, UpdateBanner } from '@/components/PWABanners'

// Mock usePWA hooks so we don't need virtual:pwa-register
vi.mock('@/hooks/usePWA', () => ({
  useInstallPrompt: vi.fn(() => ({
    isInstallable: false,
    isInstalled: false,
    install: vi.fn(),
    dismiss: vi.fn(),
  })),
  useSWUpdate: vi.fn(() => ({
    showUpdate: false,
    applyUpdate: vi.fn(),
    dismissUpdate: vi.fn(),
  })),
}))

import { useInstallPrompt, useSWUpdate } from '@/hooks/usePWA'

beforeEach(() => vi.clearAllMocks())

// ── InstallBanner ─────────────────────────────────────────────────────────────

describe('InstallBanner', () => {
  it('renders nothing when not installable', () => {
    const { container } = render(<InstallBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('renders install banner when installable', () => {
    vi.mocked(useInstallPrompt).mockReturnValue({
      isInstallable: true,
      isInstalled: false,
      install: vi.fn(),
      dismiss: vi.fn(),
    })
    render(<InstallBanner />)
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByText('Install ThoughtFlow')).toBeInTheDocument()
  })

  it('calls install when Install button clicked', () => {
    const install = vi.fn()
    vi.mocked(useInstallPrompt).mockReturnValue({
      isInstallable: true,
      isInstalled: false,
      install,
      dismiss: vi.fn(),
    })
    render(<InstallBanner />)
    fireEvent.click(screen.getByRole('button', { name: 'Install' }))
    expect(install).toHaveBeenCalledOnce()
  })

  it('calls dismiss when X button clicked', () => {
    const dismiss = vi.fn()
    vi.mocked(useInstallPrompt).mockReturnValue({
      isInstallable: true,
      isInstalled: false,
      install: vi.fn(),
      dismiss,
    })
    render(<InstallBanner />)
    fireEvent.click(screen.getByRole('button', { name: /dismiss install/i }))
    expect(dismiss).toHaveBeenCalledOnce()
  })
})

// ── UpdateBanner ──────────────────────────────────────────────────────────────

describe('UpdateBanner', () => {
  it('renders nothing when no update', () => {
    const { container } = render(<UpdateBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('renders update banner when update available', () => {
    vi.mocked(useSWUpdate).mockReturnValue({
      showUpdate: true,
      applyUpdate: vi.fn(),
      dismissUpdate: vi.fn(),
    })
    render(<UpdateBanner />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Update available')).toBeInTheDocument()
  })

  it('calls applyUpdate when Reload clicked', () => {
    const applyUpdate = vi.fn()
    vi.mocked(useSWUpdate).mockReturnValue({
      showUpdate: true,
      applyUpdate,
      dismissUpdate: vi.fn(),
    })
    render(<UpdateBanner />)
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(applyUpdate).toHaveBeenCalledOnce()
  })

  it('calls dismissUpdate when dismissed', () => {
    const dismissUpdate = vi.fn()
    vi.mocked(useSWUpdate).mockReturnValue({
      showUpdate: true,
      applyUpdate: vi.fn(),
      dismissUpdate,
    })
    render(<UpdateBanner />)
    fireEvent.click(screen.getByRole('button', { name: /dismiss update/i }))
    expect(dismissUpdate).toHaveBeenCalledOnce()
  })
})
