import { useState, useRef, useCallback, useEffect } from 'react'

export type RecorderState = 'idle' | 'requesting' | 'recording' | 'stopped' | 'error'

export interface VoiceRecorderResult {
  state: RecorderState
  durationMs: number
  audioBlob: Blob | null
  amplitudes: number[]   // 0-1 values for waveform visualization
  error: string | null
  start: () => Promise<void>
  stop: () => void
  reset: () => void
}

const SAMPLE_INTERVAL_MS = 80
const MAX_DURATION_MS = 2 * 60 * 1000  // 2 minutes

export function useVoiceRecorder(): VoiceRecorderResult {
  const [state, setState] = useState<RecorderState>('idle')
  const [durationMs, setDurationMs] = useState(0)
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null)
  const [amplitudes, setAmplitudes] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const animFrameRef = useRef<number>(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const startTimeRef = useRef<number>(0)

  const cleanup = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current)
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    analyserRef.current = null
  }, [])

  useEffect(() => () => cleanup(), [cleanup])

  const sampleAmplitude = useCallback(() => {
    const analyser = analyserRef.current
    if (!analyser) return
    const buf = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteTimeDomainData(buf)
    const rms = Math.sqrt(buf.reduce((s, v) => s + ((v - 128) / 128) ** 2, 0) / buf.length)
    const amplitude = Math.min(1, rms * 4)
    setAmplitudes((prev) => [...prev.slice(-39), amplitude])
    animFrameRef.current = requestAnimationFrame(sampleAmplitude)
  }, [])

  const start = useCallback(async () => {
    if (state === 'recording') return
    setState('requesting')
    setError(null)
    setAmplitudes([])
    chunksRef.current = []

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      // Audio analysis for waveform
      const ctx = new AudioContext()
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      analyserRef.current = analyser

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm'

      const mr = new MediaRecorder(stream, { mimeType })
      mediaRecorderRef.current = mr

      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data) }
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType })
        setAudioBlob(blob)
        setState('stopped')
        cleanup()
      }

      mr.start(SAMPLE_INTERVAL_MS)
      startTimeRef.current = Date.now()
      setState('recording')

      // Duration timer
      timerRef.current = setInterval(() => {
        const elapsed = Date.now() - startTimeRef.current
        setDurationMs(elapsed)
        if (elapsed >= MAX_DURATION_MS) mr.stop()
      }, 200)

      // Waveform sampling
      animFrameRef.current = requestAnimationFrame(sampleAmplitude)
    } catch (err) {
      const msg = err instanceof Error && err.name === 'NotAllowedError'
        ? 'Microphone permission denied. Please allow access in your browser settings.'
        : 'Could not access microphone. Please check your device.'
      setError(msg)
      setState('error')
      cleanup()
    }
  }, [state, cleanup, sampleAmplitude])

  const stop = useCallback(() => {
    mediaRecorderRef.current?.stop()
  }, [])

  const reset = useCallback(() => {
    cleanup()
    setState('idle')
    setDurationMs(0)
    setAudioBlob(null)
    setAmplitudes([])
    setError(null)
    chunksRef.current = []
  }, [cleanup])

  return { state, durationMs, audioBlob, amplitudes, error, start, stop, reset }
}

export function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000)
  const m = Math.floor(total / 60).toString().padStart(2, '0')
  const s = (total % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}
