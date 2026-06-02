import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { actionItemsApi } from '@/lib/api'
import type { ActionItem } from '@/lib/api'
import { CheckCircleIcon, TrashIcon } from '@heroicons/react/24/outline'
import { CheckCircleIcon as CheckCircleSolid } from '@heroicons/react/24/solid'

type Filter = 'all' | 'today' | 'overdue' | 'completed'

const PRIORITY_DOT: Record<string, string> = {
  high: 'bg-red-400',
  medium: 'bg-yellow-400',
  low: 'bg-gray-500',
}

function ActionCard({ item }: { item: ActionItem }) {
  const qc = useQueryClient()

  const toggle = useMutation({
    mutationFn: () => item.completed ? actionItemsApi.uncomplete(item.id) : actionItemsApi.complete(item.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['action-items'] }),
  })

  const remove = useMutation({
    mutationFn: () => actionItemsApi.delete(item.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['action-items'] }),
  })

  const isOverdue = !item.completed && item.dueDate && new Date(item.dueDate) < new Date()

  return (
    <div className={`bg-[#1a1a24] border rounded-2xl p-4 flex items-start gap-3 transition ${
      item.completed ? 'border-[#2e2e42] opacity-50' : 'border-[#2e2e42]'
    }`}>
      <button
        onClick={() => toggle.mutate()}
        disabled={toggle.isPending}
        className="mt-0.5 shrink-0 text-gray-500 hover:text-indigo-400 transition"
      >
        {item.completed
          ? <CheckCircleSolid className="w-5 h-5 text-emerald-400" />
          : <CheckCircleIcon className="w-5 h-5" />
        }
      </button>

      <div className="flex-1 min-w-0">
        <p className={`text-sm text-gray-200 leading-snug ${item.completed ? 'line-through text-gray-500' : ''}`}>
          {item.task}
        </p>

        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
          <span className={`w-1.5 h-1.5 rounded-full ${PRIORITY_DOT[item.priority]}`} />
          <span className="text-xs text-gray-600 capitalize">{item.priority}</span>

          {item.dueDate && (
            <span className={`text-xs ${isOverdue ? 'text-red-400' : 'text-gray-600'}`}>
              {isOverdue ? 'Overdue · ' : ''}
              {new Date(item.dueDate).toLocaleDateString()}
            </span>
          )}

          {item.thoughtPreview && (
            <span className="text-xs text-gray-600 truncate max-w-[180px]">
              "{item.thoughtPreview}"
            </span>
          )}
        </div>
      </div>

      <button
        onClick={() => remove.mutate()}
        disabled={remove.isPending}
        className="shrink-0 text-gray-600 hover:text-red-400 transition"
      >
        <TrashIcon className="w-4 h-4" />
      </button>
    </div>
  )
}

export function ActionItemsPage() {
  const [filter, setFilter] = useState<Filter>('all')
  const qc = useQueryClient()

  const today = new Date().toISOString().split('T')[0]

  const queryParams = {
    all: {},
    today: { due_before: today, completed: false },
    overdue: { overdue: true, completed: false },
    completed: { completed: true },
  }[filter]

  const { data, isLoading } = useQuery({
    queryKey: ['action-items', filter],
    queryFn: () => actionItemsApi.list({ limit: 50, ...queryParams }),
  })

  const items: ActionItem[] = data?.data.items ?? []

  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'today', label: 'Today' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'completed', label: 'Done' },
  ]

  return (
    <div className="max-w-lg mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-100 mb-4">Action Items</h1>

      {/* Filter tabs */}
      <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
        {filters.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => { setFilter(key); qc.invalidateQueries({ queryKey: ['action-items', key] }) }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition ${
              filter === key
                ? 'bg-indigo-500 text-white'
                : 'bg-[#1a1a24] border border-[#2e2e42] text-gray-400 hover:text-gray-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-16 bg-[#1a1a24] border border-[#2e2e42] rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-16 text-gray-600 text-sm">
          {filter === 'overdue' ? 'No overdue items 🎉' : 'No items here yet.'}
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => <ActionCard key={item.id} item={item} />)}
        </div>
      )}
    </div>
  )
}
