import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SettingsPage } from '@/pages/SettingsPage'
import { ToastProvider } from '@/components/ui/Toast'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockProfile = {
  id: 'u1',
  email: 'alice@example.com',
  display_name: 'Alice',
  tier: 'free' as const,
  created_at: '2026-01-15T00:00:00Z',
  stats: { thought_count: 42, action_item_count: 7 },
}

vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({ data: mockProfile, isLoading: false }),
  useUpdateProfile: () => ({
    mutateAsync: vi.fn().mockResolvedValue(mockProfile),
    isPending: false,
  }),
}))

vi.mock('@/hooks/useAuth', () => ({
  useLogout: () => ({ mutate: vi.fn(), isPending: false }),
}))

const authState = {
  user: { id: 'u1', email: 'alice@example.com', display_name: 'Alice', tier: 'free' as const },
  accessToken: 'tok',
  setAuth: vi.fn(),
  setUser: vi.fn(),
  clearAuth: vi.fn(),
  isAuthenticated: () => true,
}
vi.mock('@/store/auth.store', () => ({
  useAuthStore: (sel?: (s: typeof authState) => unknown) => sel ? sel(authState) : authState,
}))

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider>
      <MemoryRouter>{children}</MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>
)

beforeEach(() => vi.clearAllMocks())

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('SettingsPage', () => {
  it('renders settings heading', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByRole('heading', { name: /Settings/i })).toBeInTheDocument()
  })

  it('shows user display name and email', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('alice@example.com')).toBeInTheDocument()
  })

  it('shows stats tiles', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByText('42')).toBeInTheDocument()   // thought count
    expect(screen.getByText('7')).toBeInTheDocument()    // action count
  })

  it('shows member since date', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByText(/Member since/)).toBeInTheDocument()
    expect(screen.getByText(/January 2026/)).toBeInTheDocument()
  })

  it('shows upgrade button for free users', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getAllByRole('button', { name: /Upgrade/i })[0]).toBeInTheDocument()
  })

  it('shows pro upsell in sync section for free users', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByText(/Upgrade to Pro for sync/)).toBeInTheDocument()
  })

  it('opens name edit form when Edit is clicked', async () => {
    render(<SettingsPage />, { wrapper })
    fireEvent.click(screen.getByRole('button', { name: /Edit/i }))
    await waitFor(() => {
      expect(screen.getByLabelText(/Display name/)).toBeInTheDocument()
    })
  })

  it('shows validation error when saving empty name', async () => {
    render(<SettingsPage />, { wrapper })
    fireEvent.click(screen.getByRole('button', { name: /Edit/i }))
    const input = await screen.findByLabelText(/Display name/)
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /Save/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/cannot be empty/)
  })

  it('renders theme toggle button', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByLabelText(/Switch to (light|dark) mode/)).toBeInTheDocument()
  })

  it('renders storage progress bar', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
  })

  it('renders export and delete buttons', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByText('Export data')).toBeInTheDocument()
    expect(screen.getByText('Delete account')).toBeInTheDocument()
  })

  it('renders sign out button', () => {
    render(<SettingsPage />, { wrapper })
    expect(screen.getByRole('button', { name: /Sign out/i })).toBeInTheDocument()
  })
})
