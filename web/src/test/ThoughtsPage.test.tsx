import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThoughtsPage } from '@/pages/ThoughtsPage'
import { ThoughtCard, ThoughtCardSkeleton } from '@/components/ThoughtCard'
import { CategoryFilterBar } from '@/components/CategoryFilterBar'
import type { Thought } from '@/lib/api'

// ── Mocks ──────────────────────────────────────────────────────────────────────

const mockThoughts: Thought[] = [
  {
    id: '1',
    raw_text: 'Call the dentist about checkup appointment this Friday',
    category: 'health',
    status: 'categorized',
    ai_confidence_score: 0.91,
    created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    updated_at: new Date().toISOString(),
    action_items: [{ id: 'a1', thoughtId: '1', task: 'Call dentist', priority: 'high', completed: false, created_at: '' }],
  },
  {
    id: '2',
    raw_text: 'Prepare Q3 budget presentation for Monday morning standup with the finance team',
    category: 'work',
    status: 'categorized',
    ai_confidence_score: 0.75,
    created_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    updated_at: new Date().toISOString(),
    action_items: [],
  },
]

vi.mock('@/hooks/useThoughts', () => ({
  useThoughts: () => ({
    data: { pages: [{ thoughts: mockThoughts, nextCursor: undefined }] },
    isLoading: false,
    isError: false,
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    refetch: vi.fn(),
  }),
  useCategoryOverride: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useDeleteThought: () => ({
    mutate: vi.fn(),
  }),
}))

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)

beforeEach(() => vi.clearAllMocks())

// ── ThoughtCard tests ─────────────────────────────────────────────────────────

describe('ThoughtCard', () => {
  it('renders thought text preview', () => {
    render(<ThoughtCard thought={mockThoughts[0]} />, { wrapper })
    expect(screen.getByText(/Call the dentist/)).toBeInTheDocument()
  })

  it('renders category badge', () => {
    render(<ThoughtCard thought={mockThoughts[0]} />, { wrapper })
    expect(screen.getByText('health')).toBeInTheDocument()
  })

  it('renders confidence bar aria-label', () => {
    render(<ThoughtCard thought={mockThoughts[0]} />, { wrapper })
    expect(screen.getByLabelText(/AI confidence 91%/)).toBeInTheDocument()
  })

  it('shows action item count', () => {
    render(<ThoughtCard thought={mockThoughts[0]} />, { wrapper })
    expect(screen.getByText('1 action')).toBeInTheDocument()
  })

  it('shows relative timestamp', () => {
    render(<ThoughtCard thought={mockThoughts[0]} />, { wrapper })
    expect(screen.getByText(/ago/)).toBeInTheDocument()
  })

  it('opens category picker when category badge clicked', async () => {
    render(<ThoughtCard thought={mockThoughts[0]} />, { wrapper })
    fireEvent.click(screen.getByRole('button', { name: /Change category/i }))
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
  })

  it('renders skeleton without crash', () => {
    const { container } = render(<ThoughtCardSkeleton />)
    expect(container.firstChild).toBeTruthy()
  })
})

// ── CategoryFilterBar tests ───────────────────────────────────────────────────

describe('CategoryFilterBar', () => {
  it('renders All filter selected by default', () => {
    render(<CategoryFilterBar selected={undefined} onChange={vi.fn()} />)
    const allBtn = screen.getByRole('tab', { name: 'All' })
    expect(allBtn).toHaveAttribute('aria-selected', 'true')
  })

  it('calls onChange when a category is selected', () => {
    const fn = vi.fn()
    render(<CategoryFilterBar selected={undefined} onChange={fn} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Work' }))
    expect(fn).toHaveBeenCalledWith('work')
  })

  it('marks selected category as active', () => {
    render(<CategoryFilterBar selected="health" onChange={vi.fn()} />)
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveAttribute('aria-selected', 'true')
  })

  it('calls onChange with undefined when All is clicked', () => {
    const fn = vi.fn()
    render(<CategoryFilterBar selected="work" onChange={fn} />)
    fireEvent.click(screen.getByRole('tab', { name: 'All' }))
    expect(fn).toHaveBeenCalledWith(undefined)
  })
})

// ── ThoughtsPage tests ────────────────────────────────────────────────────────

describe('ThoughtsPage', () => {
  it('renders page heading', () => {
    render(<ThoughtsPage />, { wrapper })
    expect(screen.getByRole('heading', { name: /Thoughts/i })).toBeInTheDocument()
  })

  it('renders thought cards', () => {
    render(<ThoughtsPage />, { wrapper })
    expect(screen.getByText(/Call the dentist/)).toBeInTheDocument()
    expect(screen.getByText(/Q3 budget/)).toBeInTheDocument()
  })

  it('renders category filter bar', () => {
    render(<ThoughtsPage />, { wrapper })
    expect(screen.getByRole('tablist')).toBeInTheDocument()
  })

  it('shows thought count', () => {
    render(<ThoughtsPage />, { wrapper })
    expect(screen.getByText(/2 captured/)).toBeInTheDocument()
  })
})
