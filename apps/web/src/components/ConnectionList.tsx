import { useInfiniteQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { api } from '../lib/api/social.service'
import { PageHeader } from './PageHeader'
import { PersonRow } from './PersonRow'
import { Empty, ErrorNote, Loading } from './Status'
import { Button, Card } from './ui'

export function ConnectionList({ kind }: { kind: 'followers' | 'following' }) {
  const { username = '' } = useParams()
  const query = useInfiniteQuery({
    queryKey: ['social', kind, username],
    queryFn: ({ pageParam }) => api.connections(username, kind, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset,
  })
  const people = query.data?.pages.flatMap((page) => page.users) ?? []

  return (
    <section>
      <PageHeader title={kind === 'followers' ? 'Followers' : 'Following'} description={`@${username}`} />
      <div className="grid max-w-3xl gap-3">
        {query.isLoading ? <Loading /> : null}
        <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
        {people.map((person) => (
          <Card key={person.username}>
            <PersonRow person={person} />
          </Card>
        ))}
        {query.data && people.length === 0 ? <Empty>No one here yet.</Empty> : null}
        {query.hasNextPage ? (
          <Button variant="secondary" isLoading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            Load more
          </Button>
        ) : null}
      </div>
    </section>
  )
}
