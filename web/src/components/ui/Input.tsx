import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'

const baseStyles = [
  'w-full bg-[--color-surface] border border-[--color-border]',
  'text-[--color-text-primary] placeholder-[--color-text-disabled]',
  'rounded-[--radius-lg] px-4 py-3 text-[length:var(--font-size-sm)]',
  'transition-colors duration-150',
  'focus:outline-none focus:border-[--color-brand]',
  'disabled:opacity-50 disabled:cursor-not-allowed',
].join(' ')

// ── TextInput ─────────────────────────────────────────────────────────────────

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  hint?: string
  error?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, hint, error, id, className = '', ...props }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
    const hintId = hint ? `${inputId}-hint` : undefined
    const errorId = error ? `${inputId}-error` : undefined
    const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-[length:var(--font-size-xs)] font-medium text-[--color-text-secondary] uppercase tracking-wide"
          >
            {label}
            {props.required && <span className="text-[--color-error] ml-0.5" aria-hidden="true">*</span>}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-describedby={describedBy}
          aria-invalid={!!error}
          aria-required={props.required}
          className={[baseStyles, error ? 'border-[--color-error]' : '', className].join(' ')}
          {...props}
        />
        {hint && !error && (
          <p id={hintId} className="text-[length:var(--font-size-xs)] text-[--color-text-muted]">{hint}</p>
        )}
        {error && (
          <p id={errorId} role="alert" className="text-[length:var(--font-size-xs)] text-[--color-error]">{error}</p>
        )}
      </div>
    )
  }
)
Input.displayName = 'Input'

// ── Textarea ──────────────────────────────────────────────────────────────────

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  hint?: string
  error?: string
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, hint, error, id, className = '', ...props }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
    const errorId = error ? `${inputId}-error` : undefined

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-[length:var(--font-size-xs)] font-medium text-[--color-text-secondary] uppercase tracking-wide"
          >
            {label}
            {props.required && <span className="text-[--color-error] ml-0.5" aria-hidden="true">*</span>}
          </label>
        )}
        <textarea
          ref={ref}
          id={inputId}
          aria-describedby={errorId}
          aria-invalid={!!error}
          aria-required={props.required}
          className={[baseStyles, 'resize-none', error ? 'border-[--color-error]' : '', className].join(' ')}
          {...props}
        />
        {error && (
          <p id={errorId} role="alert" className="text-[length:var(--font-size-xs)] text-[--color-error]">{error}</p>
        )}
      </div>
    )
  }
)
Textarea.displayName = 'Textarea'
