import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLogin } from '@/hooks/useAuth'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { mutate, isPending, error } = useLogin()

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    mutate({ email, password })
  }

  const serverError = error
    ? 'Invalid email or password.'
    : null

  return (
    <div className="min-h-screen bg-[#0f0f13] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-indigo-400">ThoughtFlow</h1>
          <p className="text-gray-500 mt-1 text-sm">Your personal intelligence system</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-[#1a1a24] border border-[#2e2e42] rounded-2xl p-6 space-y-4" noValidate>
          <h2 className="text-lg font-semibold text-gray-100">Sign in</h2>

          {serverError && (
            <p className="text-red-400 text-sm bg-red-500/10 px-3 py-2 rounded-lg" role="alert">
              {serverError}
            </p>
          )}

          <div className="space-y-1">
            <label htmlFor="email" className="text-xs text-gray-400">Email</label>
            <input
              id="email" type="email" value={email}
              onChange={(e) => setEmail(e.target.value)} required
              className="w-full bg-[#242433] border border-[#2e2e42] rounded-lg px-3 py-2 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition"
              placeholder="you@example.com"
              aria-required="true"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="password" className="text-xs text-gray-400">Password</label>
            <input
              id="password" type="password" value={password}
              onChange={(e) => setPassword(e.target.value)} required
              className="w-full bg-[#242433] border border-[#2e2e42] rounded-lg px-3 py-2 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition"
              placeholder="••••••••"
              aria-required="true"
            />
          </div>

          <button
            type="submit" disabled={isPending || !email || !password}
            className="w-full bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium rounded-lg py-2.5 text-sm transition"
          >
            {isPending ? 'Signing in…' : 'Sign in'}
          </button>

          <p className="text-center text-xs text-gray-500">
            No account?{' '}
            <Link to="/auth/register" className="text-indigo-400 hover:underline">Register</Link>
          </p>
        </form>
      </div>
    </div>
  )
}
