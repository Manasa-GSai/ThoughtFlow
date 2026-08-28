import { type HTMLAttributes } from 'react'

type BadgeVariant = 'default' | 'success' | 'warning' | 'error' | 'info' | 'brand'
type BadgeSize = 'sm' | 'md'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant
  size?: BadgeSize
  dot?: boolean
}

const variantStyles: Record<BadgeVariant, string> = {
  default: 'bg-[--color-surface-3] text-[--color-text-secondary]',
  success: 'bg-[--color-success-bg] text-[--color-success]',
  warning: 'bg-[--color-warning-bg] text-[--color-warning]',
  error:   'bg-[--color-error-bg] text-[--color-error]',
  info:    'bg-[--color-info-bg] text-[--color-info]',
  brand:   'bg-[--color-brand]/15 text-[--color-brand-light]',
}

const dotColors: Record<BadgeVariant, string> = {
  default: 'bg-[--color-text-muted]',
  success: 'bg-[--color-success]',
  warning: 'bg-[--color-warning]',
  error:   'bg-[--color-error]',
  info:    'bg-[--color-info]',
  brand:   'bg-[--color-brand-light]',
}

const sizeStyles: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-[10px]',
  md: 'px-2.5 py-1 text-[length:var(--font-size-xs)]',
}

export function Badge({ variant = 'default', size = 'md', dot = false, className = '', children, ...props }: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full font-medium whitespace-nowrap',
        variantStyles[variant],
        sizeStyles[size],
        className,
      ].join(' ')}
      {...props}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColors[variant]}`} aria-hidden="true" />}
      {children}
    </span>
  )
}
