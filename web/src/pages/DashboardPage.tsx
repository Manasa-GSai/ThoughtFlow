import { useAuthStore } from '@/store/auth.store'
import { usePriorityItems, useUpcomingItems, useCaptureStats, formatDate } from '@/hooks/useDashboard'
import { ActionItemRow } from '@/components/dashboard/ActionItemRow'
import { CategoryChart } from '@/components/dashboard/CategoryChart'
import { CaptureStats } from '@/components/dashboard/CaptureStats'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { SparklesIcon, RocketLaunchIcon } from '@heroicons/react/24/outline'

// ── Section skeleton ──────────────────────────────────────────────────────────

function SectionSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2 animate-pulse" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-16 bg-[--color-surface] border border-[--color-border] rounded-[--radius-lg]" />
      ))}
    </div>
  )
}

// ── Greeting ──────────────────────────────────────────────────────────────────

function greeting(): string {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

// ── Pro upsell banner ─────────────────────────────────────────────────────────

function ProUpsellBanner() {
  return (
    <div className="flex items-center gap-3 px-4 py-3 bg-[--color-brand]/10 border border-[--color-brand]/25 rounded-[--radius-xl]">
      <SparklesIcon className="w-5 h-5 text-[--color-brand-light] shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-[length:var(--font-size-sm)] font-medium text-[--color-text-primary]">Upgrade to Pro</p>
        <p className="text-[10px] text-[--color-text-muted]">Get AI categorization, confidence scores, and smart summaries.</p>
      </div>
      <button className="shrink-0 text-[10px] font-medium bg-[--color-brand] text-white px-3 py-1.5 rounded-full transition hover:bg-[--color-brand-dark] min-h-0 min-w-0">
        Upgrade
      </button>
    </div>
  )
}

// ── DashboardPage ─────────────────────────────────────────────────────────────

export function DashboardPage() {
  const { user } = useAuthStore()
  const isPro = user?.tier === 'pro' || user?.tier === 'enterprise'

  const priority = usePriorityItems()
  const upcoming = useUpcomingItems()
  const stats = useCaptureStats()

  const priorityItems = priority.data?.items ?? []
  const overdueIds = new Set(priority.data?.overdue ?? [])
  const upcomingGroups = upcoming.data ?? []
  const captureStats = stats.data

  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-6">

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-[--color-text-primary]" style={{ fontFamily: 'var(--font-heading)' }}>
          {greeting()}{user?.display_name ? `, ${user.display_name.split(' ')[0]}` : ''}
        </h1>
        <p className="text-[length:var(--font-size-sm)] text-[--color-text-muted] mt-0.5">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* Capture stats */}
      {stats.isLoading ? (
        <div className="h-20 bg-[--color-surface] rounded-[--radius-xl] animate-pulse" />
      ) : captureStats ? (
        <CaptureStats today={captureStats.today} thisWeek={captureStats.thisWeek} total={captureStats.total} />
      ) : null}

      {/* Free tier upsell */}
      {!isPro && <ProUpsellBanner />}

      {/* Today's priorities */}
      <section aria-labelledby="priority-heading">
        <Card variant="elevated" padding="none">
          <div className="px-4 pt-4 pb-3 border-b border-[--color-border]">
            <CardHeader className="mb-0">
              <CardTitle id="priority-heading">Today&apos;s Priorities</CardTitle>
              {priorityItems.length > 0 && (
                <Badge variant={overdueIds.size > 0 ? 'error' : 'warning'} dot>
                  {overdueIds.size > 0 ? `${overdueIds.size} overdue` : `${priorityItems.length} due`}
                </Badge>
              )}
            </CardHeader>
          </div>

          <div className="p-3 space-y-2">
            {priority.isLoading && <SectionSkeleton rows={3} />}
            {!priority.isLoading && priorityItems.length === 0 && (
              <div className="flex flex-col items-center py-6 gap-2 text-center" role="status">
                <RocketLaunchIcon className="w-8 h-8 text-[--color-success]" aria-hidden="true" />
                <p className="text-[length:var(--font-size-sm)] font-medium text-[--color-text-primary]">All clear!</p>
                <p className="text-[10px] text-[--color-text-muted]">No overdue or due-today items.</p>
              </div>
            )}
            {priorityItems.map((item) => (
              <ActionItemRow
                key={item.id}
                item={item}
                isOverdue={overdueIds.has(item.id)}
              />
            ))}
          </div>
        </Card>
      </section>

      {/* Upcoming (next 7 days) */}
      {(upcoming.isLoading || upcomingGroups.length > 0) && (
        <section aria-labelledby="upcoming-heading">
          <Card variant="elevated" padding="none">
            <div className="px-4 pt-4 pb-3 border-b border-[--color-border]">
              <CardTitle id="upcoming-heading">Upcoming</CardTitle>
            </div>
            <div className="p-3 space-y-4">
              {upcoming.isLoading && <SectionSkeleton rows={4} />}
              {upcomingGroups.map(({ date, items }) => (
                <div key={date}>
                  <p className="text-[10px] font-semibold text-[--color-text-muted] uppercase tracking-wider mb-1.5 px-1">
                    {formatDate(date)}
                  </p>
                  <div className="space-y-2" role="list">
                    {items.map((item) => (
                      <ActionItemRow key={item.id} item={item} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </section>
      )}

      {/* Category breakdown */}
      {(stats.isLoading || (captureStats && Object.keys(captureStats.byCategory).length > 0)) && (
        <section aria-labelledby="category-heading">
          <Card variant="elevated" padding="md">
            <CardHeader>
              <CardTitle id="category-heading">Category Breakdown</CardTitle>
              {isPro && <Badge variant="brand" size="sm">AI</Badge>}
            </CardHeader>
            {stats.isLoading ? (
              <div className="h-24 bg-[--color-surface-2] rounded-[--radius-lg] animate-pulse" />
            ) : captureStats ? (
              <CategoryChart data={captureStats.byCategory} />
            ) : null}
          </Card>
        </section>
      )}

    </div>
  )
}
