import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { thoughtsApi, type Thought } from '@/lib/api'

const PAGE_SIZE = 20

export function useThoughts(category?: string) {
  return useInfiniteQuery({
    queryKey: ['thoughts', category],
    queryFn: ({ pageParam }) =>
      thoughtsApi.list({ limit: PAGE_SIZE, cursor: pageParam as string | undefined, category }).then((r) => r.data),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor,
  })
}

export function useCategoryOverride() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, category }: { id: string; category: string }) =>
      thoughtsApi.overrideCategory(id, category).then((r) => r.data),
    onSuccess: (updated: Thought) => {
      // Optimistically update all thought query caches
      qc.setQueriesData<{ pages: { thoughts: Thought[]; nextCursor?: string }[] }>(
        { queryKey: ['thoughts'], exact: false },
        (old) => {
          if (!old) return old
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              thoughts: page.thoughts.map((t) => (t.id === updated.id ? updated : t)),
            })),
          }
        }
      )
    },
  })
}

export function useDeleteThought() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => thoughtsApi.delete(id),
    onSuccess: (_, id) => {
      qc.setQueriesData<{ pages: { thoughts: Thought[]; nextCursor?: string }[] }>(
        { queryKey: ['thoughts'], exact: false },
        (old) => {
          if (!old) return old
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              thoughts: page.thoughts.filter((t) => t.id !== id),
            })),
          }
        }
      )
    },
  })
}
