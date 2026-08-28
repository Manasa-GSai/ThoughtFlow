import { forwardRef, type ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  fullWidth?: boolean
}

const variantStyles: Record<Variant, string> = {
  primary:
    'bg-[--color-brand] hover:bg-[--color-brand-dark] text-white shadow-[--shadow-brand] ' +
    'disabled:bg-[--color-surface-3] disabled:text-[--color-text-disabled] disabled:shadow-none',
  secondary:
    'bg-[--color-surface-2] hover:bg-[--color-surface-3] text-[--color-text-primary] ' +
    'border border-[--color-border] disabled:opacity-40',
  ghost:
    'bg-transparent hover:bg-[--color-surface-2] text-[--color-text-secondary] ' +
    'hover:text-[--color-text-primary] disabled:opacity-40',
  danger:
    'bg-[--color-error-bg] hover:bg-red-900/40 text-[--color-error] ' +
    'border border-red-800/40 disabled:opacity-40',
}

const sizeStyles: Record<Size, string> = {
  sm: 'px-3 py-2 text-[length:var(--font-size-xs)] rounded-[--radius-md] min-h-[36px]',
  md: 'px-4 py-2.5 text-[length:var(--font-size-sm)] rounded-[--radius-lg] min-h-[44px]',
  lg: 'px-6 py-3 text-[length:var(--font-size-base)] rounded-[--radius-xl] min-h-[52px]',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading, fullWidth, className = '', children, disabled, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-disabled={disabled || loading}
      aria-busy={loading}
      className={[
        'inline-flex items-center justify-center gap-2 font-medium',
        'transition-all duration-150 cursor-pointer select-none',
        'focus-visible:outline-2 focus-visible:outline-[--color-brand] focus-visible:outline-offset-2',
        'disabled:cursor-not-allowed active:scale-[.98]',
        variantStyles[variant],
        sizeStyles[size],
        fullWidth ? 'w-full' : '',
        className,
      ].filter(Boolean).join(' ')}
      {...props}
    >
      {loading && (
        <svg className="animate-spin h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
      )}
      {children}
    </button>
  )
)
Button.displayName = 'Button'
