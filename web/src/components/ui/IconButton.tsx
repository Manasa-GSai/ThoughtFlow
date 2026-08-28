import { forwardRef, type ButtonHTMLAttributes } from 'react'

type Variant = 'ghost' | 'surface' | 'brand' | 'danger'
type Size = 'sm' | 'md' | 'lg'

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  'aria-label': string  // required for accessibility
}

const variantStyles: Record<Variant, string> = {
  ghost:   'text-[--color-text-muted] hover:text-[--color-text-primary] hover:bg-[--color-surface-2]',
  surface: 'bg-[--color-surface-2] text-[--color-text-secondary] hover:bg-[--color-surface-3] border border-[--color-border]',
  brand:   'bg-[--color-brand] hover:bg-[--color-brand-dark] text-white',
  danger:  'text-[--color-error] hover:bg-[--color-error-bg]',
}

const sizeStyles: Record<Size, string> = {
  sm: 'w-8 h-8 rounded-[--radius-md] [&>svg]:w-4 [&>svg]:h-4',
  md: 'w-11 h-11 rounded-[--radius-lg] [&>svg]:w-5 [&>svg]:h-5',
  lg: 'w-14 h-14 rounded-[--radius-xl] [&>svg]:w-6 [&>svg]:h-6',
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ variant = 'ghost', size = 'md', className = '', ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={[
        'inline-flex items-center justify-center shrink-0',
        'transition-all duration-150 cursor-pointer',
        'disabled:opacity-40 disabled:cursor-not-allowed active:scale-95',
        'focus-visible:outline-2 focus-visible:outline-[--color-brand] focus-visible:outline-offset-2',
        variantStyles[variant],
        sizeStyles[size],
        className,
      ].join(' ')}
      {...props}
    />
  )
)
IconButton.displayName = 'IconButton'
