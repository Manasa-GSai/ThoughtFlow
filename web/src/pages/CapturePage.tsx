import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { thoughtsApi } from '@/lib/api'
import { useAppStore } from '@/store/app.store'
import {
  enqueue,
  syncQueue,
  getAllQueued,
  removeItem,
  type QueuedThought,
} from '@/lib/offline-queue'
import {
  SparklesIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  ArrowPathIcon,
  WifiIcon,
} from '@heroicons/react/24/outline'

function QueuedItem({ item, onRetry }: { item: QueuedThought; onRetry: (item: QueuedThought) => void }) {
  const statusConfig = {
    pending: { color: 'text-yellow-400', bg: 'bg-yellow-500/10', dot: 'bg-yellow-400', label: 'Pending' },
    processing: { color: 'text-blue-400', bg: 'bg-blue-500/10', dot: 'bg-blue-400 animate-pulse', label: 'Syncing…' },
    synced: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', dot: 'bg-emerald-400', label: 'Synced' },
    failed: { color: 'text-red-400', bg: 'bg-red-500/10', dot: 'bg-red-400', label: 'Failed' },
  }[item.status]

  return (
    <div className={`flex items-start gap-3 px-3 py-2 rounded-xl ${statusConfig.bg}`}>
      <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${statusConfig.dot}`} />
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-300 truncate">{item.text}</p>
        <p className={`text-[10px] mt-0.5 ${statusConfig.color}`}>{statusConfig.label}</p>
      </div>
      {item.status === 'failed' && (
        <button
          onClick={() => onRetry(item)}
          className="shrink-0 text-red-400 hover:text-red-300 transition"
        >
          <ArrowPathIcon className="w-4 h-4" />
        </button>
      )}
    </div>
  )
}

export function CapturePage() {
  const [text, setText] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [queue, setQueue] = useState<QueuedThought[]>([])
  const isOnline = useAppStore((s) => s.isOnline)
  const queryClient = useQueryClient()

  const refreshQueue = async () => {
    const items = await getAllQueued()
    setQueue(items.sort((a, b) => a.createdAt - b.createdAt))
  }

  const handleQueueUpdate = (item: QueuedThought) => {
    setQueue((prev) => {
      const idx = prev.findIndex((i) => i.id === item.id)
      if (idx === -1) return [...prev, item]
      const next = [...prev]
      next[idx] = item
      return next
    })
    if (item.status === 'synced') {
      queryClient.invalidateQueries({ queryKey: ['thoughts'] })
      queryClient.invalidateQueries({ queryKey: ['action-items'] })
    }
  }

  useEffect(() => {
    refreshQueue()
    const cleanup = () => {}
    if (isOnline) {
      syncQueue(handleQueueUpdate)
    }
    return cleanup
  }, [isOnline])

  const { mutate, isPending, error } = useMutation({
    mutationFn: () => thoughtsApi.capture({ text }),
    onSuccess: () => {
      setSubmitted(true)
      setText('')
      queryClient.invalidateQueries({ queryKey: ['thoughts'] })
      queryClient.invalidateQueries({ queryKey: ['action-items'] })
      setTimeout(() => setSubmitted(false), 3000)
    },
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return

    if (!isOnline) {
      const item = await enqueue(text)
      setText('')
      setQueue((prev) => [...prev, item])
    } else {
      mutate()
    }
  }

  const handleRetry = async (item: QueuedThought) => {
    await removeItem(item.id)
    const fresh = await enqueue(item.text)
    setQueue((prev) => prev.map((i) => (i.id === item.id ? fresh : i)))
    syncQueue(handleQueueUpdate)
  }

  const visibleQueue = queue.filter((i) => i.status !== 'synced')
  const pendingCount = queue.filter((i) => i.status === 'pending' || i.status === 'processing').length

  return (
    <div className="max-w-lg mx-auto px-4 py-8">
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-100">Capture a thought</h1>
          <p className="text-sm text-gray-500 mt-1">
            Write anything — AI will categorize and extract action items.
          </p>
        </div>
        {!isOnline && (
          <div className="flex items-center gap-1.5 text-yellow-400 text-xs bg-yellow-500/10 px-2.5 py-1.5 rounded-full">
            <WifiIcon className="w-3.5 h-3.5" />
            Offline
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder={
            isOnline
              ? "What's on your mind? e.g. 'Need to call dentist by Friday…'"
              : "You're offline — your thought will sync automatically when you reconnect."
          }
          className="w-full bg-[#1a1a24] border border-[#2e2e42] rounded-2xl px-4 py-3 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition resize-none placeholder-gray-600"
          autoFocus
        />

        {error && (
          <div className="flex items-center gap-2 text-red-400 text-sm bg-red-500/10 px-3 py-2 rounded-lg">
            <ExclamationCircleIcon className="w-4 h-4 shrink-0" />
            Failed to capture. Please try again.
          </div>
        )}

        {submitted && (
          <div className="flex items-center gap-2 text-emerald-400 text-sm bg-emerald-500/10 px-3 py-2 rounded-lg">
            <CheckCircleIcon className="w-4 h-4" />
            Captured! AI is processing it now.
          </div>
        )}

        <button
          type="submit"
          disabled={isPending || !text.trim()}
          className="w-full flex items-center justify-center gap-2 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium rounded-xl py-3 text-sm transition"
        >
          <SparklesIcon className="w-4 h-4" />
          {isPending ? 'Capturing…' : isOnline ? 'Capture thought' : 'Save offline'}
        </button>
      </form>

      {/* Offline queue */}
      {visibleQueue.length > 0 && (
        <div className="mt-6">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-gray-500">
              Offline queue
              {pendingCount > 0 && (
                <span className="ml-2 bg-yellow-500/20 text-yellow-400 text-[10px] px-1.5 py-0.5 rounded-full">
                  {pendingCount} pending
                </span>
              )}
            </p>
            {isOnline && pendingCount > 0 && (
              <button
                onClick={() => syncQueue(handleQueueUpdate)}
                className="text-xs text-indigo-400 hover:text-indigo-300 transition"
              >
                Sync now
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            {visibleQueue.map((item) => (
              <QueuedItem key={item.id} item={item} onRetry={handleRetry} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-8 p-4 bg-[#1a1a24] border border-[#2e2e42] rounded-2xl">
        <p className="text-xs text-gray-500 font-medium mb-2">How it works</p>
        <ul className="text-xs text-gray-500 space-y-1.5">
          <li className="flex gap-2"><span className="text-indigo-400">1.</span> Write your thought freely</li>
          <li className="flex gap-2"><span className="text-indigo-400">2.</span> Claude AI categorizes it automatically</li>
          <li className="flex gap-2"><span className="text-indigo-400">3.</span> Action items are extracted and saved</li>
          <li className="flex gap-2"><span className="text-indigo-400">4.</span> Works offline — syncs when you reconnect</li>
        </ul>
      </div>
    </div>
  )
}
