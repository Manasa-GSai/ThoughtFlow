import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { actionItemsApi, thoughtsApi, type ActionItem, type Thought } from '@/lib/api'

const today = () => new Date().toISOString().split('T')[0]
const inNDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().split('T')[0]
}

// ── Priority items (overdue + today) ─────────────────────────────────────────

export function usePriorityItems() {
  return useQuery({
    queryKey: ['action-items', 'priority'],
    queryFn: async () => {
      const [overdue, dueToday] = await Promise.all([
        actionItemsApi.list({ overdue: true, completed: false, limit: 50 }).then((r) => r.data.actionItems ?? []),
        actionItemsApi.list({ due_before: today() + 'T23:59:59Z', completed: false, limit: 50 }).then((r) => r.data.actionItems ?? []),
      ])
      // Deduplicate by id (today's may overlap with overdue)
      const seen = new Set<string>()
      const all: ActionItem[] = []
      for (const item of [...overdue, ...dueToday]) {
        if (!seen.has(item.id)) { seen.add(item.id); all.push(item) }
      }
      const priorityOrder = { high: 0, medium: 1, low: 2 }
      all.sort((a, b) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2))
      return { overdue: overdue.map((i) => i.id), items: all }
    },
    staleTime: 60_000,
  })
}

// ── Upcoming items (next 7 days, grouped by day) ──────────────────────────────

export function useUpcomingItems() {
  return useQuery({
    queryKey: ['action-items', 'upcoming'],
    queryFn: () =>
      actionItemsApi
        .list({ due_before: inNDays(7) + 'T23:59:59Z', completed: false, limit: 100 })
        .then((r) => {
          const items = r.data.actionItems ?? []
          const todayStr = today()
          // Exclude overdue/today items — only future
          const upcoming = items.filter((i) => i.due_date && i.due_date > todayStr)
          // Group by date
          const groups: Record<string, ActionItem[]> = {}
          for (const item of upcoming) {
            const d = item.due_date!
            groups[d] = [...(groups[d] ?? []), item]
          }
          return Object.entries(groups)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([date, items]) => ({ date, items }))
        }),
    staleTime: 60_000,
  })
}

// ── Capture stats ─────────────────────────────────────────────────────────────

export function useCaptureStats() {
  return useQuery({
    queryKey: ['thoughts', 'stats'],
    queryFn: async () => {
      const { data } = await thoughtsApi.list({ limit: 200 })
      const thoughts: Thought[] = data.thoughts ?? []
      const todayStr = today()
      const weekAgo = new Date()
      weekAgo.setDate(weekAgo.getDate() - 7)
      return {
        total: thoughts.length,
        today: thoughts.filter((t) => t.created_at.startsWith(todayStr)).length,
        thisWeek: thoughts.filter((t) => new Date(t.created_at) >= weekAgo).length,
        byCategory: thoughts.reduce<Record<string, number>>((acc, t) => {
          const cat = t.category ?? 'Uncategorized'
          acc[cat] = (acc[cat] ?? 0) + 1
          return acc
        }, {}),
      }
    },
    staleTime: 120_000,
  })
}

// ── Complete action item ───────────────────────────────────────────────────────

export function useCompleteItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => actionItemsApi.complete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-items'] })
    },
  })
}

// ── Snooze (update due date) ──────────────────────────────────────────────────

export function useSnoozeItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, due_date }: { id: string; due_date: string }) =>
      actionItemsApi.update(id, { due_date }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-items'] })
    },
  })
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function formatDate(iso: string): string {
  const d = new Date(iso)
  const todayStr = today()
  const tomorrowStr = inNDays(1)
  const dateStr = iso.slice(0, 10)
  if (dateStr === todayStr) return 'Today'
  if (dateStr === tomorrowStr) return 'Tomorrow'
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}
