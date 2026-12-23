import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type PostFilter } from './api/social.service'

export function usePosts(filter: PostFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: ['social', 'posts', filter],
    queryFn: ({ pageParam }) => api.posts(filter, pageParam),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
    enabled,
  })
}

/** Runs a write, then refetches everything social so counts stay consistent. */
export function useSocialMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['social'] }),
  })
}
