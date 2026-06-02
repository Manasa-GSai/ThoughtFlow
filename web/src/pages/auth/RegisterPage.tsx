import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useRegister } from '@/hooks/useAuth'
import { CheckIcon, XMarkIcon } from '@heroicons/react/24/outline'

interface PasswordRule {
  label: string
  test: (pw: string) => boolean
}

const PASSWORD_RULES: PasswordRule[] = [
  { label: 'At least 8 characters', test: (pw) => pw.length >= 8 },
  { label: 'One uppercase letter', test: (pw) => /[A-Z]/.test(pw) },
  { label: 'One lowercase letter', test: (pw) => /[a-z]/.test(pw) },
  { label: 'One number', test: (pw) => /\d/.test(pw) },
]

function PasswordStrength({ password }: { password: string }) {
  if (!password) return null
  return (
    <ul className="mt-2 space-y-1" aria-live="polite">
      {PASSWORD_RULES.map((rule) => {
        const ok = rule.test(password)
        return (
          <li key={rule.label} className={`flex items-center gap-1.5 text-xs ${ok ? 'text-emerald-400' : 'text-gray-500'}`}>
            {ok ? <CheckIcon className="w-3 h-3" /> : <XMarkIcon className="w-3 h-3" />}
            {rule.label}
          </li>
        )
      })}
    </ul>
  )
}

export function RegisterPage() {
  const [form, setForm] = useState({ email: '', password: '', confirm: '', displayName: '' })
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const { mutate, isPending, error } = useRegister()

  const passwordValid = PASSWORD_RULES.every((r) => r.test(form.password))
  const confirmMatch = form.password === form.confirm
  const canSubmit = form.email && form.displayName && passwordValid && confirmMatch

  const update = (field: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }))
  const touch = (field: string) => () => setTouched((t) => ({ ...t, [field]: true }))

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    mutate({ email: form.email, password: form.password, displayName: form.displayName })
  }

  const serverError = error
    ? (error as { response?: { data?: { error?: string } } }).response?.data?.error === 'email_already_exists'
      ? 'An account with this email already exists.'
      : 'Registration failed. Please try again.'
    : null

  return (
    <div className="min-h-screen bg-[#0f0f13] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-indigo-400">ThoughtFlow</h1>
          <p className="text-gray-500 mt-1 text-sm">Your personal intelligence system</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-[#1a1a24] border border-[#2e2e42] rounded-2xl p-6 space-y-4" noValidate>
          <h2 className="text-lg font-semibold text-gray-100">Create account</h2>

          {serverError && (
            <p className="text-red-400 text-sm bg-red-500/10 px-3 py-2 rounded-lg" role="alert">
              {serverError}
            </p>
          )}

          <div className="space-y-1">
            <label htmlFor="displayName" className="text-xs text-gray-400">Display name</label>
            <input
              id="displayName" type="text" value={form.displayName}
              onChange={update('displayName')} onBlur={touch('displayName')} required
              className="w-full bg-[#242433] border border-[#2e2e42] rounded-lg px-3 py-2 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition"
              placeholder="Your name"
              aria-required="true"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="email" className="text-xs text-gray-400">Email</label>
            <input
              id="email" type="email" value={form.email}
              onChange={update('email')} onBlur={touch('email')} required
              className="w-full bg-[#242433] border border-[#2e2e42] rounded-lg px-3 py-2 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition"
              placeholder="you@example.com"
              aria-required="true"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="password" className="text-xs text-gray-400">Password</label>
            <input
              id="password" type="password" value={form.password}
              onChange={update('password')} onBlur={touch('password')} required
              className="w-full bg-[#242433] border border-[#2e2e42] rounded-lg px-3 py-2 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition"
              placeholder="••••••••"
              aria-required="true" aria-describedby="pw-rules"
            />
            <div id="pw-rules"><PasswordStrength password={form.password} /></div>
          </div>

          <div className="space-y-1">
            <label htmlFor="confirm" className="text-xs text-gray-400">Confirm password</label>
            <input
              id="confirm" type="password" value={form.confirm}
              onChange={update('confirm')} onBlur={touch('confirm')} required
              className={`w-full bg-[#242433] border rounded-lg px-3 py-2 text-gray-100 text-sm focus:outline-none transition ${
                touched.confirm && !confirmMatch ? 'border-red-500' : 'border-[#2e2e42] focus:border-indigo-500'
              }`}
              placeholder="••••••••"
              aria-required="true"
            />
            {touched.confirm && !confirmMatch && (
              <p className="text-xs text-red-400" role="alert">Passwords do not match</p>
            )}
          </div>

          <button
            type="submit" disabled={isPending || !canSubmit}
            className="w-full bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium rounded-lg py-2.5 text-sm transition"
          >
            {isPending ? 'Creating account…' : 'Create account'}
          </button>

          <p className="text-center text-xs text-gray-500">
            Already have an account?{' '}
            <Link to="/auth/login" className="text-indigo-400 hover:underline">Sign in</Link>
          </p>
        </form>
      </div>
    </div>
  )
}
