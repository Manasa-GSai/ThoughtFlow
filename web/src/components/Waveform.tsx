interface WaveformProps {
  amplitudes: number[]
  active: boolean
}

const BAR_COUNT = 40
const MIN_HEIGHT = 3
const MAX_HEIGHT = 40

export function Waveform({ amplitudes, active }: WaveformProps) {
  const bars = Array.from({ length: BAR_COUNT }, (_, i) => {
    const amp = amplitudes[i] ?? 0
    const height = active
      ? MIN_HEIGHT + amp * (MAX_HEIGHT - MIN_HEIGHT)
      : MIN_HEIGHT
    return height
  })

  return (
    <div
      className="flex items-center justify-center gap-[2px] h-12"
      aria-hidden="true"
      role="presentation"
    >
      {bars.map((h, i) => (
        <div
          key={i}
          className={`w-[3px] rounded-full transition-all duration-75 ${
            active ? 'bg-indigo-400' : 'bg-[#2e2e42]'
          }`}
          style={{ height: `${h}px` }}
        />
      ))}
    </div>
  )
}
