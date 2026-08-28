import { type HTMLAttributes } from 'react'

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'flat'
  padding?: 'none' | 'sm' | 'md' | 'lg'
  interactive?: boolean
}

const variantStyles = {
  default:  'bg-[--color-surface] border border-[--color-border]',
  elevated: 'bg-[--color-surface] border border-[--color-border] shadow-[--shadow-md]',
  flat:     'bg-[--color-surface-2]',
}

const paddingStyles = {
  none: '',
  sm:   'p-3',
  md:   'p-4',
  lg:   'p-6',
}

export function Card({
  variant = 'default',
  padding = 'md',
  interactive = false,
  className = '',
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={[
        'rounded-[--radius-xl]',
        variantStyles[variant],
        paddingStyles[padding],
        interactive
          ? 'cursor-pointer transition-colors duration-150 hover:border-[--color-brand]/40 hover:bg-[--color-surface-2]'
          : '',
        className,
      ].filter(Boolean).join(' ')}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`flex items-center justify-between mb-4 ${className}`} {...props}>
      {children}
    </div>
  )
}

export function CardTitle({ className = '', children, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={`font-[family-name:var(--font-heading)] text-[length:var(--font-size-lg)] font-semibold text-[--color-text-primary] ${className}`}
      {...props}
    >
      {children}
    </h3>
  )
}

export function CardBody({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`text-[--color-text-secondary] text-[length:var(--font-size-sm)] ${className}`} {...props}>
      {children}
    </div>
  )
}
