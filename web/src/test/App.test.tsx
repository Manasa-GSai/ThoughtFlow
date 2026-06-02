import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LoginPage } from '@/pages/auth/LoginPage'

// Mock navigation
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return { ...actual, useNavigate: () => vi.fn() }
})

// Mock api
vi.mock('@/lib/api', () => ({
  authApi: { login: vi.fn(), logout: vi.fn() },
  thoughtsApi: {},
  actionItemsApi: {},
  categoriesApi: {},
}))

describe('LoginPage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('renders sign in form', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    )
    expect(screen.getByText('ThoughtFlow')).toBeInTheDocument()
    expect(screen.getAllByText('Sign in').length).toBeGreaterThan(0)
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('••••••••')).toBeInTheDocument()
  })

  it('shows register link', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    )
    expect(screen.getByText('Register')).toBeInTheDocument()
  })
})
