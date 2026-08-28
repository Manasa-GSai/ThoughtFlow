import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LoginPage } from '@/pages/auth/LoginPage'
import { RegisterPage } from '@/pages/auth/RegisterPage'

vi.mock('@/lib/api', () => ({
  authApi: { login: vi.fn(), logout: vi.fn(), register: vi.fn(), refresh: vi.fn() },
  thoughtsApi: {},
  actionItemsApi: {},
  categoriesApi: {},
}))

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)

describe('LoginPage', () => {
  it('renders sign in form', () => {
    render(<LoginPage />, { wrapper })
    expect(screen.getByText('ThoughtFlow')).toBeInTheDocument()
    expect(screen.getAllByText('Sign in').length).toBeGreaterThan(0)
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('••••••••')).toBeInTheDocument()
  })

  it('shows register link', () => {
    render(<LoginPage />, { wrapper })
    expect(screen.getByText('Register')).toBeInTheDocument()
  })
})

describe('RegisterPage', () => {
  it('renders registration form', () => {
    render(<RegisterPage />, { wrapper })
    expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
    expect(screen.getByLabelText('Confirm password')).toBeInTheDocument()
  })

  it('shows password rules when typing', async () => {
    const { getByLabelText } = render(<RegisterPage />, { wrapper })
    const pw = getByLabelText('Password')
    pw.focus()
    // Rules appear only when there's input — trigger by simulating typing
    await import('@testing-library/user-event').then(async ({ default: userEvent }) => {
      await userEvent.type(pw, 'a')
    })
    expect(screen.getByText('At least 8 characters')).toBeInTheDocument()
  })

  it('shows sign in link', () => {
    render(<RegisterPage />, { wrapper })
    expect(screen.getByText('Sign in')).toBeInTheDocument()
  })
})
