import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useCurrentUser } from '../lib/auth'
import { api } from '../lib/api/social.service'
import { getInitials } from '../lib/format'
import { PersonRow } from './PersonRow'
import { ErrorNote } from './Status'
import { Card } from './ui'

export function RightSidebar() {
  const currentUserQuery = useCurrentUser()
  const currentUser = currentUserQuery.data?.user
  const displayName = currentUser?.name ?? 'Guest'
  const displayEmail = currentUser?.email ?? 'Login to sync this browser session'

  return (
    <aside className="hidden min-w-0 bg-slate-100/70 px-6 py-6 xl:block 2xl:px-8">
      <div className="sticky top-6 grid w-full gap-4">
        <Card className="space-y-4">
          <div>
            <p className="text-sm font-semibold text-slate-500">Signed in as</p>
            <div className="mt-3 flex items-center gap-3">
              <div className="flex size-11 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                {currentUser ? getInitials(currentUser.name) : 'G'}
              </div>
              <div>
                <p className="font-semibold text-slate-950">
                  {currentUserQuery.isLoading ? 'Checking session' : displayName}
                </p>
                <p className="text-sm text-slate-500">{displayEmail}</p>
              </div>
            </div>
          </div>
          {currentUser ? (
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/profile/edit"
                className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
              >
                Edit profile
              </Link>
              <Link
                to="/logout"
                className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
              >
                Logout
              </Link>
            </div>
          ) : (
            <Link
              to="/login"
              className="inline-flex h-10 w-full items-center justify-center rounded-md bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              Login
            </Link>
          )}
        </Card>

        {currentUser ? <Suggestions /> : null}
      </div>
    </aside>
  )
}

function Suggestions() {
  const query = useQuery({ queryKey: ['social', 'suggestions'], queryFn: api.suggestions })
  const people = query.data?.users ?? []

  return (
    <Card>
      <h2 className="text-base font-semibold text-slate-950">Who to follow</h2>
      <div className="mt-4 grid gap-4">
        <ErrorNote error={query.error} />
        {people.map((person) => (
          <PersonRow key={person.username} person={person} />
        ))}
        {query.data && people.length === 0 ? <p className="text-sm text-slate-500">No suggestions right now.</p> : null}
      </div>
    </Card>
  )
}
