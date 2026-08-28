import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ProUpsell } from '@/components/ProUpsell'
import { CategoryPicker } from '@/components/CategoryPicker'

// ── ProUpsell ─────────────────────────────────────────────────────────────────

describe('ProUpsell', () => {
  it('renders the upgrade message', () => {
    render(<ProUpsell context="post_categorize" />)
    expect(screen.getByText(/Upgrade to Pro/i)).toBeInTheDocument()
    expect(screen.getByText(/automatic AI categorization/i)).toBeInTheDocument()
  })

  it('has a dismiss button that hides the component', () => {
    render(<ProUpsell context="post_categorize" />)
    const dismissBtn = screen.getByRole('button', { name: /Dismiss/i })
    fireEvent.click(dismissBtn)
    expect(screen.queryByText(/Upgrade to Pro/i)).not.toBeInTheDocument()
  })

  it('is announced as status for screen readers', () => {
    render(<ProUpsell context="post_categorize" />)
    expect(screen.getByRole('status')).toBeInTheDocument()
  })
})

// ── CategoryPicker ─────────────────────────────────────────────────────────────

describe('CategoryPicker', () => {
  it('renders all default categories when open', () => {
    render(
      <CategoryPicker open onSelect={vi.fn()} onClose={vi.fn()} />,
    )
    expect(screen.getByRole('option', { name: 'Work' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Family' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Errands' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Ideas' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Health' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Finance' })).toBeInTheDocument()
  })

  it('calls onSelect with lowercase category when option clicked', () => {
    const onSelect = vi.fn()
    render(<CategoryPicker open onSelect={onSelect} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('option', { name: 'Work' }))
    expect(onSelect).toHaveBeenCalledWith('work')
  })

  it('marks current category as selected', () => {
    render(
      <CategoryPicker open current="family" onSelect={vi.fn()} onClose={vi.fn()} />,
    )
    const familyOption = screen.getByRole('option', { name: /Family/i })
    expect(familyOption).toHaveAttribute('aria-selected', 'true')
  })

  it('disables options while loading', () => {
    render(
      <CategoryPicker open loading onSelect={vi.fn()} onClose={vi.fn()} />,
    )
    const options = screen.getAllByRole('option')
    options.forEach((o) => expect(o).toBeDisabled())
  })

  it('does not render when closed', () => {
    render(
      <CategoryPicker open={false} onSelect={vi.fn()} onClose={vi.fn()} />,
    )
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})
