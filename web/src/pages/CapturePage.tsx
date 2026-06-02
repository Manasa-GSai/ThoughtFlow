import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { thoughtsApi } from '@/lib/api'
import { SparklesIcon, CheckCircleIcon } from '@heroicons/react/24/outline'

export function CapturePage() {
  const [text, setText] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const queryClient = useQueryClient()

  const { mutate, isPending, error } = useMutation({
    mutationFn: () => thoughtsApi.capture({ rawText: text }),
    onSuccess: () => {
      setSubmitted(true)
      setText('')
      queryClient.invalidateQueries({ queryKey: ['thoughts'] })
      queryClient.invalidateQueries({ queryKey: ['action-items'] })
      setTimeout(() => setSubmitted(false), 3000)
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (text.trim()) mutate()
  }

  return (
    <div className="max-w-lg mx-auto px-4 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-100">Capture a thought</h1>
        <p className="text-sm text-gray-500 mt-1">
          Write anything — it'll be categorized and action items extracted automatically.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder="What's on your mind? e.g. 'Need to call dentist by Friday and also prep for Monday's presentation…'"
          className="w-full bg-[#1a1a24] border border-[#2e2e42] rounded-2xl px-4 py-3 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition resize-none placeholder-gray-600"
          autoFocus
        />

        {error && (
          <p className="text-red-400 text-sm bg-red-500/10 px-3 py-2 rounded-lg">
            Failed to capture thought. Please try again.
          </p>
        )}

        {submitted && (
          <div className="flex items-center gap-2 text-emerald-400 text-sm bg-emerald-500/10 px-3 py-2 rounded-lg">
            <CheckCircleIcon className="w-4 h-4" />
            Thought captured! AI is processing it now.
          </div>
        )}

        <button
          type="submit"
          disabled={isPending || !text.trim()}
          className="w-full flex items-center justify-center gap-2 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium rounded-xl py-3 text-sm transition"
        >
          <SparklesIcon className="w-4 h-4" />
          {isPending ? 'Capturing…' : 'Capture thought'}
        </button>
      </form>

      <div className="mt-8 p-4 bg-[#1a1a24] border border-[#2e2e42] rounded-2xl">
        <p className="text-xs text-gray-500 font-medium mb-2">How it works</p>
        <ul className="text-xs text-gray-500 space-y-1.5">
          <li className="flex gap-2"><span className="text-indigo-400">1.</span> Write your thought freely</li>
          <li className="flex gap-2"><span className="text-indigo-400">2.</span> Claude AI categorizes it automatically</li>
          <li className="flex gap-2"><span className="text-indigo-400">3.</span> Action items are extracted and saved</li>
          <li className="flex gap-2"><span className="text-indigo-400">4.</span> Review in Thoughts &amp; Actions tabs</li>
        </ul>
      </div>
    </div>
  )
}
