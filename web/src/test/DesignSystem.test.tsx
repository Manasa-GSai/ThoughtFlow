import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Card, CardTitle, CardBody } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { IconButton } from '@/components/ui/IconButton'
import { Modal, ModalFooter } from '@/components/ui/Modal'
import { ToastProvider, useToast } from '@/components/ui/Toast'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import { MemoryRouter } from 'react-router-dom'

// ── Button ─────────────────────────────────────────────────────────────────────

describe('Button', () => {
  it('renders children', () => {
    render(<Button>Click me</Button>)
    expect(screen.getByRole('button', { name: 'Click me' })).toBeInTheDocument()
  })

  it('fires onClick', () => {
    const fn = vi.fn()
    render(<Button onClick={fn}>Go</Button>)
    fireEvent.click(screen.getByRole('button'))
    expect(fn).toHaveBeenCalledOnce()
  })

  it('is disabled when disabled prop set', () => {
    render(<Button disabled>Nope</Button>)
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('shows spinner and aria-busy when loading', () => {
    render(<Button loading>Save</Button>)
    const btn = screen.getByRole('button')
    expect(btn).toHaveAttribute('aria-busy', 'true')
    expect(btn).toBeDisabled()
  })

  it('renders all variants without crash', () => {
    const { rerender } = render(<Button variant="primary">P</Button>)
    rerender(<Button variant="secondary">S</Button>)
    rerender(<Button variant="ghost">G</Button>)
    rerender(<Button variant="danger">D</Button>)
    expect(screen.getByRole('button')).toBeInTheDocument()
  })
})

// ── Input ─────────────────────────────────────────────────────────────────────

describe('Input', () => {
  it('renders label and input', () => {
    render(<Input label="Email" />)
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
  })

  it('shows error message with role=alert', () => {
    render(<Input label="Email" error="Required" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Required')
  })

  it('sets aria-invalid when error present', () => {
    render(<Input label="Email" error="Bad" />)
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true')
  })

  it('accepts and displays typed value', () => {
    render(<Input label="Name" />)
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Sarah' } })
    expect(input.value).toBe('Sarah')
  })
})

describe('Textarea', () => {
  it('renders with label', () => {
    render(<Textarea label="Thought" />)
    expect(screen.getByLabelText('Thought')).toBeInTheDocument()
  })

  it('shows error', () => {
    render(<Textarea label="Thought" error="Too short" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Too short')
  })
})

// ── Card ──────────────────────────────────────────────────────────────────────

describe('Card', () => {
  it('renders children', () => {
    render(
      <Card>
        <CardTitle>My Card</CardTitle>
        <CardBody>Body text</CardBody>
      </Card>
    )
    expect(screen.getByText('My Card')).toBeInTheDocument()
    expect(screen.getByText('Body text')).toBeInTheDocument()
  })

  it('applies interactive class on interactive prop', () => {
    const { container } = render(<Card interactive>Content</Card>)
    expect(container.firstChild).toHaveClass('cursor-pointer')
  })
})

// ── Badge ─────────────────────────────────────────────────────────────────────

describe('Badge', () => {
  it('renders text content', () => {
    render(<Badge>Active</Badge>)
    expect(screen.getByText('Active')).toBeInTheDocument()
  })

  it('renders dot indicator when dot prop set', () => {
    const { container } = render(<Badge dot>Online</Badge>)
    expect(container.querySelector('[aria-hidden="true"]')).toBeInTheDocument()
  })

  it('renders all variants', () => {
    const variants = ['default', 'success', 'warning', 'error', 'info', 'brand'] as const
    variants.forEach((v) => {
      render(<Badge variant={v}>{v}</Badge>)
    })
    expect(screen.getAllByText('success')[0]).toBeInTheDocument()
  })
})

// ── IconButton ────────────────────────────────────────────────────────────────

describe('IconButton', () => {
  it('has accessible aria-label', () => {
    render(<IconButton aria-label="Close">✕</IconButton>)
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
  })

  it('fires click', () => {
    const fn = vi.fn()
    render(<IconButton aria-label="Go" onClick={fn}>→</IconButton>)
    fireEvent.click(screen.getByRole('button'))
    expect(fn).toHaveBeenCalledOnce()
  })
})

// ── Toast ─────────────────────────────────────────────────────────────────────

function ToastTrigger() {
  const { toast } = useToast()
  return (
    <button onClick={() => toast('Hello!', 'success')}>Show</button>
  )
}

describe('Toast', () => {
  it('shows toast when triggered', () => {
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText('Hello!')).toBeInTheDocument()
  })
})

// ── ThemeToggle ───────────────────────────────────────────────────────────────

describe('ThemeToggle', () => {
  it('renders a button', () => {
    render(<ThemeToggle />)
    expect(screen.getByRole('button')).toBeInTheDocument()
  })

  it('toggles aria-label on click', () => {
    render(<ThemeToggle />)
    const btn = screen.getByRole('button')
    const initial = btn.getAttribute('aria-label')
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-label')).not.toBe(initial)
  })
})
