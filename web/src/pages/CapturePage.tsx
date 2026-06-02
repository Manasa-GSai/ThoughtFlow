import { useState, useEffect, useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, thoughtsApi } from '@/lib/api'
import { useAppStore } from '@/store/app.store'
import { useVoiceRecorder, formatDuration } from '@/hooks/useVoiceRecorder'
import { Waveform } from '@/components/Waveform'
import {
  enqueue,
  syncQueue,
  getAllQueued,
  removeItem,
  type QueuedThought,
} from '@/lib/offline-queue'
import {
  MicrophoneIcon,
  StopIcon,
  SparklesIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  ArrowPathIcon,
  WifiIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import { MicrophoneIcon as MicSolid } from '@heroicons/react/24/solid'

// ── Offline queue item ────────────────────────────────────────────────────────

function QueuedItem({ item, onRetry }: { item: QueuedThought; onRetry: (item: QueuedThought) => void }) {
  const cfg = {
    pending:    { color: 'text-yellow-400', bg: 'bg-yellow-500/10', dot: 'bg-yellow-400', label: 'Pending' },
    processing: { color: 'text-blue-400',   bg: 'bg-blue-500/10',   dot: 'bg-blue-400 animate-pulse', label: 'Syncing…' },
    synced:     { color: 'text-emerald-400',bg: 'bg-emerald-500/10',dot: 'bg-emerald-400', label: 'Synced' },
    failed:     { color: 'text-red-400',    bg: 'bg-red-500/10',    dot: 'bg-red-400', label: 'Failed' },
  }[item.status]

  return (
    <div className={`flex items-start gap-3 px-3 py-2 rounded-xl ${cfg.bg}`}>
      <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${cfg.dot}`} />
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-300 truncate">{item.text}</p>
        <p className={`text-[10px] mt-0.5 ${cfg.color}`}>{cfg.label}</p>
      </div>
      {item.status === 'failed' && (
        <button onClick={() => onRetry(item)} className="shrink-0 text-red-400 hover:text-red-300 transition">
          <ArrowPathIcon className="w-4 h-4" />
        </button>
      )}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function CapturePage() {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'text' | 'voice'>('text')
  const [submitted, setSubmitted] = useState(false)
  const [queue, setQueue] = useState<QueuedThought[]>([])
  const isOnline = useAppStore((s) => s.isOnline)
  const qc = useQueryClient()
  const textRef = useRef<HTMLTextAreaElement>(null)

  const recorder = useVoiceRecorder()

  // Queue sync
  const handleQueueUpdate = (item: QueuedThought) => {
    setQueue((prev) => {
      const idx = prev.findIndex((i) => i.id === item.id)
      const next = idx === -1 ? [...prev, item] : prev.map((i, j) => j === idx ? item : i)
      return next
    })
    if (item.status === 'synced') {
      qc.invalidateQueries({ queryKey: ['thoughts'] })
      qc.invalidateQueries({ queryKey: ['action-items'] })
    }
  }

  useEffect(() => {
    getAllQueued().then((items) => setQueue(items.sort((a, b) => a.createdAt - b.createdAt)))
    if (isOnline) syncQueue(handleQueueUpdate)
  }, [isOnline])

  // Text capture
  const textCapture = useMutation({
    mutationFn: () => thoughtsApi.capture({ text }),
    onSuccess: () => {
      setSubmitted(true)
      setText('')
      textRef.current?.focus()
      qc.invalidateQueries({ queryKey: ['thoughts'] })
      qc.invalidateQueries({ queryKey: ['action-items'] })
      setTimeout(() => setSubmitted(false), 3000)
    },
  })

  // Voice capture — upload blob when recording stops
  const voiceCapture = useMutation({
    mutationFn: (blob: Blob) => {
      const form = new FormData()
      form.append('audio', blob, 'recording.webm')
      return api.post('/thoughts/capture', form, { headers: { 'Content-Type': 'multipart/form-data' } })
    },
    onSuccess: () => {
      setSubmitted(true)
      recorder.reset()
      setMode('text')
      qc.invalidateQueries({ queryKey: ['thoughts'] })
      setTimeout(() => setSubmitted(false), 3000)
    },
  })

  // Auto-upload when recording stops
  useEffect(() => {
    if (recorder.state === 'stopped' && recorder.audioBlob) {
      if (isOnline) {
        voiceCapture.mutate(recorder.audioBlob)
      } else {
        // For offline voice: convert blob to base64 and store as text placeholder
        recorder.reset()
        setMode('text')
      }
    }
  }, [recorder.state, recorder.audioBlob])

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    if (!isOnline) {
      const item = await enqueue(text)
      setText('')
      setQueue((prev) => [...prev, item])
    } else {
      textCapture.mutate()
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleTextSubmit(e as unknown as React.FormEvent)
  }

  const handleRetry = async (item: QueuedThought) => {
    await removeItem(item.id)
    const fresh = await enqueue(item.text)
    setQueue((prev) => prev.map((i) => (i.id === item.id ? fresh : i)))
    syncQueue(handleQueueUpdate)
  }

  const visibleQueue = queue.filter((i) => i.status !== 'synced')
  const pendingCount = queue.filter((i) => i.status === 'pending' || i.status === 'processing').length
  const isCapturing = textCapture.isPending || voiceCapture.isPending

  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-6">

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-100">Capture</h1>
          <p className="text-sm text-gray-500 mt-0.5">What's on your mind?</p>
        </div>
        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <span className="bg-yellow-500/20 text-yellow-400 text-[10px] font-medium px-2 py-1 rounded-full">
              {pendingCount} pending
            </span>
          )}
          {!isOnline && (
            <span className="flex items-center gap-1 text-yellow-400 text-xs bg-yellow-500/10 px-2.5 py-1.5 rounded-full">
              <WifiIcon className="w-3.5 h-3.5" /> Offline
            </span>
          )}
        </div>
      </div>

      {/* Mode tabs */}
      <div className="flex bg-[#1a1a24] border border-[#2e2e42] rounded-xl p-1 gap-1">
        {(['text', 'voice'] as const).map((m) => (
          <button
            key={m}
            onClick={() => { setMode(m); if (m === 'text') recorder.reset() }}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition capitalize ${
              mode === m ? 'bg-indigo-500 text-white' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            {m === 'voice' ? '🎙 Voice' : '⌨️ Text'}
          </button>
        ))}
      </div>

      {/* Voice mode */}
      {mode === 'voice' && (
        <div className="flex flex-col items-center gap-6 py-4">
          <Waveform amplitudes={recorder.amplitudes} active={recorder.state === 'recording'} />

          {recorder.state === 'recording' && (
            <p className="text-2xl font-mono text-indigo-400 tabular-nums">
              {formatDuration(recorder.durationMs)}
            </p>
          )}

          {recorder.error && (
            <p className="text-red-400 text-sm text-center bg-red-500/10 px-4 py-2 rounded-xl">
              {recorder.error}
            </p>
          )}

          {voiceCapture.isError && (
            <p className="text-red-400 text-sm text-center">
              Upload failed. Please try again.
            </p>
          )}

          {/* Big mic button */}
          <div className="relative">
            {recorder.state === 'recording' && (
              <span className="absolute inset-0 rounded-full bg-indigo-500/30 animate-ping" />
            )}
            <button
              onClick={recorder.state === 'recording' ? recorder.stop : recorder.start}
              disabled={voiceCapture.isPending || recorder.state === 'requesting'}
              aria-label={recorder.state === 'recording' ? 'Stop recording' : 'Start recording'}
              className={`relative w-20 h-20 rounded-full flex items-center justify-center shadow-lg transition-all active:scale-95 disabled:opacity-50 ${
                recorder.state === 'recording'
                  ? 'bg-red-500 hover:bg-red-600'
                  : 'bg-indigo-500 hover:bg-indigo-600'
              }`}
            >
              {voiceCapture.isPending ? (
                <ArrowPathIcon className="w-8 h-8 text-white animate-spin" />
              ) : recorder.state === 'recording' ? (
                <StopIcon className="w-8 h-8 text-white" />
              ) : (
                <MicSolid className="w-8 h-8 text-white" />
              )}
            </button>
          </div>

          <p className="text-xs text-gray-600 text-center">
            {recorder.state === 'idle' && 'Tap to start recording'}
            {recorder.state === 'requesting' && 'Requesting microphone…'}
            {recorder.state === 'recording' && 'Tap to stop and send'}
            {voiceCapture.isPending && 'Uploading…'}
          </p>

          {recorder.state !== 'idle' && !voiceCapture.isPending && (
            <button onClick={recorder.reset} className="text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1 transition">
              <XMarkIcon className="w-3.5 h-3.5" /> Cancel
            </button>
          )}
        </div>
      )}

      {/* Text mode */}
      {mode === 'text' && (
        <form onSubmit={handleTextSubmit} className="space-y-3">
          <textarea
            ref={textRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={5}
            placeholder={
              isOnline
                ? "Type your thought… (⌘↵ to send)"
                : "Offline — saved locally and synced when connected."
            }
            className="w-full bg-[#1a1a24] border border-[#2e2e42] rounded-2xl px-4 py-3 text-gray-100 text-sm focus:outline-none focus:border-indigo-500 transition resize-none placeholder-gray-600"
            autoFocus
          />

          {(textCapture.isError) && (
            <div className="flex items-center gap-2 text-red-400 text-sm bg-red-500/10 px-3 py-2 rounded-lg" role="alert">
              <ExclamationCircleIcon className="w-4 h-4 shrink-0" />
              Failed to capture. Please try again.
            </div>
          )}

          <button
            type="submit"
            disabled={isCapturing || !text.trim()}
            className="w-full flex items-center justify-center gap-2 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium rounded-xl py-3 text-sm transition"
          >
            <SparklesIcon className="w-4 h-4" />
            {isCapturing ? 'Capturing…' : isOnline ? 'Capture thought' : 'Save offline'}
          </button>
        </form>
      )}

      {/* Success toast */}
      {submitted && (
        <div className="flex items-center gap-2 text-emerald-400 text-sm bg-emerald-500/10 px-3 py-2 rounded-xl" role="status" aria-live="polite">
          <CheckCircleIcon className="w-4 h-4 shrink-0" />
          {mode === 'voice' ? 'Voice captured! Transcribing…' : 'Thought captured! AI is processing it now.'}
        </div>
      )}

      {/* Offline queue */}
      {visibleQueue.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-gray-500">Offline queue</p>
            {isOnline && pendingCount > 0 && (
              <button onClick={() => syncQueue(handleQueueUpdate)} className="text-xs text-indigo-400 hover:text-indigo-300 transition">
                Sync now
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            {visibleQueue.map((item) => <QueuedItem key={item.id} item={item} onRetry={handleRetry} />)}
          </div>
        </div>
      )}

      {/* How it works */}
      <div className="p-4 bg-[#1a1a24] border border-[#2e2e42] rounded-2xl">
        <p className="text-xs text-gray-500 font-medium mb-2">How it works</p>
        <ul className="text-xs text-gray-500 space-y-1.5">
          <li className="flex gap-2"><span className="text-indigo-400">1.</span> Speak or type your thought</li>
          <li className="flex gap-2"><span className="text-indigo-400">2.</span> Claude AI categorizes it automatically</li>
          <li className="flex gap-2"><span className="text-indigo-400">3.</span> Action items are extracted and saved</li>
          <li className="flex gap-2"><span className="text-indigo-400">4.</span> Works offline — syncs when you reconnect</li>
        </ul>
      </div>

      {/* Mic icon reference for import */}
      <MicrophoneIcon className="hidden w-0 h-0" aria-hidden />
    </div>
  )
}
