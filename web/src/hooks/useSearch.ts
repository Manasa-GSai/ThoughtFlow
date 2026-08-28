import { useInfiniteQuery } from '@tanstack/react-query'
import { searchApi } from '@/lib/api'

export function useSearch(query: string) {
  return useInfiniteQuery({
    queryKey: ['search', query],
    queryFn: ({ pageParam }) =>
      searchApi.search(query, pageParam as string | undefined).then((r) => r.data),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: query.trim().length >= 2,
  })
}
