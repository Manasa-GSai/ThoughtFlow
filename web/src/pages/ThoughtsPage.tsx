import { useInfiniteQuery } from '@tanstack/react-query'
import { thoughtsApi } from '@/lib/api'
import type { Thought } from '@/lib/api'

const CATEGORY_COLORS: Record<string, string> = {
  work: 'bg-blue-500/20 text-blue-300',
  family: 'bg-pink-500/20 text-pink-300',
  health: 'bg-emerald-500/20 text-emerald-300',
  finance: 'bg-yellow-500/20 text-yellow-300',
  ideas: 'bg-purple-500/20 text-purple-300',
  errands: 'bg-orange-500/20 text-orange-300',
}

function ThoughtCard({ thought }: { thought: Thought }) {
  const colorClass = thought.category
    ? (CATEGORY_COLORS[thought.category] ?? 'bg-indigo-500/20 text-indigo-300')
    : 'bg-gray-500/20 text-gray-400'

  return (
    <div className="bg-[#1a1a24] border border-[#2e2e42] rounded-2xl p-4 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-gray-200 leading-relaxed flex-1">{thought.raw_text}</p>
        {thought.category && (
          <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${colorClass}`}>
            {thought.category}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3 text-xs text-gray-600">
        <span>{new Date(thought.created_at).toLocaleDateString()}</span>
        {thought.status !== 'categorized' && (
          <span className="text-yellow-500/80">{thought.status}</span>
        )}
        {thought.ai_confidence_score !== undefined && (
          <span>{Math.round(thought.ai_confidence_score * 100)}% confidence</span>
        )}
      </div>

      {thought.action_items && thought.action_items.length > 0 && (
        <div className="pt-1 space-y-1">
          {thought.action_items.map((item) => (
            <div key={item.id} className="flex items-center gap-2 text-xs text-gray-500">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                item.priority === 'high' ? 'bg-red-400' :
                item.priority === 'medium' ? 'bg-yellow-400' : 'bg-gray-500'
              }`} />
              <span className={item.completed ? 'line-through' : ''}>{item.task}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ThoughtsPage() {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading, isError } =
    useInfiniteQuery({
      queryKey: ['thoughts'],
      queryFn: ({ pageParam }) =>
        thoughtsApi.list({ limit: 20, cursor: pageParam as string | undefined }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.data.nextCursor,
    })

  const thoughts = data?.pages.flatMap((p) => p.data.thoughts) ?? []

  if (isLoading) {
    return (
      <div className="px-4 py-8 space-y-3">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-24 bg-[#1a1a24] border border-[#2e2e42] rounded-2xl animate-pulse" />
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div className="px-4 py-8 text-center text-red-400 text-sm">
        Failed to load thoughts. Please try again.
      </div>
    )
  }

  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-3">
      <h1 className="text-xl font-bold text-gray-100 mb-4">Thoughts</h1>

      {thoughts.length === 0 ? (
        <div className="text-center py-16 text-gray-600 text-sm">
          No thoughts yet. Capture your first one!
        </div>
      ) : (
        <>
          {thoughts.map((t) => <ThoughtCard key={t.id} thought={t} />)}

          {hasNextPage && (
            <button
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="w-full py-2.5 text-sm text-indigo-400 hover:text-indigo-300 disabled:opacity-50 transition"
            >
              {isFetchingNextPage ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}
    </div>
  )
}
