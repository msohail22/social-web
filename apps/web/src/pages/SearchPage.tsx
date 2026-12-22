import { useInfiniteQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Button, Card, Input } from '../components/ui'
import { PageHeader } from '../components/PageHeader'
import { PersonRow } from '../components/PersonRow'
import { PostList } from '../components/PostList'
import { Empty, ErrorNote, Loading } from '../components/Status'
import { api } from '../lib/api/social.service'

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const people = useInfiniteQuery({
    queryKey: ['social', 'user-search', q],
    queryFn: ({ pageParam }) => api.searchUsers(q, pageParam),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(q.trim()),
  })
  const users = people.data?.pages.flatMap((page) => page.users) ?? []

  return (
    <section>
      <PageHeader title="Search" description="Find posts, people, and tags." />
      <div className="grid gap-4">
        <Input
          type="search"
          aria-label="Search"
          placeholder="Search Social Web"
          value={q}
          onChange={(event) => setParams(event.target.value ? { q: event.target.value } : {}, { replace: true })}
        />

        {q.trim() ? (
          <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
            <Card className="space-y-3 self-start">
              <h2 className="text-sm font-semibold">People</h2>
              {people.isLoading ? <Loading /> : null}
              <ErrorNote error={people.error} onRetry={() => void people.refetch()} />
              {users.map((person) => <PersonRow key={person.username} person={person} />)}
              {people.data && users.length === 0 ? <Empty>No people found.</Empty> : null}
              {people.hasNextPage ? (
                <Button variant="secondary" className="w-full" isLoading={people.isFetchingNextPage} onClick={() => void people.fetchNextPage()}>
                  Load more people
                </Button>
              ) : null}
            </Card>
            <PostList filter={{ q: q.trim() }} empty="No posts found." />
          </div>
        ) : (
          <p className="text-sm text-slate-500">Enter a name, username, keyword or tag to search.</p>
        )}
      </div>
    </section>
  )
}
