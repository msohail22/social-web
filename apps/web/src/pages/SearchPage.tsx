import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { PersonRow } from '../components/PersonRow'
import { PostList } from '../components/PostList'
import { ErrorNote } from '../components/Status'
import { Card, Input } from '../components/ui'
import { api } from '../lib/api/social.service'

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const people = useQuery({
    queryKey: ['social', 'user-search', q],
    queryFn: () => api.searchUsers(q),
    enabled: Boolean(q.trim()),
  })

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
              <ErrorNote error={people.error} />
              {people.data?.users.map((person) => <PersonRow key={person.username} person={person} />)}
              {people.data?.users.length === 0 ? <p className="text-sm text-slate-500">No people found.</p> : null}
            </Card>
            <PostList filter={{ q: q.trim() }} empty="No posts found." />
          </div>
        ) : null}
      </div>
    </section>
  )
}
