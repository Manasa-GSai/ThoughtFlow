interface CaptureStatsProps {
  today: number
  thisWeek: number
  total: number
}

interface StatTileProps {
  label: string
  value: number
  accent?: boolean
}

function StatTile({ label, value, accent }: StatTileProps) {
  return (
    <div className={`flex-1 flex flex-col items-center justify-center py-4 rounded-[--radius-lg] gap-0.5 ${accent ? 'bg-[--color-brand]/10 border border-[--color-brand]/20' : 'bg-[--color-surface-2]'}`}>
      <span
        className={`text-2xl font-bold tabular-nums ${accent ? 'text-[--color-brand-light]' : 'text-[--color-text-primary]'}`}
        style={{ fontFamily: 'var(--font-heading)' }}
        aria-label={`${value} ${label}`}
      >
        {value}
      </span>
      <span className="text-[10px] text-[--color-text-muted] uppercase tracking-wide">{label}</span>
    </div>
  )
}

export function CaptureStats({ today, thisWeek, total }: CaptureStatsProps) {
  return (
    <div className="flex gap-2" role="group" aria-label="Capture statistics">
      <StatTile label="Today" value={today} accent={today > 0} />
      <StatTile label="This week" value={thisWeek} />
      <StatTile label="Total" value={total} />
    </div>
  )
}
