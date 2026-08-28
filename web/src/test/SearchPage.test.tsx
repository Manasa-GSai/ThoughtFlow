import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SearchPage } from '@/pages/SearchPage'
import type { SearchResult } from '@/lib/api'

// ── Mock data ─────────────────────────────────────────────────────────────────

const mockResults: SearchResult[] = [
  {
    id: 's1',
    raw_text: 'Call the dentist for my checkup appointment',
    category: 'health',
    status: 'categorized',
    ai_confidence_score: 0.9,
    created_at: new Date(Date.now() - 3_600_000).toISOString(),
    updated_at: new Date().toISOString(),
    headline: 'Call the <mark>dentist</mark> for my checkup appointment',
    rank: 0.12,
    action_items: [],
  },
  {
    id: 's2',
    raw_text: 'Prepare the dentist invoice for Q3 finance review',
    category: 'finance',
    status: 'categorized',
    ai_confidence_score: 0.8,
    created_at: new Date(Date.now() - 7_200_000).toISOString(),
    updated_at: new Date().toISOString(),
    headline: 'Prepare the <mark>dentist</mark> invoice for Q3 finance review',
    rank: 0.08,
    action_items: [{ id: 'a1', thoughtId: 's2', task: 'Send invoice', priority: 'high', completed: false, created_at: '' }],
  },
]

vi.mock('@/hooks/useSearch', () => ({
  useSearch: vi.fn((q: string) => ({
    data: q.trim().length >= 2 ? { pages: [{ thoughts: mockResults, nextCursor: null, query: q }] } : undefined,
    isLoading: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    fetchNextPage: vi.fn(),
  })),
}))

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)

beforeEach(() => vi.clearAllMocks())

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('SearchPage', () => {
  it('renders heading and search input', () => {
    render(<SearchPage />, { wrapper })
    expect(screen.getByRole('heading', { name: /Search/i })).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
  })

  it('shows idle empty state when no query', () => {
    render(<SearchPage />, { wrapper })
    expect(screen.getByText(/Search across all your thoughts/)).toBeInTheDocument()
  })

  it('shows min-chars hint when 1 character typed', async () => {
    render(<SearchPage />, { wrapper })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'd' } })
    await waitFor(() => {
      expect(screen.getByText(/Type at least 2 characters/)).toBeInTheDocument()
    })
  })

  it('shows results when query has 2+ chars', async () => {
    render(<SearchPage />, { wrapper })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'dentist' } })
    await waitFor(() => {
      expect(screen.getByText(/2 results for "dentist"/)).toBeInTheDocument()
    })
  })

  it('renders result cards with highlighted text', async () => {
    render(<SearchPage />, { wrapper })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'dentist' } })
    await waitFor(() => {
      const marks = document.querySelectorAll('mark')
      expect(marks.length).toBeGreaterThan(0)
      expect(marks[0].textContent).toBe('dentist')
    })
  })

  it('renders category badges on results', async () => {
    render(<SearchPage />, { wrapper })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'dentist' } })
    await waitFor(() => {
      expect(screen.getByText('health')).toBeInTheDocument()
      expect(screen.getByText('finance')).toBeInTheDocument()
    })
  })

  it('shows action item task on second result', async () => {
    render(<SearchPage />, { wrapper })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'dentist' } })
    await waitFor(() => {
      expect(screen.getByText('Send invoice')).toBeInTheDocument()
    })
  })
})
