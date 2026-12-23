import { useInfiniteQuery } from '@tanstack/react-query'
import { Button, Card } from '../components/ui'
import { Empty, ErrorNote, Loading } from '../components/Status'
import { PageHeader } from '../components/PageHeader'
import { PersonRow } from '../components/PersonRow'
import { PostList } from '../components/PostList'
import { api } from '../lib/api/social.service'

export function ExplorePage() {
  const suggestions = useInfiniteQuery({
    queryKey: ['social', 'suggestions'],
    queryFn: ({ pageParam }) => api.suggestionsPage(pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset ?? undefined,
  })
  const people = suggestions.data?.pages.flatMap((page) => page.users) ?? []

  return (
    <section className="space-y-4">
      <PageHeader title="Explore" description="Recent posts and people worth following." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <PostList filter={{}} empty="No posts yet." />
        <Card className="h-fit space-y-4">
          <div>
            <h2 className="font-semibold text-slate-950">People to follow</h2>
            <p className="mt-1 text-xs text-slate-500">Suggestions based on mutual connections and community activity.</p>
          </div>
          {suggestions.isLoading ? <Loading /> : null}
          <ErrorNote error={suggestions.error} onRetry={() => void suggestions.refetch()} />
          <div className="space-y-4">
            {people.map((person) => (
              <div key={person.username} className="space-y-2">
                <PersonRow person={person} />
                <p className="pl-[3.25rem] text-xs text-slate-500">
                  {person.recommendationReason.type === 'mutual_followers'
                    ? person.recommendationReason.count + ' mutual connection' + (person.recommendationReason.count === 1 ? '' : 's')
                    : person.recommendationReason.count.toLocaleString() + ' followers'}
                </p>
              </div>
            ))}
          </div>
          {suggestions.data && people.length === 0 ? <Empty>No new people to recommend right now.</Empty> : null}
          {suggestions.hasNextPage ? (
            <Button
              className="w-full"
              size="sm"
              variant="secondary"
              isLoading={suggestions.isFetchingNextPage}
              onClick={() => void suggestions.fetchNextPage()}
            >
              Load more people
            </Button>
          ) : null}
        </Card>
      </div>
    </section>
  )
}
