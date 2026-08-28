import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DashboardPage } from '@/pages/DashboardPage'
import { ActionItemRow } from '@/components/dashboard/ActionItemRow'
import { CategoryChart } from '@/components/dashboard/CategoryChart'
import { CaptureStats } from '@/components/dashboard/CaptureStats'
import type { ActionItem } from '@/lib/api'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockItems: ActionItem[] = [
  {
    id: 'a1',
    thoughtId: 't1',
    task: 'Call the dentist',
    priority: 'high',
    due_date: new Date().toISOString().split('T')[0],
    completed: false,
    created_at: new Date().toISOString(),
    thoughtPreview: 'Schedule checkup',
  },
  {
    id: 'a2',
    thoughtId: 't2',
    task: 'Prepare Q3 budget',
    priority: 'medium',
    due_date: new Date().toISOString().split('T')[0],
    completed: false,
    created_at: new Date().toISOString(),
  },
]

vi.mock('@/hooks/useDashboard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useDashboard')>()
  return {
    ...actual,
    usePriorityItems: () => ({
      data: { overdue: ['a1'], items: mockItems },
      isLoading: false,
      isError: false,
    }),
    useUpcomingItems: () => ({
      data: [],
      isLoading: false,
    }),
    useCaptureStats: () => ({
      data: { today: 3, thisWeek: 12, total: 47, byCategory: { work: 20, health: 15, errands: 12 } },
      isLoading: false,
    }),
    useCompleteItem: () => ({ mutate: vi.fn(), isPending: false }),
    useSnoozeItem: () => ({ mutate: vi.fn(), isPending: false }),
  }
})

const authState = { user: { display_name: 'Marcus', email: 'm@test.com', tier: 'pro' }, accessToken: 'tok', clearAuth: vi.fn() }
vi.mock('@/store/auth.store', () => ({
  useAuthStore: (sel?: (s: typeof authState) => unknown) => sel ? sel(authState) : authState,
}))

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)

beforeEach(() => vi.clearAllMocks())

// ── DashboardPage ─────────────────────────────────────────────────────────────

describe('DashboardPage', () => {
  it('renders greeting with user first name', () => {
    render(<DashboardPage />, { wrapper })
    expect(screen.getByText(/Marcus/)).toBeInTheDocument()
  })

  it('renders capture stats', () => {
    render(<DashboardPage />, { wrapper })
    expect(screen.getByLabelText(/3 Today/)).toBeInTheDocument()
    expect(screen.getByLabelText(/12 This week/)).toBeInTheDocument()
    expect(screen.getByLabelText(/47 Total/)).toBeInTheDocument()
  })

  it('renders priority section heading', () => {
    render(<DashboardPage />, { wrapper })
    expect(screen.getByText("Today's Priorities")).toBeInTheDocument()
  })

  it('renders priority action items', () => {
    render(<DashboardPage />, { wrapper })
    expect(screen.getAllByText('Call the dentist')[0]).toBeInTheDocument()
    expect(screen.getAllByText('Prepare Q3 budget')[0]).toBeInTheDocument()
  })

  it('shows overdue badge', () => {
    render(<DashboardPage />, { wrapper })
    expect(screen.getAllByText(/overdue/i)[0]).toBeInTheDocument()
  })

  it('renders category breakdown section', () => {
    render(<DashboardPage />, { wrapper })
    expect(screen.getByText('Category Breakdown')).toBeInTheDocument()
  })

  it('does not show pro upsell for pro user', () => {
    render(<DashboardPage />, { wrapper })
    expect(screen.queryByText('Upgrade to Pro')).not.toBeInTheDocument()
  })
})

// ── ActionItemRow ─────────────────────────────────────────────────────────────

describe('ActionItemRow', () => {
  it('renders task text', () => {
    render(<ActionItemRow item={mockItems[0]} />, { wrapper })
    expect(screen.getAllByText('Call the dentist')[0]).toBeInTheDocument()
  })

  it('shows high priority badge', () => {
    render(<ActionItemRow item={mockItems[0]} />, { wrapper })
    expect(screen.getByText('High')).toBeInTheDocument()
  })

  it('shows overdue styling when isOverdue', () => {
    const { container } = render(<ActionItemRow item={mockItems[0]} isOverdue />, { wrapper })
    expect(container.querySelector('.bg-\\[--color-error-bg\\]')).toBeInTheDocument()
  })

  it('complete button is present with aria-label', () => {
    render(<ActionItemRow item={mockItems[0]} />, { wrapper })
    expect(screen.getByRole('button', { name: /Mark complete/i })).toBeInTheDocument()
  })

  it('opens snooze modal when snooze button clicked', async () => {
    render(<ActionItemRow item={mockItems[0]} />, { wrapper })
    fireEvent.click(screen.getByRole('button', { name: /Snooze/i }))
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
  })
})

// ── CategoryChart ─────────────────────────────────────────────────────────────

describe('CategoryChart', () => {
  it('renders chart with categories', () => {
    render(<CategoryChart data={{ work: 20, health: 15, errands: 12 }} />)
    expect(screen.getByText('work')).toBeInTheDocument()
    expect(screen.getByText('health')).toBeInTheDocument()
  })

  it('renders total count in SVG', () => {
    render(<CategoryChart data={{ work: 20, health: 15 }} />)
    expect(screen.getByText('35')).toBeInTheDocument()
  })

  it('renders nothing when data is empty', () => {
    const { container } = render(<CategoryChart data={{}} />)
    expect(container.firstChild).toBeNull()
  })
})

// ── CaptureStats ──────────────────────────────────────────────────────────────

describe('CaptureStats', () => {
  it('renders all three stat tiles', () => {
    render(<CaptureStats today={3} thisWeek={12} total={47} />)
    expect(screen.getByLabelText('3 Today')).toBeInTheDocument()
    expect(screen.getByLabelText('12 This week')).toBeInTheDocument()
    expect(screen.getByLabelText('47 Total')).toBeInTheDocument()
  })
})
