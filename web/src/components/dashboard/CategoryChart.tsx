// Pure CSS/SVG category breakdown chart — no external charting library

const CATEGORY_COLORS: Record<string, string> = {
  work:          '#6366f1',
  ideas:         '#8b5cf6',
  family:        '#34d399',
  health:        '#10b981',
  errands:       '#fbbf24',
  finance:       '#f59e0b',
  personal:      '#60a5fa',
  uncategorized: '#4b5563',
}

function colorFor(cat: string) {
  return CATEGORY_COLORS[cat.toLowerCase()] ?? '#6b7280'
}

interface CategoryChartProps {
  data: Record<string, number>
}

export function CategoryChart({ data }: CategoryChartProps) {
  const entries = Object.entries(data).sort(([, a], [, b]) => b - a)
  const total = entries.reduce((s, [, v]) => s + v, 0)
  if (total === 0) return null

  // Build SVG donut segments
  const r = 36
  const cx = 48
  const cy = 48
  const circumference = 2 * Math.PI * r

  let offset = 0
  const segments = entries.map(([cat, count]) => {
    const fraction = count / total
    const dash = fraction * circumference
    const segment = { cat, count, fraction, dash, offset, color: colorFor(cat) }
    offset += dash
    return segment
  })

  return (
    <div className="flex items-center gap-6 flex-wrap" role="img" aria-label="Category breakdown chart">
      {/* Donut */}
      <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true" className="shrink-0">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--color-surface-3)" strokeWidth="14" />
        {segments.map(({ cat, dash, offset: off, color }) => (
          <circle
            key={cat}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="14"
            strokeDasharray={`${dash} ${circumference - dash}`}
            strokeDashoffset={-off}
            strokeLinecap="butt"
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        ))}
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="var(--color-text-primary)" fontSize="14" fontWeight="600">
          {total}
        </text>
      </svg>

      {/* Legend */}
      <ul className="flex flex-col gap-1.5 flex-1 min-w-0">
        {segments.slice(0, 6).map(({ cat, count, fraction, color }) => (
          <li key={cat} className="flex items-center gap-2 text-[length:var(--font-size-xs)]">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} aria-hidden="true" />
            <span className="text-[--color-text-secondary] capitalize flex-1 truncate">{cat}</span>
            <span className="text-[--color-text-muted] tabular-nums">{count}</span>
            <div className="w-12 h-1.5 rounded-full bg-[--color-surface-3] overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${fraction * 100}%`, background: color }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
